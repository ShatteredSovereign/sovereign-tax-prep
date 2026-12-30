/** Three-way merge of the original opening, a corrected rollover and the saved later return. */
import { fail } from '../core/errors.ts';
import { units } from '../activity/lot-units.ts';
import { formatUsd } from '../core/money.ts';
import { groupDigest, openingGroups, openingLabels } from './opening-baseline.ts';
import { refreshSection1231 } from './section1231.ts';
import type { InvestmentOpening, ReturnWorkspace, WorkspaceLot } from './types.ts';

interface Reconciliation {
  readonly label: (key: string) => string;
  readonly old: ReadonlyMap<string, string>;
  readonly revised: ReadonlyMap<string, string>;
  readonly retained: Set<string>;
  readonly changes: string[];
}

function conflict(description: string): never {
  fail('INVALID_INPUT', 'Both years changed ' + description + '. Compare the two entries and resolve the difference before refreshing.');
}

function entryAmount(row: object | undefined) {
  if (!row) return undefined;
  if ('extraCents' in row && typeof row.extraCents === 'number') return { name: 'deferred', cents: row.extraCents };
  if ('proceedsCents' in row && typeof row.proceedsCents === 'number') return { name: 'amount', cents: row.proceedsCents };
  if ('costCents' in row && typeof row.costCents === 'number') return { name: 'basis', cents: row.costCents };
  return undefined;
}

function cashAmount(row: object, includeLabel: boolean): string {
  const opening = 'openingCashCents' in row ? row.openingCashCents : undefined;
  return (includeLabel ? 'opening USD ' : '') + (typeof opening === 'number' ? formatUsd(opening) : 'not entered');
}

function displayAmount(row: object | undefined, includeLabel: boolean): string {
  if (!row) return '';
  if ('kind' in row && 'accountId' in row) return cashAmount(row, includeLabel);
  if ('costCents' in row && row.costCents === null) return 'Unknown (retirement)';
  const value = entryAmount(row);
  if (!value) return '';
  return (includeLabel ? value.name + ' ' : '') + formatUsd(value.cents);
}

function amount(row: object | undefined): string {
  const text = displayAmount(row, true);
  return text ? ' · ' + text : '';
}

function amendment(description: string, previous: object | undefined, replacement: object | undefined) {
  if (!replacement) return 'Remove ' + description + amount(previous);
  const revised = displayAmount(replacement, false);
  return 'Update ' + description + (revised ? amount(previous) + ' → ' + revised : '');
}

function retainMatch(key: string, plan: Reconciliation) {
  if (!plan.old.has(key)) plan.retained.add(key);
  plan.changes.push('Match existing ' + plan.label(key) + ' without duplicating it.');
}

function retainedRemoval(key: string, incoming: readonly object[] | undefined, plan: Reconciliation) {
  if (incoming || !plan.retained.delete(key)) return false;
  plan.changes.push('Keep the independently entered ' + plan.label(key) + '.');
  return true;
}

function existingGroup<T extends object>(key: string, rows: T[], replacement: T[] | undefined, plan: Reconciliation) {
  const old = plan.old.get(key);
  const next = plan.revised.get(key);
  if (old === next) return rows;
  if (retainedRemoval(key, replacement, plan)) return rows;
  const actual = groupDigest(rows);
  if (actual === next) {
    retainMatch(key, plan);
    return rows;
  }
  if (actual !== old || plan.retained.has(key)) conflict(plan.label(key));
  plan.changes.push(amendment(plan.label(key), rows[0], replacement?.[0]));
  return replacement ?? [];
}

function insertGroup<T>(inserts: Map<number, T[]>, position: number, rows: T[]) {
  const queued = inserts.get(position) ?? [];
  for (const row of rows) queued.push(row);
  inserts.set(position, queued);
}

/** Insert new positions between shared records. Moving matched purchases can reverse same-day FIFO. */
function additions<T extends object>(saved: Map<string, T[]>, incoming: Map<string, T[]>, plan: Reconciliation) {
  const positions = new Map([...saved.keys()].map((key, index) => [key, index]));
  const inserts = new Map<number, T[]>();
  let anchor = -1;
  for (const [key, rows] of incoming) {
    const index = positions.get(key);
    if (index !== undefined) {
      if (index < anchor) fail('INVALID_INPUT', 'The entries are in a different order. Compare same-day transactions before refreshing.');
      anchor = index;
    } else if (!plan.old.has(key)) {
      plan.changes.push('Add ' + plan.label(key) + amount(rows[0]));
      insertGroup(inserts, anchor, rows);
    } else if (plan.old.get(key) !== plan.revised.get(key)) conflict(plan.label(key));
  }
  return inserts;
}

