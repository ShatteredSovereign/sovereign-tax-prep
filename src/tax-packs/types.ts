/**
 * Versioned year-indexed federal tax pack schema.
 * Every pack is explicitly stamped FINAL or DRAFT with its official IRS source and revision date.
 */
import type { Cents, RateBracket } from '../core/money.ts';

/** Type `TaxYear`. */
export type TaxYear = 2024 | 2025 | 2026;
/** Type `PackStatus`. */
export type PackStatus = 'FINAL' | 'DRAFT';
/** Type `FilingStatus`. */
export type FilingStatus = 'single' | 'mfj' | 'mfs' | 'hoh' | 'qss';

/** Type `FormPackMeta`. */
export interface FormPackMeta {
  readonly taxYear: TaxYear;
  readonly status: PackStatus;
  readonly sourceAuthority: string;
  readonly sourceUrl: string;
  readonly revisionDate: string;
  readonly notes: string;
}

/** Type `EitcTier`. */
export interface EitcTier {
  readonly maxCreditCents: Cents;
  readonly phaseInRateBps: number;
  readonly phaseOutRateBps: number;
  readonly phaseOutStartSingleCents: Cents;
  readonly phaseOutStartMfjCents: Cents;
  readonly investmentIncomeLimitCents: Cents;
}

/** Type `SaversCreditTier`. */
export interface SaversCreditTier {
  readonly rate50MaxCents: Cents;
  readonly rate20MaxCents: Cents;
  readonly rate10MaxCents: Cents;
}

/** Type `BenefitsAndRetirementLimits`. */
export interface BenefitsAndRetirementLimits {
  readonly electiveDeferral401k403b457Cents: Cents;
  readonly catchUpAge50PlusCents: Cents;
  readonly superCatchUpAge60To63Cents: Cents;
  readonly hsaSelfOnlyCents: Cents;
  readonly hsaFamilyCents: Cents;
  readonly hsaCatchUpAge55PlusCents: Cents;
  readonly healthFsaCents: Cents;
  readonly healthFsaCarryoverCents: Cents;
  readonly dependentCareFsaCents: Cents;
  readonly dependentCareFsaMfsCents: Cents;
}

/** Type `FederalTaxPack`. */
export interface FederalTaxPack {
  readonly meta: FormPackMeta;
  readonly standardDeduction: Readonly<Record<FilingStatus, Cents>>;
  readonly additionalStdDedUnmarriedCents: Cents;
  readonly additionalStdDedMarriedCents: Cents;
  readonly seniorDeductionPerPersonCents: Cents;
  readonly seniorDeductionPhaseoutRateBps: number;
  readonly seniorDeductionPhaseoutThreshold: Readonly<Record<FilingStatus, Cents>>;
  readonly ordinaryBrackets: Readonly<Record<FilingStatus, readonly RateBracket[]>>;
  readonly ltcgBrackets: Readonly<Record<FilingStatus, readonly RateBracket[]>>;
  readonly niitThreshold: Readonly<Record<FilingStatus, Cents>>;
  readonly additionalMedicareThreshold: Readonly<Record<FilingStatus, Cents>>;
  readonly socialSecurityWageBaseCents: Cents;
  readonly saltCapDefaultCents: Cents;
  readonly saltCapMfsCents: Cents;
  /** Before halving for MFS. Null when no income phase-down applies. */
  readonly saltPhaseDownStartCents: Cents | null;
  readonly capitalLossLimitDefaultCents: Cents;
  readonly capitalLossLimitMfsCents: Cents;
  readonly qbiThreshold: Readonly<Record<FilingStatus, Cents>>;
  readonly qbiPhaseInRange: Readonly<Record<FilingStatus, Cents>>;
  readonly ctcPerChildCents: Cents;
  readonly ctcOtherDependentCents: Cents;
  readonly actcMaxPerChildCents: Cents;
  readonly actcEarnedIncomeFloorCents: Cents;
  readonly ctcPhaseoutThreshold: Readonly<Record<FilingStatus, Cents>>;
  readonly eitcByChildren: readonly [EitcTier, EitcTier, EitcTier, EitcTier];
  readonly saversCredit: Readonly<Record<FilingStatus, SaversCreditTier>>;
  readonly corporateFlatRateBps: number;
  readonly benefitsAndRetirement: BenefitsAndRetirementLimits;
}
