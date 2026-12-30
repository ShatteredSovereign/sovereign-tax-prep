/** Identify what the original rollover contributed without duplicating the client's books. */
import { createHash } from 'node:crypto';
import { canonicalJson } from '../compliance/consent/consent-record.ts';
import { fail } from '../core/errors.ts';
import { rentalKey } from '../federal/rental-assets.ts';
import type { RentalCarryover } from '../federal/passive-types.ts';
import type { InvestmentOpening, ReturnWorkspace } from './types.ts';
export { rollSection1231 } from './section1231.ts';

/** Copy loss-year origins separately. Participation and supporting facts require annual review. */
export function rolledRentals(ws: ReturnWorkspace, losses: readonly RentalCarryover[] = []) {
  const pending = new Map(losses.map(row => [row.rentalId, row]));
  const rows = ws.individual.scheduleEProperties.map((property, i) => {
    const rentalId = rentalKey(property, i);
    const carry = pending.get(rentalId);
    pending.delete(rentalId);
    return {
      rentalId, propertyAddress: property.propertyAddress, rentsReceivedCents: 0, expensesCents: 0,
      passiveActivity: property.passiveActivity, activeParticipation: false, participationReviewPending: true,
      priorActiveRentalLossCents: carry?.activeLossCents || undefined,
      priorOtherRentalLossCents: carry?.otherLossCents || undefined,
    };
  });
  if (new Set(losses.map(p => p.rentalId)).size !== losses.length || pending.size || new Set(rows.map(p => p.rentalId)).size !== rows.length) {
    fail('INVALID_INPUT', 'Review the property links before rolling suspended rental losses forward.');
  }
  return rows;
}

/** Stable across JSON persistence, including omitted optional fields and fractional quantities. */
export function openingDigest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

/** Keep all statement slices for one sale together, even if two slices are identical. */
function group<T>(kind: string, rows: readonly T[], key: (row: T) => string) {
  const result = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!id.trim()) fail('INVALID_INPUT', 'Check the missing identifier on an opening ' + kind + '.');
    const index = JSON.stringify([kind, id]);
    const previous = result.get(index);
    if (!previous) result.set(index, [row]);
    else if (kind === 'statement') previous.push(row);
    else fail('INVALID_INPUT', 'Check duplicate ' + kind + ' identifiers in the investment workpapers.');
  }
  return result;
}

/** Namespaces prevent an adjustment from colliding with the purchase that created it. */
export function openingGroups(ws: ReturnWorkspace) {
  const data = ws.individual;
  return {
    lots: group('lot', ws.lots, r => r.lotId),
    adjustments: group('replacement basis', ws.replacementBasis ?? [], r => r.txnId),
    activity: group('transaction', ws.activity, r => r.txnId),
    accounts: group('account', ws.accounts, r => r.accountId),
    reports: group('statement', data.forms1099B, r => r.saleTxnId ?? 'unidentified'),
    rewards: group('staking receipt', data.stakingRewards, r => r.rewardId),
    vests: group('stock vest', data.rsuVests, r => r.vestId),
  };
}

type Groups = ReturnType<typeof openingGroups>;

function position(account: string | undefined, symbol: string, quantity: string, date: string): string {
  const units = quantity ? quantity + (Number(quantity) === 1 ? ' unit' : ' units') : '';
  return [account, symbol, units, date].filter(Boolean).join(' · ');
}

function describe<T>(rows: ReadonlyMap<string, T[]>, title: (row: T) => string, names: Map<string, string>) {
  for (const [key, entries] of rows) {
    const row = entries[0];
    if (!row) continue;
    const earlier = names.get(key);
    const text = title(row);
    names.set(key, earlier && earlier !== text ? earlier + ' → ' + text : text);
  }
}

/** Describe corrections in the same terms as the statement and the manual lot workpaper. */
export function openingLabels(saved: Groups, proposed: Groups) {
  const names = new Map<string, string>();
  for (const g of [saved, proposed]) {
    describe(g.lots, row => 'lot · ' + position(row.accountId, row.symbol, row.quantity, row.dateAcquired), names);
    describe(g.activity, row => {
      const details = position(row.accountId, row.symbol, row.quantity, row.date);
      names.set(JSON.stringify(['replacement basis', row.txnId]), 'replacement basis · ' + details);
      return 'transaction · ' + details + ' · ' + row.action;
    }, names);
    describe(g.vests, row => 'stock vest · ' + position(row.accountId, row.symbol, row.shares, row.vestDate), names);
    describe(g.rewards, row => 'staking receipt · ' + position(row.accountId, row.symbol, row.quantity, row.date), names);
    describe(g.reports, row => 'statement sale · ' + row.description + ' · ' + row.dateSold, names);
    describe(g.accounts, row => 'account · ' + (row.label || row.accountId), names);
  }
  return (key: string) => names.get(key) ?? 'investment entry';
}

/** Reimporting a transaction from a renamed file does not change its economic terms. */
export function groupDigest(rows: readonly object[]): string {
  return openingDigest(rows.map(row => 'sourceFile' in row ? { ...row, sourceFile: undefined } : row));
}

function carriedRows(ws: ReturnWorkspace): InvestmentOpening['rows'] {
  const signatures: [string, string][] = [];
  for (const group of Object.values(openingGroups(ws))) {
    for (const [key, values] of group) signatures.push([key, groupDigest(values)]);
  }
  return signatures;
}

/** Only a newly computed opening may establish the baseline for future corrections. */
export function openingBaseline(next: ReturnWorkspace): InvestmentOpening {
  const otherBalances = openingDigest({
    ...next.individual, assets: next.assets, business: next.business,
    shortTermCapitalLossCarryforwardCents: undefined, longTermCapitalLossCarryforwardCents: undefined,
    forms1099B: undefined, rsuVests: undefined, stakingRewards: undefined, section1231Losses: undefined,
  });
  return {
    sourceYear: next.taxYear - 1,
    ...(next.individual.section1231Losses ? { section1231Losses: next.individual.section1231Losses } : {}),
    otherBalances,
    shortTermCents: next.individual.shortTermCapitalLossCarryforwardCents,
    longTermCents: next.individual.longTermCapitalLossCarryforwardCents,
    rows: carriedRows(next),
  };
}