function merge<T extends object>(saved: Map<string, T[]>, incoming: Map<string, T[]>, plan: Reconciliation): T[] {
  const inserts = additions(saved, incoming, plan);
  const result: T[] = [...(inserts.get(-1) ?? [])];
  let index = 0;
  for (const [key, rows] of saved) {
    for (const row of existingGroup(key, rows, incoming.get(key), plan)) result.push(row);
    for (const row of inserts.get(index) ?? []) result.push(row);
    index += 1;
  }
  return result;
}

function carry(label: string, [previous, next]: readonly [number, number], entered: number, changes: string[]): number {
  if (previous === next) return entered;
  if (previous !== entered && next !== entered) {
    fail('INVALID_INPUT', 'Both years changed the ' + label + '. Review the later return’s prior-year takeover amounts before refreshing.');
  }
  changes.push(label + ' · ' + formatUsd(entered) + ' to ' + formatUsd(next));
  return next;
}

function capitalLosses(ws: ReturnWorkspace, old: InvestmentOpening, next: InvestmentOpening, changes: string[]) {
  const short = carry('Short-term loss carryover', [old.shortTermCents, next.shortTermCents],
    ws.individual.shortTermCapitalLossCarryforwardCents, changes);
  const long = carry('Long-term loss carryover', [old.longTermCents, next.longTermCents],
    ws.individual.longTermCapitalLossCarryforwardCents, changes);
  return { shortTermCapitalLossCarryforwardCents: short, longTermCapitalLossCarryforwardCents: long };
}

/** A deferred loss belongs to the exact January purchase reviewed in the prior return. */
function checkPurchases(ws: ReturnWorkspace, fresh: ReturnWorkspace, plan: Reconciliation) {
  const transactions = new Map(ws.activity.map(row => [row.txnId, row]));
  for (const entry of fresh.replacementBasis ?? []) {
    const key = JSON.stringify(['transaction', entry.txnId]);
    const existing = transactions.get(entry.txnId);
    const actual = existing ? groupDigest([existing]) : undefined;
    if (actual !== plan.revised.get(key) && actual !== plan.old.get(key)) conflict(plan.label(key));
  }
}

function holding(lot: WorkspaceLot): string {
  return JSON.stringify([lot.accountId, lot.symbol.toUpperCase(), lot.dateAcquired, String(units(lot.quantity)), lot.ira]);
}

/** A preparer may have filled the missing opening manually before correcting the prior books. */
function checkManualLots(ws: ReturnWorkspace, fresh: ReturnWorkspace, plan: Reconciliation) {
  const entered = new Set(ws.lots.filter(lot => lot.manualEntryYear === ws.taxYear).map(holding));
  for (const lot of fresh.lots) {
    if (!plan.old.has(JSON.stringify(['lot', lot.lotId])) && entered.has(holding(lot))) {
      fail('INVALID_INPUT', 'A new carried lot matches a manual opening for ' + lot.symbol + '. Review the account, acquisition date and units in the later year.');
    }
  }
}

/** Return a candidate for review, leaving both saved years untouched. */
export function reconcileOpening(ws: ReturnWorkspace, fresh: ReturnWorkspace, old: InvestmentOpening, next: InvestmentOpening) {
  const before = openingGroups(ws);
  const after = openingGroups(fresh);
  const plan: Reconciliation = {
    old: new Map(old.rows), revised: new Map(next.rows), retained: new Set(old.retainedRows), changes: [],
    label: openingLabels(before, after),
  };
  checkPurchases(ws, fresh, plan);
  checkManualLots(ws, fresh, plan);
  const losses = capitalLosses(ws, old, next, plan.changes);
  const candidate: ReturnWorkspace = {
    ...ws,
    accounts: merge(before.accounts, after.accounts, plan),
    lots: merge(before.lots, after.lots, plan),
    activity: merge(before.activity, after.activity, plan),
    replacementBasis: merge(before.adjustments, after.adjustments, plan),
    individual: {
      ...ws.individual, ...losses,
      ...refreshSection1231(ws, old, next, plan.changes),
      forms1099B: merge(before.reports, after.reports, plan),
      stakingRewards: merge(before.rewards, after.rewards, plan),
      rsuVests: merge(before.vests, after.vests, plan),
    },
    investmentOpening: { ...next, retainedRows: [...plan.retained] },
  };
  return { candidate, changes: plan.changes };
}
