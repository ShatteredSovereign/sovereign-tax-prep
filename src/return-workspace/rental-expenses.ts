/** Allocate full shared costs once and leave rental-only costs outside the split. */
import { sumCents } from '../core/money.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import { RENTAL_SPLIT_YEAR, rentalExpenseLines, type RentalAddress, type RentalPaper } from '../federal/rental-paper.ts';
import type { ScheduleEPropertyInput } from '../federal/types.ts';
import { rentalItemization, rentalReconciliation, savedSplitValid } from './rental-itemization.ts';

type RentalCosts = NonNullable<ScheduleEPropertyInput['cashExpenses']>;
type RentalUse = Pick<ScheduleEPropertyInput, 'rentalDays' | 'personalDays'>;

/** Round cumulative subtotals so the displayed categories always foot to the deduction. */
export function allocateRentalCash(costs: RentalCosts, usage: RentalUse) {
  const mortgageAndTaxes = sumCents([costs.mortgageInterestCents, costs.taxesInsuranceCents]);
  const shared = sumCents([mortgageAndTaxes, costs.sharedCents]);
  const mortgageInterestCents = rentalShare(costs.mortgageInterestCents, usage);
  const combinedCents = rentalShare(mortgageAndTaxes, usage);
  const allowed = rentalShare(shared, usage);
  return {
    mortgageInterestCents,
    taxesInsuranceCents: combinedCents - mortgageInterestCents,
    otherCents: sumCents([allowed, -combinedCents, costs.directCents]),
    personalUseCents: shared - allowed,
    deductibleCents: sumCents([allowed, costs.directCents]),
    drawsCents: costs.drawsCents,
  };
}

interface RentalEvidence {
  readonly lines: ReadonlyMap<string, number | undefined>;
  readonly complete: boolean;
  readonly issues: readonly string[];
  readonly otherItems: readonly { readonly label: string; readonly amountCents: number }[];
  readonly address?: RentalAddress;
  readonly propertyType?: string;
  readonly typeDescription?: string;
  readonly qjv?: boolean;
  readonly rentsCents?: number;
  readonly rentalDays?: number;
  readonly personalDays?: number;
  readonly manualDepreciationCents?: number;
}

function matchesSource(p: ScheduleEPropertyInput, paper: RentalPaper): boolean {
  if (paper.rentalDays !== p.rentalDays || paper.personalDays !== p.personalDays) return false;
  const cash = p.cashExpenses;
  if (!cash || (paper.rentsCents ?? 0) !== p.rentsReceivedCents) return false;
  const { amounts } = rentalReconciliation(paper);
  const keys = Object.keys(amounts) as (keyof typeof amounts)[];
  if (!keys.every(key => amounts[key] === cash[key])) return false;
  const deduction = allocateRentalCash(cash, p).deductibleCents;
  return p.expensesCents === sumCents([deduction, rentalShare(p.manualDepreciationCents ?? 0, p)]);
}

function addressReview(p: ScheduleEPropertyInput, address?: RentalAddress) {
  const { street, unit, city, state, zip } = address ?? {};
  if (!street || !city || !state || !zip) return 'Check the street, city, state and ZIP for line 1a.';
  const normalize = (s: string) => s.toLowerCase().replace(/[\s,.#]/g, '');
  const full = [street, unit, city, state, zip].join(' ');
  if (normalize(full) !== normalize(p.propertyAddress)) return 'Compare the split address with the full property address used for assets.';
  return undefined;
}

function identityGaps(p: ScheduleEPropertyInput, paper: RentalPaper): string[] {
  const issues: string[] = [];
  if (!paper.propertyType) issues.push('Enter a property type.');
  if (paper.qjv === undefined) issues.push('Answer the qualified joint venture question.');
  if (paper.qjv) issues.push('Review each spouse’s QJV amounts separately. No automatic spouse allocation is made.');
  const issue = paper.year === RENTAL_SPLIT_YEAR && addressReview(p, paper.address);
  if (issue) issues.push(issue);
  return issues;
}

function rentalGaps(p: ScheduleEPropertyInput, paper: RentalPaper): string[] {
  const issues = identityGaps(p, paper);
  if (paper.rentsCents === undefined) issues.push('Enter the rent received or an explicit zero.');
  if (p.rentalDays === undefined || p.personalDays === undefined) issues.push('Confirm rental and personal days before relying on the allocation.');
  if (p.rentalDays === 0) issues.push('Check when the property was held for rent before claiming vacancy expenses.');
  if (!paper.reviewed) issues.push('Review the expense lines and confirm the annual split.');
  return issues;
}

function unverified(p: ScheduleEPropertyInput, year: number): RentalEvidence {
  const legacy = !p.rentalPaper;
  const message = legacy ? 'Enter or review this year’s property details and expense split.' :
    'Saved expense evidence does not match this property or year. Recheck the totals, days and annual details.';
  return {
    lines: new Map(rentalExpenseLines(year).map(([line]) => [line, undefined])),
    complete: false, issues: [message], otherItems: [],
    rentsCents: p.rentsReceivedCents || undefined,
    manualDepreciationCents: p.manualDepreciationCents || undefined,
    rentalDays: p.rentalDays || undefined, personalDays: p.personalDays || undefined,
  };
}

/** Recheck a saved annual split against the live property before any form box uses it. */
export function rentalEvidence(p: ScheduleEPropertyInput, year: number): RentalEvidence {
  const paper = p.rentalPaper;
  if (!paper || paper.year !== year || !savedSplitValid(paper) || !matchesSource(p, paper)) return unverified(p, year);
  const { lines, otherItems, pending } = rentalItemization(paper);
  const issues = [...rentalGaps(p, paper), ...pending.values()];
  return {
    lines, otherItems, issues, complete: issues.length === 0,
    address: paper.address, propertyType: paper.propertyType, typeDescription: paper.typeDescription,
    qjv: paper.qjv, rentsCents: paper.rentsCents, manualDepreciationCents: p.manualDepreciationCents,
    rentalDays: p.rentalDays, personalDays: p.personalDays,
  };
}
