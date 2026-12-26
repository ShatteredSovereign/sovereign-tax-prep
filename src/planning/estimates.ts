/**
 * Quarterly Estimated Tax Payment Engine (IRC § 6654 & Form 2210 Schedule AI).
 * - 100% / 110% Prior-Year Safe Harbor ($150k AGI threshold, $75k MFS)
 * - 90% Current-Year Projected Tax & $1,000 Underpayment Exception
 * - Form 2210 Schedule AI Annualized Income Installment Method for lumpy income
 * - Mid-Year True-Up Recalculation after actual Q1/Q2/Q3 remittances
 * - Exact integer-cent reconciliation across Q1..Q4 + optional State ES schedule
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, dollars, sumCents, type Cents } from '../core/money.ts';
import { getStatePlugin, listAllStates } from '../states/catalog.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';
import { computeAnnualizedSchedule } from './estimates-ai.ts';
import { validateQuarterlyEstimatesInput } from './input-validation.ts';
import type {
  MidYearActualPayments, QuarterlyEstimatesInput, QuarterlyEstimatesResult,
  QuarterInstallment, QuarterNumber, StateEstimateSchedule,
} from './types.ts';

const HIGH_INCOME_THRESHOLD_DEFAULT = dollars(150_000);
const HIGH_INCOME_THRESHOLD_MFS = dollars(75_000);
const UNDERPAYMENT_EXCEPTION_CENTS = dollars(1_000);
const SAFE_HARBOR_100_BPS = 10_000;
const SAFE_HARBOR_110_BPS = 11_000;
const CURRENT_YEAR_90_BPS = 9_000;
const QUARTERS: readonly QuarterNumber[] = [1, 2, 3, 4];
const QUARTER_COUNT = 4;

function assertNonNegCents(value: number | undefined, label: string): Cents {
  const v = value ?? 0;
  assertCents(v, label);
  if (v < 0) fail('INVALID_INPUT', label + ' must be non-negative cents; received ' + String(v));
  return v;
}

function quarterDueDate(taxYear: TaxYear, quarter: QuarterNumber): string {
  if (quarter === 1) return String(taxYear) + '-04-15';
  if (quarter === 2) return String(taxYear) + '-06-15';
  if (quarter === 3) return String(taxYear) + '-09-15';
  return String(taxYear + 1) + '-01-15';
}

/** Split an integer cent total across N buckets with exact cent reconciliation. */
export function splitExactCents(totalCents: Cents, count: number): readonly Cents[] {
  assertNonNegCents(totalCents, 'totalCents');
  if (!Number.isInteger(count) || count <= 0) {
    fail('INVALID_INPUT', 'count must be a positive integer; received ' + String(count));
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  const out: Cents[] = [];
  for (let i = 0; i < count; i++) out.push(base + (i < remainder ? 1 : 0));
  return out;
}

function extractActualPayments(actual?: MidYearActualPayments): readonly [Cents, Cents, Cents, Cents] {
  return [
    assertNonNegCents(actual?.q1Cents, 'actualPaymentsMade.q1Cents'),
    assertNonNegCents(actual?.q2Cents, 'actualPaymentsMade.q2Cents'),
    assertNonNegCents(actual?.q3Cents, 'actualPaymentsMade.q3Cents'),
    assertNonNegCents(actual?.q4Cents, 'actualPaymentsMade.q4Cents'),
  ];
}

function inferCompletedQuarters(input: QuarterlyEstimatesInput): number {
  if (input.completedQuarters !== undefined) return input.completedQuarters;
  const a = input.actualPaymentsMade;
  if (!a) return 0;
  if (a.q3Cents !== undefined) return 3;
  if (a.q2Cents !== undefined) return 2;
  return a.q1Cents !== undefined ? 1 : 0;
}

function buildOneInstallmentRow(params: {
  readonly taxYear: TaxYear;
  readonly quarter: QuarterNumber;
  readonly formLabel: string;
  readonly scheduledCents: Cents;
  readonly actualPaidCents: Cents;
  readonly isCompleted: boolean;
  readonly remainingDueCents: Cents;
}): QuarterInstallment {
  const status: QuarterInstallment['status'] = params.isCompleted
    ? 'paid'
    : params.remainingDueCents === 0 ? 'covered' : 'due';
  return {
    quarter: params.quarter,
    dueDate: quarterDueDate(params.taxYear, params.quarter),
    formLabel: params.formLabel,
    scheduledAmountCents: params.scheduledCents,
    actualPaidCents: params.actualPaidCents,
    remainingDueCents: params.remainingDueCents,
    status,
  };
}

function buildInstallmentRows(params: {
  readonly taxYear: TaxYear;
  readonly formLabel: string;
  readonly scheduled: readonly Cents[];
  readonly actuals: readonly [Cents, Cents, Cents, Cents];
  readonly completedQuarters: number;
  readonly netRequiredCents: Cents;
}): readonly QuarterInstallment[] {
  const paidSoFar = sumCents(params.actuals.slice(0, params.completedQuarters));
  const remainingTotal = clampMinZero(params.netRequiredCents - paidSoFar);
  const remainingCount = QUARTER_COUNT - params.completedQuarters;
  const remainingSplit = remainingCount > 0 ? splitExactCents(remainingTotal, remainingCount) : [];
  return QUARTERS.map((quarter, idx) => {
    const isCompleted = idx < params.completedQuarters;
    const remainingDueCents = isCompleted ? 0 : (remainingSplit[idx - params.completedQuarters] ?? 0);
    return buildOneInstallmentRow({
      taxYear: params.taxYear, quarter, formLabel: params.formLabel,
      scheduledCents: params.scheduled[idx] ?? 0, actualPaidCents: params.actuals[idx] ?? 0,
      isCompleted, remainingDueCents,
    });
  });
}

function buildStateSchedule(input: QuarterlyEstimatesInput): StateEstimateSchedule | undefined {
  if (!input.stateCode) return undefined;
  const plugin = getStatePlugin(input.stateCode);
  const code = plugin.stateCode;
  const entry = listAllStates().find((s) => s.stateCode === code);
  const hasIncomeTax = entry ? entry.hasIndividualIncomeTax : true;
  const formLabel = code === 'LA' ? 'LA IT-540ES' : code + ' Estimated Tax';
  const zeros: readonly [Cents, Cents, Cents, Cents] = [0, 0, 0, 0];
  if (!hasIncomeTax) {
    return {
      stateCode: code, hasIndividualIncomeTax: false, formLabel,
      requiredAnnualPaymentCents: 0, netEstimatedTaxRequiredCents: 0,
      installments: buildInstallmentRows({
        taxYear: input.taxYear, formLabel, scheduled: zeros, actuals: zeros, completedQuarters: 0, netRequiredCents: 0,
      }),
    };
  }
  const prior = assertNonNegCents(input.statePriorYearTaxCents, 'statePriorYearTaxCents');
  const current = assertNonNegCents(input.stateCurrentYearProjectedTaxCents, 'stateCurrentYearProjectedTaxCents');
  const withheld = assertNonNegCents(input.stateProjectedWithholdingCents, 'stateProjectedWithholdingCents');
  const overpay = assertNonNegCents(input.statePriorYearOverpaymentAppliedCents, 'statePriorYearOverpaymentAppliedCents');
  const required = Math.min(prior, applyRateBps(current, CURRENT_YEAR_90_BPS));
  const netReq = clampMinZero(required - withheld - overpay);
  return {
    stateCode: code, hasIndividualIncomeTax: true, formLabel,
    requiredAnnualPaymentCents: required, netEstimatedTaxRequiredCents: netReq,
    installments: buildInstallmentRows({
      taxYear: input.taxYear, formLabel, scheduled: splitExactCents(netReq, QUARTER_COUNT),
      actuals: zeros, completedQuarters: 0, netRequiredCents: netReq,
    }),
  };
}

function buildEstimateNotes(params: {
  readonly underpaymentException: boolean;
  readonly safeHarborRateBps: 10_000 | 11_000;
  readonly hasAnnualized: boolean;
  readonly completedQuarters: number;
}): readonly string[] {
  const notes: string[] = [];
  if (params.underpaymentException) {
    notes.push('IRC § 6654(e)(1) underpayment exception applies: projected tax minus withholding is under $1,000.');
  } else if (params.safeHarborRateBps === SAFE_HARBOR_110_BPS) {
    notes.push('High-income 110% prior-year safe harbor applies (prior-year AGI exceeded threshold).');
  }
  if (params.hasAnnualized) notes.push('Form 2210 Schedule AI annualized income installment method applied for uneven quarterly income.');
  if (params.completedQuarters > 0) {
    notes.push('Mid-year true-up recalculated remaining installments after Q1..Q' + String(params.completedQuarters) + ' actual payments.');
  }
  return notes;
}

function pickEstimateMethod(params: {
  readonly hasAi: boolean;
  readonly underpaymentException: boolean;
  readonly safeHarborAnnual: Cents;
  readonly currentYear90: Cents;
}): QuarterlyEstimatesResult['selectedMethod'] {
  if (params.hasAi) return 'annualized-income';
  if (params.underpaymentException) return 'underpayment-exception';
  return params.safeHarborAnnual <= params.currentYear90 ? 'prior-year-safe-harbor' : 'current-year-90';
}

function computeSafeHarborCore(params: {
  readonly filingStatus: FilingStatus;
  readonly priorAgi: Cents;
  readonly priorTax: Cents;
  readonly currentTax: Cents;
  readonly withholding: Cents;
}) {
  const threshold = params.filingStatus === 'mfs' ? HIGH_INCOME_THRESHOLD_MFS : HIGH_INCOME_THRESHOLD_DEFAULT;
  const safeHarborRateBps: 10_000 | 11_000 = params.priorAgi > threshold ? SAFE_HARBOR_110_BPS : SAFE_HARBOR_100_BPS;
  const safeHarborAnnual = applyRateBps(params.priorTax, safeHarborRateBps);
  const currentYear90 = applyRateBps(params.currentTax, CURRENT_YEAR_90_BPS);
  const underpaymentException = clampMinZero(params.currentTax - params.withholding) < UNDERPAYMENT_EXCEPTION_CENTS;
  return {
    threshold, safeHarborRateBps, safeHarborAnnual, currentYear90, underpaymentException,
    requiredAnnual: underpaymentException ? 0 : Math.min(safeHarborAnnual, currentYear90),
  };
}

/**
 * Compute IRC § 6654 Quarterly Estimated Tax Payments with optional Form 2210 Schedule AI
 * annualized income installments, mid-year true-up recalculation, and state ES schedule.
 */
export function computeQuarterlyEstimates(input: QuarterlyEstimatesInput): QuarterlyEstimatesResult {
  validateQuarterlyEstimatesInput(input);
  const priorAgi = assertCents(input.priorYearAgiCents, 'priorYearAgiCents');
  const priorTax = assertNonNegCents(input.priorYearTaxCents, 'priorYearTaxCents');
  const currentTax = assertNonNegCents(input.currentYearProjectedTaxCents, 'currentYearProjectedTaxCents');
  const withholding = assertNonNegCents(input.projectedWithholdingCents, 'projectedWithholdingCents');
  const overpayment = assertNonNegCents(input.priorYearOverpaymentAppliedCents, 'priorYearOverpaymentAppliedCents');
  const core = computeSafeHarborCore({ filingStatus: input.filingStatus, priorAgi, priorTax, currentTax, withholding });
  const ai = input.annualizedPeriods
    ? computeAnnualizedSchedule({
      periods: input.annualizedPeriods, taxYear: input.taxYear, filingStatus: input.filingStatus,
      regularRequiredAnnualCents: core.requiredAnnual, withholdingCents: withholding, overpaymentCents: overpayment,
    })
    : undefined;
  const netEstimated = ai ? sumCents(ai.netAmounts) : clampMinZero(core.requiredAnnual - withholding - overpayment);
  const scheduled = ai ? ai.netAmounts : splitExactCents(netEstimated, QUARTER_COUNT);
  const actuals = extractActualPayments(input.actualPaymentsMade);
  const completedQuarters = inferCompletedQuarters(input);
  const totalActualPaid = sumCents(actuals);
  return {
    taxYear: input.taxYear, filingStatus: input.filingStatus,
    safeHarborRateBps: core.safeHarborRateBps, highIncomeThresholdCents: core.threshold,
    safeHarborAnnualCents: core.safeHarborAnnual, currentYear90AnnualCents: core.currentYear90,
    underpaymentExceptionApplies: core.underpaymentException,
    selectedMethod: pickEstimateMethod({
      hasAi: ai !== undefined, underpaymentException: core.underpaymentException,
      safeHarborAnnual: core.safeHarborAnnual, currentYear90: core.currentYear90,
    }),
    requiredAnnualPaymentCents: core.requiredAnnual, projectedWithholdingCents: withholding,
    priorYearOverpaymentAppliedCents: overpayment, netEstimatedTaxRequiredCents: netEstimated,
    totalActualPaidCents: totalActualPaid,
    remainingRequiredCents: clampMinZero(netEstimated - totalActualPaid),
    overpaymentSoFarCents: clampMinZero(totalActualPaid - netEstimated),
    installments: buildInstallmentRows({
      taxYear: input.taxYear, formLabel: 'Form 1040-ES', scheduled, actuals, completedQuarters, netRequiredCents: netEstimated,
    }),
    ...(ai ? { annualizedDetails: ai.details } : {}),
    ...(input.stateCode ? { stateSchedule: buildStateSchedule(input) } : {}),
    notes: buildEstimateNotes({
      underpaymentException: core.underpaymentException, safeHarborRateBps: core.safeHarborRateBps,
      hasAnnualized: ai !== undefined, completedQuarters,
    }),
  };
}
