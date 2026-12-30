/** Values shared by Form 1040, the Form 8582 worksheet and next year's opening review. */
import type { Cents } from '../core/money.ts';

/** One group of Form 8582 Part I. Loss inputs are magnitudes, the net is signed. */
export interface PassiveGroup {
  readonly incomeCents: Cents;
  readonly lossCents: Cents;
  readonly priorLossCents: Cents;
  readonly netCents: Cents;
}

/** The two loss-year classifications must travel together even when today's status changes. */
export interface RentalCarryover {
  readonly rentalId: string;
  readonly propertyAddress: string;
  readonly activeLossCents: Cents;
  readonly otherLossCents: Cents;
}

/** Rental detail for Parts IV through VII. Former activity releases precede Part V. */
export interface RentalAllocation {
  readonly propertyAddress: string;
  readonly eligible: boolean;
  readonly currentCents: Cents;
  readonly priorCents: Cents;
  readonly formerReleaseCents: Cents;
  readonly allowanceCents: Cents;
  readonly suspendedCents: Cents;
}

/** A current K-1 activity keeps its share of the actual Part VII suspension. */
export interface K1Allocation {
  readonly issuerIndex: number;
  readonly rental: boolean;
  readonly suspendedCents: Cents;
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
  readonly k1Allocations: readonly K1Allocation[];
  /** Prior amounts released without enough information to select a property or issuer. */
  readonly unlinkedAdjustmentCents: Cents;
  readonly rentalCarryovers: readonly RentalCarryover[];
  readonly rentalAllocations: readonly RentalAllocation[];
  readonly unassignedPriorCents: Cents;
}

/** Type `ScheduleEPropertyInput`. */
export interface ScheduleEPropertyInput {
  readonly rentalPaper?: import('./rental-paper.ts').RentalPaper;
  /** Stable across address corrections and annual rollover. */
  readonly rentalId?: string;
  readonly participationReviewPending?: boolean;
  readonly stayCount?: number;
  readonly participationEvidence?: string;
  readonly rentalDays?: number;
  readonly personalDays?: number;
  readonly manualDepreciationCents?: Cents;
  /** Full cash amounts before personal-use allocation, excluding depreciation. */
  readonly cashExpenses?: {
    readonly mortgageInterestCents: Cents;
    readonly taxesInsuranceCents: Cents;
    readonly sharedCents: Cents;
    readonly directCents: Cents;
    /** Older zeroes may have come from a blank input. Only explicit entries confirm zero. */
    readonly drawsEntered?: boolean;
    readonly drawsCents: Cents;
  };
  readonly propertyAddress: string;
  readonly rentsReceivedCents: Cents;
  readonly expensesCents: Cents;
  /** When true, the rental is a passive activity subject to Form 8582. */
  readonly passiveActivity?: boolean;
  /** Active participation in rental real estate; defaults to true when the rental is passive. */
  readonly activeParticipation?: boolean;
  /** Included in total prior suspended losses. Participation in the loss year must be supported. */
  readonly priorActiveRentalLossCents?: Cents;
  /** Suspended losses incurred without qualifying active participation. */
  readonly priorOtherRentalLossCents?: Cents;
}

/** Form 8582 optional overrides. */
export interface Form8582Input {
  readonly priorYearSuspendedLossCents?: Cents;
  /** Part II K-1 portion of the prior total. The rest belongs to directly held rentals. */
  readonly priorK1LossCents?: Cents;
  readonly magiCents?: Cents;
  readonly marriedFilingSeparatelyLivedApart?: boolean;
}

export type { RentalQuestions } from './rental-paper.ts';
