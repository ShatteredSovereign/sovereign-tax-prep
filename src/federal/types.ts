/**
 * Federal Individual (Form 1040) & Business (1120-S, 1065, 1120) Input/Output Models.
 */
import type { ScheduleK1Input, SecurityPositions } from './investment-types.ts';
import type { Form8582Result } from './passive-types.ts';
import type { Form8959Result } from './form-8959.ts';
import type { W2Input, withholdingReview } from './wages.ts';
export type { W2Input };
export type { Form1099B, OpenSecurityLotInput, RetirementSale, ScheduleK1Input } from './investment-types.ts';
import type { Cents } from '../core/money.ts';
import type { FilingStatus, FormPackMeta, TaxYear } from '../tax-packs/types.ts';
import type { ScheduleFInput } from './schedule-f.ts';
import type { Form6251Input } from './form-6251.ts';
import type { ScheduleAInput, ScheduleADetails } from './schedule-a.ts';
export type { ScheduleAInput };

/** Type `FilingMode`. */
export type FilingMode = 'diy' | 'cpa';

/** Type `SelfSelectPinSignature`. */
export interface SelfSelectPinSignature {
  readonly method: 'self-select-pin';
  readonly taxpayerPin: string; // 5-digit non-zero PIN
  readonly spousePin?: string;
  readonly taxpayerDob: string; // YYYY-MM-DD
  readonly spouseDob?: string;
  readonly priorYearAgiCents?: Cents;
  readonly priorYearPin?: string;
  readonly identityProtectionPin?: string; // 6-digit IRS IP PIN
}

/** Type `PaidPreparerCredentials`. */
export interface PaidPreparerCredentials {
  readonly method: 'practitioner-pin';
  readonly ptin: string; // P + 8 digits
  readonly efin: string; // 6 digits
  readonly firmName: string;
  readonly firmEin: string;
  readonly preparerName: string;
  readonly firmPhone: string;
  readonly firmAddress: string;
  readonly practitionerPin: string; // 5-digit PIN
  readonly selfEmployed?: boolean;
}

/** Type `TaxpayerIdentity`. */
export interface TaxpayerIdentity {
  readonly firstName: string;
  readonly lastName: string;
  readonly ssn: string;
  readonly dob: string;
  readonly age65OrOlder?: boolean;
  readonly blind?: boolean;
  readonly streetAddress: string;
  readonly city: string;
  readonly state: string;
  readonly zip: string;
}

/** Type `DependentInput`. */
export interface DependentInput {
  readonly firstName: string;
  readonly lastName: string;
  readonly ssn: string;
  readonly relationship: string;
  readonly ageAtYearEnd: number;
  readonly qualifyingChildForCtc: boolean;
  readonly qualifyingChildForEitc?: boolean;
}

/** Type `Form1099Int`. */
export interface Form1099Int {
  readonly payerName: string;
  readonly taxableInterestCents: Cents;
  readonly taxExemptInterestCents?: Cents;
  readonly federalWithheldCents?: Cents;
}

/** Type `Form1099Div`. */
export interface Form1099Div {
  readonly payerName: string;
  readonly ordinaryDividendsCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly capitalGainDistributionsCents?: Cents;
  /** Form 1099-DIV Box 5: Section 199A qualified REIT dividends (Form 8995 Line 6). */
  readonly section199ADividendsCents?: Cents;
  readonly foreignTaxPaidCents?: Cents;
  readonly federalWithheldCents?: Cents;
}

/** Type `Form1099Nec`. */
export interface Form1099Nec {
  readonly payerName: string;
  readonly nonemployeeCompensationCents: Cents;
  readonly federalWithheldCents?: Cents;
}

/** Type `Form1099R`. */
export interface Form1099R {
  readonly payerName: string;
  readonly grossDistributionCents: Cents;
  readonly taxableAmountCents: Cents;
  readonly isIraDistribution?: boolean;
  readonly federalWithheldCents?: Cents;
}

/** Type `Form5498Input`. */
export interface Form5498Input {
  readonly trusteeName: string;
  readonly traditionalIraContributionCents: Cents;
  readonly rothIraContributionCents?: Cents;
  readonly yearEndFairMarketValueCents?: Cents;
}

/** Form 4562 depreciation summary bolted in from sovereign-fixed-assets. */
export interface FixedAssetDepreciationInput {
  readonly propertyId?: string;
  readonly assetDescription: string;
  readonly section179Cents: Cents;
  readonly bonusDepreciationCents: Cents;
  readonly macrsDepreciationCents: Cents;
  readonly activity: 'schedule-c' | 'schedule-e';
}

