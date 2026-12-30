/** Values shared by Form 1040, the Form 8582 worksheet and next year's opening review. */
import type { Cents } from '../core/money.ts';

/** One group of Form 8582 Part I. Loss inputs are magnitudes, the net is signed. */
export interface PassiveGroup {
  readonly incomeCents: Cents;
  readonly lossCents: Cents;
  readonly priorLossCents: Cents;
  readonly netCents: Cents;
}

/** Prepared Form 8582 including losses eligible for review as active rentals next year. */
export interface Form8582Result {
  readonly activeRentals: PassiveGroup;
  readonly otherActivities: PassiveGroup;
  readonly passiveIncomeCents: Cents;
  readonly passiveLossCents: Cents;
  readonly priorYearSuspendedLossCents: Cents;
  readonly netPassiveCents: Cents;
  readonly eligibleLossCents: Cents;
  readonly phaseoutEndCents: Cents;
  readonly magiCents: Cents;
  readonly maximumAllowanceCents: Cents;
  readonly specialAllowanceCents: Cents;
  readonly allowedPassiveLossCents: Cents;
  readonly disallowedPassiveLossCents: Cents;
  readonly suspendedPassiveLossCarryforwardCents: Cents;
  readonly rentalAllowedCents: Cents;
  readonly k1PassiveAllowedCents: Cents;
  readonly rentalAdjustmentCents: Cents;
  readonly k1AdjustmentCents: Cents;
  readonly k1RentalAdjustmentCents: Cents;
  readonly k1TrustAdjustmentCents: Cents;
  readonly k1CarryforwardCents: Cents;
  readonly rentalCarryovers: readonly { readonly propertyAddress: string; readonly activeLossCents: Cents }[];
}
