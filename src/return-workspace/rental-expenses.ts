/** Allocate full shared costs once and leave rental-only costs outside the split. */
import { sumCents } from '../core/money.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import type { ScheduleEPropertyInput } from '../federal/types.ts';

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
