/** Equipment gains and annual loss history for Form 4797. See https://www.irs.gov/instructions/i4797. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { assertCents, formatUsd, sumCents } from '../core/money.ts';
import { equipmentLine } from '../federal/form-4797.ts';
import { businessDispositions } from './business-assets.ts';
import type { InvestmentOpening, ReturnWorkspace } from './types.ts';

export { form4562Amounts } from './business-assets.ts';

const YEARS = 5;
type History = InvestmentOpening['section1231Losses'];
type Sales = ReturnType<typeof businessDispositions>;

function annualAmounts(rows: History, current: number) {
  const amounts = new Map<number, number>();
  for (const { year, amountCents } of rows ?? []) {
    if (!Number.isInteger(year) || year < current - YEARS || year >= current || amounts.has(year)) {
      fail('INVALID_INPUT', 'Check the five prior years on Form 4797 sales for duplicate or incorrect years.');
    }
    if (assertCents(amountCents) < 0) fail('INVALID_INPUT', 'Enter remaining Section 1231 losses as positive amounts.');
    amounts.set(year, amountCents);
  }
  return amounts;
}

function checkedEntry(entry: unknown, expected: number) {
  if (!entry || typeof entry !== 'object' || !('year' in entry) || entry.year !== expected) {
    fail('INVALID_INPUT', 'Reopen the Form 4797 loss history for this tax year.');
  }
  if (!('amount' in entry) || typeof entry.amount !== 'string') fail('INVALID_INPUT', 'Enter a dollar amount or leave blank.');
  return entry.amount;
}

function annualEntry(entry: unknown, expected: number) {
  const amount = checkedEntry(entry, expected);
  if (!amount.trim()) return [];
  if (!/\d/.test(amount)) fail('INVALID_INPUT', 'Enter a loss or a confirmed zero.');
  return [{ year: expected, amountCents: parseDollarAmountToCents(amount, 'Section 1231 loss') }];
}

/** Replace just the five-year worksheet, retaining blank years as unknown and zero as confirmed. */
export function saveSection1231(ws: ReturnWorkspace, body: { readonly losses?: unknown }): ReturnWorkspace {
  const entries = body.losses;
  if (ws.form !== '1040' || !Array.isArray(entries) || entries.length !== YEARS) {
    fail('INVALID_INPUT', 'Use all five prior years on the individual Form 4797 sales workpaper.');
  }
  const section1231Losses = Array.from(entries).flatMap((entry: unknown, i) => annualEntry(entry, ws.taxYear - YEARS + i));
  const values = annualAmounts(section1231Losses, ws.taxYear);
  sumCents([...values.values()]);
  return {
    ...ws, individual: { ...ws.individual, section1231Losses },
    audit: [...ws.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Section 1231 loss history' }],
  };
}

function individualSplit(ws: ReturnWorkspace, sales: Sales) {
  const history = annualAmounts(ws.individual.section1231Losses, ws.taxYear);
  if (sales.remaining > 0 && history.size !== YEARS) {
    fail('INVALID_INPUT', 'Open Form 4797 sales. Enter the remaining Section 1231 loss for each of the five prior years. Enter 0 where confirmed.');
  }
  const prior = sumCents([...history.values()]);
  const absorbed = Math.min(prior, Math.max(0, sales.remaining));
  const ordinary = sumCents([sales.ordinary, Math.min(0, sales.remaining), absorbed]);
  return { prior, absorbed, ordinary, history, capital: Math.max(0, sales.remaining - absorbed) };
}

/** The gain above Section 1245 recapture is counted only once, after Part I netting. */
export function equipmentIncome(ws: ReturnWorkspace) {
  const split = individualSplit(ws, businessDispositions(ws));
  return { form4797OrdinaryGainLossCents: split.ordinary, form4797LongTermGainCents: split.capital };
}

/** Form 4797 equipment amounts keyed by their 2025 lines. The edition maps these to official line numbers. */
function equipmentParts(ws: ReturnWorkspace) {
  const sales = businessDispositions(ws);
  const lines = new Map<string, number>([
    ['2', sales.loss], ['6', sales.excess], ['7', sales.remaining], ['10', sales.shortTerm],
    ['13', sales.recapture], ['17', sales.ordinary], ['30', sales.recapture + sales.excess],
    ['31', sales.recapture], ['32', sales.excess],
  ]);
  if (sales.pendingPeriod) {
    for (const line of ['10', '13', '30', '31']) lines.delete(line);
  }
  if (ws.form !== '1040') return lines;
  const split = individualSplit(ws, sales);
  if (sales.remaining <= 0) lines.set('11', sales.remaining);
  if (split.absorbed > 0) {
    lines.set('8', split.prior);
    lines.set('9', split.capital);
    lines.set('12', split.absorbed);
  }
  lines.set('17', split.ordinary);
  lines.set('18b', split.ordinary);
  return lines;
}

/** Number the supported gain and loss lines for this return's edition. */
export function equipmentAmounts(ws: ReturnWorkspace) {
  return new Map([...equipmentParts(ws)].map(([line, cents]) => [equipmentLine(ws.taxYear, line), cents]));
}

/** Absorb the oldest remaining loss first, then age it out of the following five-year window. */
export function rollSection1231(ws: ReturnWorkspace) {
  const sales = businessDispositions(ws);
  const { history, absorbed } = individualSplit(ws, sales);
  if (!sales.hasSales && !history.size) return {};
  let unused = absorbed;
  const section1231Losses = [];
  for (let year = ws.taxYear - YEARS; year < ws.taxYear; year++) {
    const loss = history.get(year);
    if (loss === undefined) continue;
    const applied = Math.min(unused, loss);
    unused -= applied;
    if (year > ws.taxYear - YEARS) section1231Losses.push({ year, amountCents: loss - applied });
  }
  section1231Losses.push({ year: ws.taxYear, amountCents: Math.max(0, -sales.remaining) });
  return { section1231Losses };
}

function show(amount?: number): string {
  return amount === undefined ? 'unconfirmed' : formatUsd(amount);
}

function reviewedYear(year: number, before?: number, saved?: number, after?: number) {
  if (before === after) return { amountCents: saved };
  const label = 'Section 1231 loss from ' + String(year);
  if (saved !== before && saved !== after) {
    fail('INVALID_INPUT', 'Both years changed the ' + label + '. Review the opening amounts under Form 4797 sales.');
  }
  return { amountCents: after, change: label + ' · ' + show(before) + ' → ' + show(after) };
}

/** Refresh only changed annual balances after a preview, preserving independently entered years. */
export function refreshSection1231(ws: ReturnWorkspace, old: InvestmentOpening, next: InvestmentOpening, changes: string[]) {
  const original = annualAmounts(old.section1231Losses, ws.taxYear);
  const revised = annualAmounts(next.section1231Losses, ws.taxYear);
  const current = annualAmounts(ws.individual.section1231Losses, ws.taxYear);
  if (!original.size && !revised.size) return {};
  const section1231Losses = [];
  for (let year = ws.taxYear - YEARS; year < ws.taxYear; year++) {
    const { amountCents, change } = reviewedYear(year, original.get(year), current.get(year), revised.get(year));
    if (change) changes.push(change);
    if (amountCents !== undefined) section1231Losses.push({ year, amountCents });
  }
  return { section1231Losses };
}
