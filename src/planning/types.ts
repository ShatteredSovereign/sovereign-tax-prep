/**
 * Tax Planning & Quarterly Estimated Tax Engine Types (IRC §§ 6654, 453, 1202, 1245, 199A, IRMAA).
 * All monetary amounts are signed or non-negative integer US cents (FM-023, FM-029).
 */
import type { Cents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';

/** Quarter index (1..4). */
export type QuarterNumber = 1 | 2 | 3 | 4;

/** Cumulative YTD income input for one Form 2210 Schedule AI annualization period. */
export interface AnnualizedPeriodInput {
  readonly quarter: QuarterNumber;
  readonly cumulativeIncomeCents: Cents;
  readonly cumulativeDeductionsCents?: Cents;
  readonly cumulativeOtherTaxesCents?: Cents;
}

/** Per-quarter breakdown produced by Form 2210 Schedule AI. */
export interface AnnualizedQuarterDetail {
  readonly quarter: QuarterNumber;
  readonly periodLabel: string;
  readonly annualizationFactorBps: number;
  readonly cumulativeRequiredPctBps: number;
  readonly annualizedIncomeCents: Cents;
  readonly annualizedTaxCents: Cents;
  readonly requiredInstallmentBeforeCreditsCents: Cents;
  readonly netInstallmentDueCents: Cents;
}

/** Actual estimated tax payments already remitted in earlier quarters (mid-year true-up). */
export interface MidYearActualPayments {
  readonly q1Cents?: Cents;
  readonly q2Cents?: Cents;
  readonly q3Cents?: Cents;
  readonly q4Cents?: Cents;
}

/** Input to the Quarterly Estimated Tax Engine (IRC § 6654 & Form 2210 Schedule AI). */
export interface QuarterlyEstimatesInput {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly priorYearAgiCents: Cents;
  readonly priorYearTaxCents: Cents;
  readonly currentYearProjectedTaxCents: Cents;
  readonly projectedWithholdingCents?: Cents;
  readonly priorYearOverpaymentAppliedCents?: Cents;
  readonly annualizedPeriods?: readonly AnnualizedPeriodInput[];
  readonly actualPaymentsMade?: MidYearActualPayments;
  readonly completedQuarters?: 0 | 1 | 2 | 3;
  readonly stateCode?: string;
  readonly statePriorYearTaxCents?: Cents;
  readonly stateCurrentYearProjectedTaxCents?: Cents;
  readonly stateProjectedWithholdingCents?: Cents;
  readonly statePriorYearOverpaymentAppliedCents?: Cents;
}

/** Single quarterly installment row with due date and exact integer-cent amounts. */
export interface QuarterInstallment {
  readonly quarter: QuarterNumber;
  readonly dueDate: string;
  readonly formLabel: string;
  readonly scheduledAmountCents: Cents;
  readonly actualPaidCents: Cents;
  readonly remainingDueCents: Cents;
  readonly status: 'paid' | 'due' | 'covered';
}

/** State estimated tax schedule accompanying the federal schedule. */
export interface StateEstimateSchedule {
  readonly stateCode: string;
  readonly hasIndividualIncomeTax: boolean;
  readonly formLabel: string;
  readonly requiredAnnualPaymentCents: Cents;
  readonly netEstimatedTaxRequiredCents: Cents;
  readonly installments: readonly QuarterInstallment[];
}

/** Complete Quarterly Estimated Tax calculation result. */
export interface QuarterlyEstimatesResult {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly safeHarborRateBps: 10_000 | 11_000;
  readonly highIncomeThresholdCents: Cents;
  readonly safeHarborAnnualCents: Cents;
  readonly currentYear90AnnualCents: Cents;
  readonly underpaymentExceptionApplies: boolean;
  readonly selectedMethod: 'prior-year-safe-harbor' | 'current-year-90' | 'underpayment-exception' | 'annualized-income';
  readonly requiredAnnualPaymentCents: Cents;
  readonly projectedWithholdingCents: Cents;
  readonly priorYearOverpaymentAppliedCents: Cents;
  readonly netEstimatedTaxRequiredCents: Cents;
  readonly totalActualPaidCents: Cents;
  readonly remainingRequiredCents: Cents;
  readonly overpaymentSoFarCents: Cents;
  readonly installments: readonly QuarterInstallment[];
  readonly annualizedDetails?: readonly AnnualizedQuarterDetail[];
  readonly stateSchedule?: StateEstimateSchedule;
  readonly notes: readonly string[];
}

/** Named What-If scenario layered onto a baseline Form 1040 return. */
export interface WhatIfScenarioInput {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly input: Form1040Input;
  readonly grossCashProceedsCents?: Cents;
  readonly extraEmployerPayrollTaxCents?: Cents;
  readonly extraEmployeePayrollTaxCents?: Cents;
  readonly advisories?: readonly string[];
}

/** Input to the Multi-Scenario What-If Comparison Engine. */
export interface CompareScenariosInput {
  readonly baselineName?: string;
  readonly baseline: Form1040Input;
  readonly scenarios: readonly WhatIfScenarioInput[];
  readonly stateCode?: string;
}

/** Detailed tax breakdown for one evaluated scenario (or baseline). */
export interface ScenarioComparisonRow {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isBaseline: boolean;
  readonly totalIncomeCents: Cents;
  readonly agiCents: Cents;
  readonly deductionAmountCents: Cents;
  readonly qbiDeductionCents: Cents;
  readonly qbiPhaseoutImpactCents: Cents;
  readonly taxableIncomeCents: Cents;
  readonly regularFederalTaxCents: Cents;
  readonly preferentialLtcgTaxCents: Cents;
  readonly niitCents: Cents;
  readonly additionalMedicareTaxCents: Cents;
  readonly selfEmploymentTaxCents: Cents;
  readonly extraPayrollTaxCents: Cents;
  readonly federalTotalTaxCents: Cents;
  readonly stateTaxCents: Cents;
  readonly totalCombinedTaxCents: Cents;
  readonly effectiveRateBps: number;
  readonly marginalBracketBps: number;
  readonly deltaTaxVsBaselineCents: Cents;
  readonly deltaTaxVsBaselineBps: number | null;
  readonly netAfterTaxIncomeCents: Cents;
  readonly netAfterTaxCashInPocketCents: Cents;
  readonly federalResult: Form1040Result;
  readonly advisories: readonly string[];
}

/** Complete Side-by-Side Comparison Matrix for Baseline + up to 6 What-If scenarios. */
export interface ScenarioComparisonMatrix {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly stateCode?: string;
  readonly baseline: ScenarioComparisonRow;
  readonly scenarios: readonly ScenarioComparisonRow[];
  readonly allRows: readonly ScenarioComparisonRow[];
}

/** IRMAA Medicare Part B/D surcharge tier definition. */
export interface IrmaaTier {
  readonly tier: number;
  readonly label: string;
  readonly thresholdCents: Cents;
  readonly partBAnnualPerPersonCents: Cents;
  readonly partDAnnualPerPersonCents: Cents;
}

/** IRMAA assessment for a given MAGI and filing status. */
export interface IrmaaAssessment {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly magiCents: Cents;
  readonly tier: number;
  readonly tierLabel: string;
  readonly cliffTriggered: boolean;
  readonly partBAnnualPerPersonCents: Cents;
  readonly partDAnnualPerPersonCents: Cents;
  readonly totalAnnualPerPersonCents: Cents;
  readonly householdAnnualCents: Cents;
  readonly nextCliffThresholdCents: Cents | null;
  readonly centsToNextCliff: Cents | null;
}

/** Input for the Business Exit / Sale Modeler (Stock vs. Asset vs. § 453 vs. § 1202). */
export interface BusinessExitInput {
  readonly baseline: Form1040Input;
  readonly stateCode?: string;
  readonly businessName?: string;
  readonly salePricesCents: readonly Cents[];
  readonly stockBasisCents: Cents;
  readonly assetBasisCents?: Cents;
  readonly depreciationRecaptureCents?: Cents;
  readonly installmentYears?: number;
  readonly installmentDownPaymentBps?: number;
  readonly includeAssetSale?: boolean;
  readonly includeInstallmentSale?: boolean;
  readonly includeQsbsCheck?: boolean;
  readonly qsbsEligible?: boolean;
}

/** Multi-year summary for an IRC § 453 installment sale. */
export interface InstallmentMultiYearSummary {
  readonly salePriceCents: Cents;
  readonly totalGainCents: Cents;
  readonly years: number;
  readonly downPaymentBps: number;
  readonly cumulativeTaxCents: Cents;
  readonly lumpSumTaxCents: Cents;
  readonly cumulativeTaxSavingsCents: Cents;
  readonly cumulativeNiitSavingsCents: Cents;
}

/** Output of the Business Exit / Sale Modeler. */
export interface BusinessExitComparison {
  readonly matrix: ScenarioComparisonMatrix;
  readonly installmentSummary?: InstallmentMultiYearSummary;
  readonly qsbsExclusionCapCents: Cents;
  readonly qsbsEligibilityNotes: readonly string[];
}

/** Input for the Roth IRA Conversion / Rollover Ladder Modeler. */
export interface RothConversionInput {
  readonly baseline: Form1040Input;
  readonly stateCode?: string;
  readonly traditionalIraBalanceCents?: Cents;
  readonly targetBracketRatesBps?: readonly number[];
  readonly customAmountsCents?: readonly Cents[];
  readonly bothSpousesOnMedicare?: boolean;
  readonly assumedGrowthRateBps?: number;
  readonly assumedFutureTaxRateBps?: number;
}

/** Metadata per Roth conversion scenario. */
export interface RothConversionScenarioDetail {
  readonly scenarioId: string;
  readonly conversionAmountCents: Cents;
  readonly incrementalTaxCents: Cents;
  readonly effectiveConversionRateBps: number;
  readonly niitDeltaCents: Cents;
  readonly irmaaBaseline: IrmaaAssessment;
  readonly irmaaAfter: IrmaaAssessment;
  readonly irmaaAnnualSurchargeDeltaCents: Cents;
  readonly breakevenYears: number | null;
}

/** Output of the Roth IRA Conversion / Rollover Ladder Modeler. */
export interface RothConversionComparison {
  readonly matrix: ScenarioComparisonMatrix;
  readonly details: readonly RothConversionScenarioDetail[];
}

/** Input for the Entity Choice & S-Corp Reasonable Compensation Optimizer. */
export interface EntityComparisonInput {
  readonly baseline: Form1040Input;
  readonly stateCode?: string;
  readonly businessName?: string;
  readonly netBusinessProfitCents: Cents;
  readonly candidateSalariesCents: readonly Cents[];
}

/** Per-candidate breakdown for Sole Prop vs. S-Corp comparison. */
export interface EntityCandidateDetail {
  readonly scenarioId: string;
  readonly entityType: 'sole-prop' | 's-corp';
  readonly w2SalaryCents: Cents;
  readonly k1PassThroughCents: Cents;
  readonly employerFicaCents: Cents;
  readonly employeeFicaCents: Cents;
  readonly qbiDeductionCents: Cents;
  readonly totalTaxBurdenCents: Cents;
  readonly netSavingsVsSolePropCents: Cents;
  readonly reasonableCompWarning: string | null;
}

/** Output of the Entity Choice & S-Corp Optimizer. */
export interface EntityComparisonResult {
  readonly matrix: ScenarioComparisonMatrix;
  readonly details: readonly EntityCandidateDetail[];
  readonly optimalScenarioId: string;
}

/** Input to the Printable Client Tax Planning Advisory Report. */
export interface PlanningReportInput {
  readonly title: string;
  readonly clientName: string;
  readonly firmName?: string;
  readonly preparerName?: string;
  readonly preparedDate?: string;
  readonly matrix: ScenarioComparisonMatrix;
  readonly estimates?: QuarterlyEstimatesResult;
  readonly warnings?: readonly string[];
  readonly takeaways?: readonly string[];
}
