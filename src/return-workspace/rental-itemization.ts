/** Reconcile itemized Schedule E cash lines against gross statement totals before allocation. */
import { fail } from '../core/errors.ts';
import { sumCents } from '../core/money.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import { MAX_RENTAL_ITEMS, rentalExpenseLines, type RentalExpenseItem, type RentalPaper } from '../federal/rental-paper.ts';

type CostGroup = 'mortgageInterestCents' | 'taxesInsuranceCents' | 'sharedCents' | 'directCents';
const GROUPS = [
  ['mortgageInterestCents', 'mortgage interest'], ['taxesInsuranceCents', 'taxes and insurance'],
  ['sharedCents', 'other shared expenses'], ['directCents', 'rental-only expenses'],
] as const;
type Totals = Record<CostGroup, number>;

function dollarsValid(item: RentalExpenseItem) {
  const costs = [item.sharedCents, item.directCents].filter(value => value !== undefined);
  return costs.length > 0 && costs.every(value => Number.isSafeInteger(value) && value >= 0);
}

function allowedItem(item: RentalExpenseItem | null, allowed: Set<string>) {
  if (!item || !allowed.has(item.line) || !dollarsValid(item)) return false;
  if (item.line === '19') return typeof item.label === 'string' && !!item.label.trim();
  if (item.line === '13a' && item.sharedCents !== undefined) return false;
  allowed.delete(item.line);
  return item.label === undefined;
}

/** An imported or legacy workspace may not have passed the current property editor. */
export function savedSplitValid(paper: Pick<RentalPaper, 'year'> & Partial<RentalPaper>): boolean {
  if (!paper.totals || typeof paper.reviewed !== 'boolean') return false;
  if (!Array.isArray(paper.items) || paper.items.length > MAX_RENTAL_ITEMS) return false;
  const allowed = new Set<string>(rentalExpenseLines(paper.year).map(([line]) => line));
  return paper.items.every((item: RentalExpenseItem) => allowedItem(item, allowed));
}

function sharedGroup(line: string): CostGroup {
  if (line === '12') return 'mortgageInterestCents';
  if (line === '9' || line === '16') return 'taxesInsuranceCents';
  return 'sharedCents';
}

function totalItems(items: readonly RentalExpenseItem[]): Totals {
  const amounts = { mortgageInterestCents: 0, taxesInsuranceCents: 0, sharedCents: 0, directCents: 0 };
  for (const item of items) {
    const key = sharedGroup(item.line);
    amounts[key] = sumCents([amounts[key], item.sharedCents ?? 0]);
    amounts.directCents = sumCents([amounts.directCents, item.directCents ?? 0]);
  }
  return amounts;
}

/** An entered control overrides its detail subtotal exactly once. Unclassified totals stay visible. */
export function rentalReconciliation(paper: RentalPaper) {
  const amounts = totalItems(paper.items);
  const pending = new Map<CostGroup, string>();
  for (const [key, label] of GROUPS) {
    const total = paper.totals[key];
    if (total === undefined) continue;
    if (total !== amounts[key]) pending.set(key, 'Reconcile the ' + label + ' total to its lines.');
    amounts[key] = total;
  }
  return { amounts, pending };
}

/** Refuse a reviewed split that cannot be proved by the saved source amounts. */
export function rentalAmounts(paper: RentalPaper): Totals {
  const { amounts, pending } = rentalReconciliation(paper);
  if (paper.reviewed && pending.size) fail('INVALID_INPUT', [...pending.values()].join(' '));
  return amounts;
}

function allocatedValues(paper: RentalPaper, amounts: Totals) {
  // Same cumulative boundaries as allocateRentalCash. A tax split must never shift a cent to repairs.
  const offsets = {
    mortgageInterestCents: 0, taxesInsuranceCents: amounts.mortgageInterestCents,
    sharedCents: sumCents([amounts.mortgageInterestCents, amounts.taxesInsuranceCents]), directCents: 0,
  };
  return paper.items.map(item => {
    const key = sharedGroup(item.line);
    const prior = offsets[key];
    offsets[key] = sumCents([prior, item.sharedCents ?? 0]);
    const shared = rentalShare(offsets[key], paper) - rentalShare(prior, paper);
    return { line: item.line, label: item.label, amountCents: sumCents([shared, item.directCents ?? 0]) };
  });
}

function lineDraft(paper: RentalPaper, pending: ReadonlyMap<CostGroup, string>) {
  const incomplete = (line: string) => pending.has('directCents') || (line !== '13a' && pending.has(sharedGroup(line)));
  const lines = new Map<string, number | undefined>();
  for (const [line] of rentalExpenseLines(paper.year)) {
    lines.set(line, incomplete(line) || !paper.reviewed ? undefined : 0);
  }
  return { lines, incomplete };
}

/** Never reclassify an unexplained residual to line 19 or allocate a vehicle cost a second time. */
export function rentalItemization(paper: RentalPaper) {
  const { amounts, pending } = rentalReconciliation(paper);
  const { lines, incomplete } = lineDraft(paper, pending);
  const otherItems: { label: string; amountCents: number }[] = [];
  for (const item of allocatedValues(paper, amounts)) {
    if (incomplete(item.line)) continue;
    lines.set(item.line, sumCents([lines.get(item.line) ?? 0, item.amountCents]));
    if (item.label) otherItems.push({ label: item.label, amountCents: item.amountCents });
  }
  return { lines, otherItems, pending };
}
