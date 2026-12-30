/** Annual separately stated activity, kept separate from page 1 ordinary income. */
import { fail } from '../core/errors.ts';
import { assertCents, clampMinZero, sumCents, type Cents } from '../core/money.ts';
import type { SeparateItems } from './business-types.ts';

export const SEPARATE_KEYS: readonly (keyof SeparateItems)[] = [
  'rentalRealEstateCents', 'otherRentalIncomeCents', 'otherRentalExpensesCents', 'royaltiesCents',
  'shortTermGainCents', 'longTermGainCents', 'section1231Cents', 'separateOtherIncomeCents',
  'otherTaxExemptCents', 'section179DeductionCents', 'charitableCashCents', 'charitableNoncashCents',
  'investmentInterestCents', 'section59eCents', 'separateOtherDeductionsCents', 'foreignTaxesCents',
];

/** Read an optional dollar field in cents and reject negative amounts. */
export function nonnegative(amount: Cents | undefined, label: string): Cents {
  const value = assertCents(amount ?? 0, label);
  if (value < 0) fail('INVALID_INPUT', `${label} cannot be negative.`);
  return value;
}

/** Schedule K line 3c excludes real estate rentals shown on line 2. */
export function netRental(items: SeparateItems): Cents {
  return (items.otherRentalIncomeCents ?? 0) - nonnegative(items.otherRentalExpensesCents, 'Other rental expenses');
}

/** Keep each taxable activity separate so one loss cannot offset another gain here. */
export function separateIncome(items: SeparateItems): Cents[] {
  return [
    items.rentalRealEstateCents ?? 0, netRental(items), items.royaltiesCents ?? 0,
    items.shortTermGainCents ?? 0, items.longTermGainCents ?? 0,
    items.section1231Cents ?? 0, items.separateOtherIncomeCents ?? 0,
  ];
}

/** Form 7203 lines 41–46. */
export function separateDeductions(items: SeparateItems): Cents[] {
  return [
    nonnegative(items.section179DeductionCents, 'Section 179'),
    sumCents([nonnegative(items.charitableCashCents, 'Cash gifts'), nonnegative(items.charitableNoncashCents, 'Property gifts')]),
    nonnegative(items.investmentInterestCents, 'Investment interest'),
    nonnegative(items.section59eCents, 'Section 59(e) expense'),
    nonnegative(items.separateOtherDeductionsCents, 'Separate deductions'),
    nonnegative(items.foreignTaxesCents, 'Foreign taxes'),
  ];
}

/** Total gains and income before loss and deduction limits. */
export function positiveItems(items: SeparateItems): Cents {
  return sumCents(separateIncome(items).map(clampMinZero));
}

/** Return separately stated losses and deductions as positive reductions. */
export function negativeItems(items: SeparateItems): Cents {
  return sumCents([...separateIncome(items).map(value => clampMinZero(-value)), ...separateDeductions(items)]);
}