/** Type `ScheduleCInput`. */
export interface ScheduleCInput {
  readonly businessName: string;
  readonly principalBusinessCode: string;
  readonly grossReceiptsCents: Cents;
  readonly returnsAndAllowancesCents?: Cents;
  readonly costOfGoodsSoldCents?: Cents;
  readonly operatingExpensesCents: Cents;
  /** Keep the original workpaper alongside the total used by Schedule C. */
  readonly expenseDetail?: {
    readonly mealsCents: Cents;
    readonly giftsCents: Cents;
    readonly interestCents: Cents;
    readonly rentCents: Cents;
    readonly otherCents: Cents;
    readonly nondeductibleCents: Cents;
    readonly drawsCents: Cents;
  };
  readonly isSstb?: boolean;
}

/** Type `ScheduleEPropertyInput`. */
export interface ScheduleEPropertyInput {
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

/** Form 6781 Section 1256 contracts. */
export interface Form6781Input {
  /** Line 7. With account detail this must equal line 3 plus the signed adjustment. */
  readonly section1256GainLossCents: Cents;
  readonly accounts?: readonly { readonly description: string; readonly gainLossCents: Cents }[];
  readonly adjustment?: { readonly amountCents: Cents; readonly explanation: string };
}

/** Type `Form8606Input`. */
export interface Form8606Input {
  readonly priorYearBasisCents: Cents;
  readonly currentYearNondeductibleContributionCents: Cents;
  readonly totalTraditionalIraDistributionsCents: Cents;
  readonly yearEndTraditionalIraValueCents: Cents;
}

/** Type `PriorYearSalyInfo`. */
export interface PriorYearSalyInfo {
  readonly priorYearAgiCents?: Cents;
  readonly shortTermCapitalLossCarryforwardCents?: Cents;
  readonly longTermCapitalLossCarryforwardCents?: Cents;
  readonly qbiLossCarryforwardCents?: Cents;
  readonly iraBasisCarryforwardCents?: Cents;
  readonly passiveActivityLossCarryforwardCents?: Cents;
}

/** Type `Form1040Input`. */
export interface Form1040Input extends SecurityPositions {
  readonly investmentAdjustments?: import('./investment-adjustments.ts').InvestmentAdjustments;
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly filingMode: FilingMode;
  readonly selfSelectPin?: SelfSelectPinSignature;
  readonly paidPreparer?: PaidPreparerCredentials;
  readonly taxpayer: TaxpayerIdentity;
  readonly spouse?: TaxpayerIdentity;
  readonly dependents?: readonly DependentInput[];
  readonly w2s?: readonly W2Input[];
  readonly forms1099Int?: readonly Form1099Int[];
  readonly forms1099Div?: readonly Form1099Div[];
  readonly forms1099Nec?: readonly Form1099Nec[];
  readonly forms1099R?: readonly Form1099R[];
  readonly scheduleK1s?: readonly ScheduleK1Input[];
  readonly forms5498?: readonly Form5498Input[];
  readonly fixedAssets?: readonly FixedAssetDepreciationInput[];
  readonly scheduleC?: readonly ScheduleCInput[];
  readonly scheduleEProperties?: readonly ScheduleEPropertyInput[];
  readonly scheduleA?: ScheduleAInput;
  readonly form8606?: Form8606Input;
  readonly form8582?: Form8582Input;
  /** Annual amounts already included in Schedule D totals, for review only. */
  readonly specialGains?: { readonly gain28Cents?: Cents; readonly unrecapturedCents?: Cents };
  readonly form6781?: Form6781Input;
  readonly scheduleF?: ScheduleFInput; readonly form6251?: Form6251Input;
  readonly form4797OrdinaryGainLossCents?: Cents;
  readonly form4797LongTermGainCents?: Cents;
  readonly otherIncomeCents?: Cents;
  /** Schedule 1 line 8v portion already included in otherIncomeCents. */
  readonly digitalAssetIncomeCents?: Cents;
  /** Current-year receipts or dispositions, including credits still awaiting valuation. */
  readonly reportableDigitalAssetActivity?: boolean;
  readonly foreignTaxCreditCents?: Cents;
  readonly useIrsTaxTable?: boolean;
  readonly otherAdjustmentsToIncomeCents?: Cents;
  readonly selfEmployedHealthInsuranceCents?: Cents;
  readonly selfEmployedRetirementPlanCents?: Cents;
  readonly estimatedTaxPaymentsCents?: Cents;
  readonly retirementSaverContributionsCents?: Cents;
  readonly priorYearSaly?: PriorYearSalyInfo;
  readonly stateWithheldCents?: Cents;
  readonly stateEstimatedPaymentsCents?: Cents;
  /** IRC §911 foreign earned income exclusion added back into Schedule 1-A MAGI. */
  readonly foreignEarnedIncomeExclusionCents?: Cents;
  /** IRC §931 possessions exclusion added back into Schedule 1-A MAGI. */
  readonly section931ExclusionCents?: Cents;
  /** IRC §933 Puerto Rico exclusion added back into Schedule 1-A MAGI. */
  readonly section933ExclusionCents?: Cents;
}

/** Type `CalculationTraceEntry`. */
export interface CalculationTraceEntry {
  readonly form: string;
  readonly line: string;
  readonly label: string;
  readonly amountCents: Cents;
  readonly irsCitation: string;
  readonly formula?: string;
}

/** Type `TaxDiagnostic`. */
export interface TaxDiagnostic {
  readonly severity: 'info' | 'warning' | 'error';
  readonly code: string;
  readonly message: string;
}

/** Type `SalyCarryforwards`. */
export interface SalyCarryforwards {
  readonly shortTermCapitalLossCents: Cents;
  readonly longTermCapitalLossCents: Cents;
  readonly qbiLossCents: Cents;
  readonly iraBasisCents: Cents;
  readonly passiveActivityLossCents: Cents;
}

/** Type `Form1040Result`. */
export interface Form1040Result {
  readonly taxYear: TaxYear;
  readonly packMeta: FormPackMeta;
  readonly filingStatus: FilingStatus;
  readonly filingMode: FilingMode;
  readonly wagesCents: Cents;
  readonly taxableInterestCents: Cents;
  readonly taxExemptInterestCents: Cents;
  readonly ordinaryDividendsCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly iraDistributionsTaxableCents: Cents;
  readonly capitalGainOrLossCents: Cents;
  readonly scheduleCNetProfitCents: Cents;
  readonly scheduleENetIncomeCents: Cents; readonly scheduleFNetProfitCents: Cents;
  readonly schedule1AdditionalIncomeCents: Cents;
  readonly totalIncomeCents: Cents;
  readonly deductibleHalfSeTaxCents: Cents;
  readonly schedule1AdjustmentsCents: Cents;
  readonly agiCents: Cents;
  readonly standardDeductionCents: Cents;
  readonly itemizedDeductionCents: Cents;
  readonly itemizedDetails?: ScheduleADetails;
  readonly deductionUsed: 'standard' | 'itemized';
  readonly deductionAmountCents: Cents;
  readonly seniorDeductionCents: Cents;
  readonly qbiDeductionCents: Cents;
  readonly taxableIncomeCents: Cents;
  readonly regularAndLtcgTaxCents: Cents;
  readonly selfEmploymentTaxCents: Cents;
  readonly wageReview?: ReturnType<typeof withholdingReview> & {
    readonly netSeEarningsCents: Cents;
    readonly socialSecurityTaxCents: Cents;
    readonly medicareTaxCents: Cents;
  };
  readonly niitCents: Cents;
  readonly additionalMedicareTaxCents: Cents; readonly amtCents: Cents;
  readonly form8959?: Form8959Result;
  readonly schedule2OtherTaxesCents: Cents;
  readonly totalTaxBeforeCreditsCents: Cents;
  readonly childTaxCreditNonrefundableCents: Cents;
  readonly saversCreditCents: Cents;
  readonly foreignTaxCreditCents: Cents;
  readonly schedule3NonrefundableCreditsCents: Cents;
  readonly totalTaxCents: Cents;
  readonly federalWithholdingCents: Cents;
  readonly estimatedPaymentsCents: Cents;
  readonly additionalChildTaxCreditCents: Cents;
  readonly eitcCents: Cents;
  readonly totalPaymentsCents: Cents;
  readonly refundCents: Cents;
  readonly amountOwedCents: Cents;
  readonly form4562TotalDepreciationCents: Cents;
  readonly form8582DisallowedLossCents: Cents;
  readonly form8582?: Form8582Result | null;
  readonly form6781ShortTermCents: Cents;
  readonly form6781LongTermCents: Cents;
  readonly washSaleDisallowedCents: Cents;
  readonly brokerWashSaleDisallowedCents: Cents;
  readonly inferredWashSaleDisallowedCents: Cents;
  readonly marketDiscountInterestCents: Cents;
  readonly salyCarryforwards: SalyCarryforwards;
  readonly trace: readonly CalculationTraceEntry[];
  readonly diagnostics: readonly TaxDiagnostic[];
}
