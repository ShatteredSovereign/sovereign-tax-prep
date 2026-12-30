/** Per-property columns and per-issuer rows, with one combined set of totals on continuation sheets. */
import { sumCents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { scheduleEActivity, type ScheduleEActivity } from './schedule-e-activity.ts';
import { E_TOTALS, ISSUER_COLUMNS, propertyLines } from './schedule-e-lines.ts';
import { BOX_COMPUTED, BOX_ESTIMATE, BOX_SKIPPED, BOX_UNSUPPORTED, src, type LineBoxSpec } from './government-form-box-core.ts';
import type { GovernmentFormBox, SourceDocumentRef } from './types.ts';

type Part = keyof typeof ISSUER_COLUMNS;
type Rental = ScheduleEActivity['rentals'][number];
type Issuer = ScheduleEActivity['business'][number];
type Value = number | 'unsupported' | 'review' | 'skip';
type Source = readonly SourceDocumentRef[];
type Line = readonly [line: string, label: string];

function flags(value: Value, estimate: boolean) {
  if (value === 'skip') return BOX_SKIPPED;
  if (typeof value !== 'number') return BOX_UNSUPPORTED;
  return estimate ? BOX_ESTIMATE : BOX_COMPUTED;
}

function spec([line, label]: Line, amount: Value, sources: Source = [], estimate = false): LineBoxSpec {
  return [
    ['schE', line], [label, 'Schedule E line ' + (line.split('-')[0] ?? line)],
    typeof amount === 'number' ? amount : 0, sources, flags(amount, estimate), amount === 'review' ? 'Review' : undefined,
  ];
}

function propertyRef(row: Rental, index: number, amount: number) {
  return { ...src('rental-' + String(index + 1), 'manual', row.fields.name, 'Schedule E property workpaper'), contributionCents: amount };
}

function propertyValue(row: Rental, line: string): Value {
  if (line === '4') return 'unsupported';
  const value = row.lines.get(line);
  if (value === undefined) return line === '22' ? 'skip' : 'review';
  if (!row.costsEntered && value === 0 && ['20', '21'].includes(line)) return 'review';
  return value;
}

function projectedRental(row: Rental, line: string) {
  if (!['20', '21', '22'].includes(line)) return false;
  return row.fields.pending || !row.complete;
}

function propertySpecs(row: Rental, index: number, lines: readonly Line[]) {
  return lines.map(([line, label]) => {
    const value = propertyValue(row, line);
    const detail = line + '-P' + String(index + 1);
    const sources = typeof value === 'number' ? [propertyRef(row, index, value)] : [];
    return spec([detail, label + ' · ' + row.fields.name], value, sources, projectedRental(row, line));
  });
}

function rentalTotal(def: Line, rentals: readonly Rental[], amounts: readonly number[], estimated = false) {
  if (estimated && rentals.length && rentals.every(p => !p.costsEntered && p.lines.get('3') === undefined)) {
    return spec(def, 'review');
  }
  const sources = rentals.map((p, i) => propertyRef(p, i, amounts[i] ?? 0));
  return spec(def, rentals.length ? sumCents(amounts) : 'skip', sources, estimated);
}

function reviewedTotal(def: Line, rentals: readonly Rental[], line: string) {
  if (!rentals.length) return spec(def, 'skip');
  const refs = rentals.flatMap((row, index) => {
    const known = row.lines.get(line);
    return known === undefined ? [] : [propertyRef(row, index, known)];
  });
  if (!refs.length) return spec(def, 'review');
  return spec(def, sumCents(refs.map(r => r.contributionCents)), refs, refs.length !== rentals.length);
}

function rentalTotals(a: ScheduleEActivity) {
  const rows = a.rentals;
  const costs = rows.map(p => p.expenses);
  const [gross, royalties, interest, depreciation, expenses] = E_TOTALS.property;
  const [income, loss, total] = E_TOTALS.rental;
  const pending = a.pendingRentals;
  return [
    reviewedTotal(['3', 'Rents received · all properties'], rows, '3'),
    reviewedTotal(['18', 'Depreciation · all properties'], rows, '18'),
    rentalTotal(['20', 'Expenses · all properties'], rows, costs, pending),
    rentalTotal(['21', 'Income or loss before passive limits · all properties'], rows, rows.map(p => p.net), pending),
    reviewedTotal(gross, rows, '3'), spec(royalties, 'unsupported'), reviewedTotal(interest, rows, '12'),
    reviewedTotal(depreciation, rows, '18'), rentalTotal(expenses, rows, costs, pending),
    rentalTotal(income, rows, rows.map(p => p.income), pending),
    rentalTotal(loss, rows, rows.map(p => p.loss), pending),
    rentalTotal(total, rows, rows.map(p => sumCents([p.income, p.loss])), pending || !!a.unattributed),
  ];
}

function issuerRef(row: Issuer, amount: number) {
  const ref = src('schedule-k1-' + String(row.index), 'k1', 'Schedule K-1 · ' + row.fields.name, 'Form ' + row.fields.entityType);
  return { ...ref, contributionCents: amount };
}

function issuerAmount(row: Issuer, key: string): Value {
  if (key === 'j') return 'unsupported';
  if (key !== row.column) return 'skip';
  return row.reported ? row.allowed : 'review';
}

function issuerSpecs(row: Issuer, section: Part): LineBoxSpec[] {
  const part = row.trust ? '33' : '28';
  const activity = row.fields.rental ? 'Rental' : 'Ordinary';
  return ISSUER_COLUMNS[section].map(([key, label]) => {
    const line = part + key + '-' + row.fields.suffix;
    const value = issuerAmount(row, key);
    const sources = typeof value === 'number' ? [issuerRef(row, value)] : [];
    return spec([line, label + ' · ' + row.fields.name + ' · ' + activity], value, sources);
  });
}

function issuerTotal(def: Line, rows: readonly Issuer[], estimated: boolean) {
  const sources = new Map<number, SourceDocumentRef>();
  for (const row of rows) {
    const existing = sources.get(row.index)?.contributionCents ?? 0;
    sources.set(row.index, issuerRef(row, sumCents([existing, row.allowed])));
  }
  return spec(def, sumCents(rows.map(row => row.allowed)), [...sources.values()], estimated);
}

function isIncome(key: string) {
  return ['h', 'k', 'd', 'f'].includes(key);
}

function issuerSubtotals(reported: readonly Issuer[], section: Part) {
  const prefix = section === 'trust' ? '34' : '29';
  const lines: LineBoxSpec[] = [];
  for (const [key, label] of ISSUER_COLUMNS[section]) {
    const group = isIncome(key) ? 'a' : 'b';
    const def: Line = [prefix + group + '-' + key, label + ' · column (' + key + ')'];
    const values = reported.filter(row => row.column === key);
    if (key === 'j') lines.push(spec(def, 'unsupported'));
    else if (!values.length) lines.push(spec(def, 'skip'));
    else lines.push(issuerTotal(def, values, false));
  }
  return lines;
}

function issuerPart(rows: readonly Issuer[], section: Part, unassigned: boolean) {
  const reported = rows.filter(row => row.reported);
  const lines = rows.flatMap(row => issuerSpecs(row, section));
  lines.push(...issuerSubtotals(reported, section));
  const [income, loss, combined] = E_TOTALS[section];
  if (!reported.length) return [...lines, ...E_TOTALS[section].map(line => spec(line, rows.length ? 'review' : 'skip'))];
  lines.push(issuerTotal(income, reported.filter(row => isIncome(row.column)), false));
  lines.push(issuerTotal(loss, reported.filter(row => !isIncome(row.column)), unassigned));
  lines.push(issuerTotal(combined, reported, unassigned));
  return lines;
}

function returnAmount(a: ScheduleEActivity, result: Form1040Result): Value {
  const total = result.scheduleENetIncomeCents;
  if (total || a.entered) return total;
  return a.rentals.length || a.business.length || a.trusts.length ? 'review' : 'skip';
}

function summary(a: ScheduleEActivity, result: Form1040Result) {
  const [farm, total, reconcile, professionals] = E_TOTALS.summary;
  const source = (line: string, amount: number) => ({
    ...src('schE-' + line, 'manual', 'Schedule E line ' + line, 'Schedule E'), contributionCents: amount,
  });
  const contributions = [source('26', a.rentalNet), source('32', a.businessNet), source('37', a.trustNet)];
  if (a.unattributed) contributions.push({
    ...src('pal-unassigned', 'manual', 'Prior loss awaiting assignment', 'Form 8582'), contributionCents: a.unattributed,
  });
  return [
    ...E_TOTALS.remic.map(def => spec(def, 'unsupported')),
    spec(farm, 'unsupported'), spec(total, returnAmount(a, result), contributions, true),
    spec(reconcile, 'unsupported'), spec(professionals, 'unsupported'),
  ];
}

/** Monetary fields only. Names, identifiers, days and checkboxes have their own display-safe projection. */
export function scheduleESpecs(input: Form1040Input, result: Form1040Result): LineBoxSpec[] {
  const a = scheduleEActivity(input, result);
  const lines = propertyLines(input.taxYear);
  return [
    ...a.rentals.flatMap((p, i) => propertySpecs(p, i, lines)),
    ...rentalTotals(a),
    ...issuerPart(a.business, 'business', !!a.unattributed),
    ...issuerPart(a.trusts, 'trust', !!a.unattributed),
    ...summary(a, result),
  ];
}

function rentalReview(line: string) {
  if (['18', '23d'].includes(line)) {
    return 'Only reported depreciation is included. Check the linked assets or enter the amount on the property workpaper, including a confirmed zero.';
  }
  if (['3', '23a'].includes(line)) return 'Check rents received for each property. Enter zero only if confirmed.';
  if (['12', '23c'].includes(line)) return 'Confirm mortgage interest paid to financial institutions on line 12. Reconcile the amount to the shared mortgage total.';
  return 'Review the property workpaper for missing days, participation, expense detail and depreciation. Check any suspended losses on Form 8582.';
}

/** Give each provisional amount a next step in both the form drawer and detached workpaper. */
export function reviewScheduleELine(box: GovernmentFormBox): GovernmentFormBox {
  if (box.formId !== 'schE' || !(box.pending || box.estimate)) return box;
  const line = box.line.split('-')[0] ?? box.line;
  if (line === '41') return { ...box, provisionalReason: 'Compare line 41 to Schedule 1 line 5. Check pending property and K-1 amounts and any unassigned prior losses on Form 8582.' };
  const reason = /^(28|3[0-7])/.test(line)
    ? 'Check ordinary and rental amounts on the received K-1 workpaper. Reconcile suspended losses to Form 8582.'
    : rentalReview(line);
  return { ...box, provisionalReason: reason };
}
