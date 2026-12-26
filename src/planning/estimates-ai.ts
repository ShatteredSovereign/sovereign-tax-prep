/**
 * Form 2210 Schedule AI — Annualized Income Installment Method for lumpy/seasonal income.
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, computeBracketTax, type Cents } from '../core/money.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import type { FederalTaxPack, FilingStatus, TaxYear } from '../tax-packs/types.ts';
import type { AnnualizedPeriodInput, AnnualizedQuarterDetail, QuarterNumber } from './types.ts';

const QUARTERS_PER_YEAR = 4;

interface AiPeriodSpec {
  readonly quarter: QuarterNumber;
  readonly label: string;
  readonly factorBps: number;
  readonly cumulativePctBps: number;
}

const AI_SPECS: readonly AiPeriodSpec[] = [
  { quarter: 1, label: 'Jan 1 – Mar 31', factorBps: 40_000, cumulativePctBps: 2_250 },
  { quarter: 2, label: 'Jan 1 – May 31', factorBps: 24_000, cumulativePctBps: 4_500 },
  { quarter: 3, label: 'Jan 1 – Aug 31', factorBps: 15_000, cumulativePctBps: 6_750 },
  { quarter: 4, label: 'Jan 1 – Dec 31', factorBps: 10_000, cumulativePctBps: 9_000 },
];

interface AiQuarterState {
  cumulativePriorRequired: Cents;
  carryoverShortfall: Cents;
  remainingOverpayment: Cents;
}

function assertNonNegAi(value: number | undefined, label: string): Cents {
  const v = value ?? 0;
  assertCents(v, label);
  if (v < 0) fail('INVALID_INPUT', label + ' must be non-negative cents; received ' + String(v));
  return v;
}

function splitQuarterCents(totalCents: Cents): readonly Cents[] {
  const base = Math.floor(totalCents / QUARTERS_PER_YEAR);
  const rem = totalCents - base * QUARTERS_PER_YEAR;
  return [base + (rem > 0 ? 1 : 0), base + (rem > 1 ? 1 : 0), base + (rem > 2 ? 1 : 0), base];
}

function computeOneAiQuarter(params: {
  readonly spec: AiPeriodSpec;
  readonly period: AnnualizedPeriodInput;
  readonly pack: FederalTaxPack;
  readonly filingStatus: FilingStatus;
  readonly regularQuarterCents: Cents;
  readonly withholdingQuarterCents: Cents;
  readonly state: AiQuarterState;
}): AnnualizedQuarterDetail {
  const { spec, period, pack, filingStatus, state } = params;
  const ytdIncome = assertCents(period.cumulativeIncomeCents, 'Q' + String(spec.quarter) + ' cumulativeIncomeCents');
  const ytdOther = assertNonNegAi(period.cumulativeOtherTaxesCents, 'Q' + String(spec.quarter) + ' cumulativeOtherTaxesCents');
  const stdDed = pack.standardDeduction[filingStatus];
  const annualizedIncome = applyRateBps(clampMinZero(ytdIncome), spec.factorBps);
  const annualizedDed = period.cumulativeDeductionsCents !== undefined
    ? Math.max(stdDed, applyRateBps(assertNonNegAi(period.cumulativeDeductionsCents, 'cumulativeDeductionsCents'), spec.factorBps))
    : stdDed;
  const annualizedTax = computeBracketTax(clampMinZero(annualizedIncome - annualizedDed), pack.ordinaryBrackets[filingStatus])
    + applyRateBps(ytdOther, spec.factorBps);
  const aiReq = clampMinZero(applyRateBps(annualizedTax, spec.cumulativePctBps) - state.cumulativePriorRequired);
  const regularCap = params.regularQuarterCents + state.carryoverShortfall;
  const reqBeforeCredits = Math.min(aiReq, regularCap);
  state.carryoverShortfall = clampMinZero(regularCap - reqBeforeCredits);
  state.cumulativePriorRequired += reqBeforeCredits;
  const afterWh = clampMinZero(reqBeforeCredits - params.withholdingQuarterCents);
  const appliedOver = Math.min(state.remainingOverpayment, afterWh);
  state.remainingOverpayment -= appliedOver;
  return {
    quarter: spec.quarter,
    periodLabel: spec.label,
    annualizationFactorBps: spec.factorBps,
    cumulativeRequiredPctBps: spec.cumulativePctBps,
    annualizedIncomeCents: annualizedIncome,
    annualizedTaxCents: annualizedTax,
    requiredInstallmentBeforeCreditsCents: reqBeforeCredits,
    netInstallmentDueCents: afterWh - appliedOver,
  };
}

/** Compute Form 2210 Schedule AI per-quarter installments for uneven YTD income. */
export function computeAnnualizedSchedule(params: {
  readonly periods: readonly AnnualizedPeriodInput[];
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly regularRequiredAnnualCents: Cents;
  readonly withholdingCents: Cents;
  readonly overpaymentCents: Cents;
}): { readonly details: readonly AnnualizedQuarterDetail[]; readonly netAmounts: readonly Cents[] } {
  if (params.periods.length !== QUARTERS_PER_YEAR) {
    fail('INVALID_INPUT', 'annualizedPeriods must contain exactly 4 quarterly periods; received ' + String(params.periods.length));
  }
  const byQ = new Map<QuarterNumber, AnnualizedPeriodInput>(params.periods.map((p) => [p.quarter, p]));
  const pack = getFederalTaxPack(params.taxYear);
  const regSplit = splitQuarterCents(params.regularRequiredAnnualCents);
  const whSplit = splitQuarterCents(params.withholdingCents);
  const state: AiQuarterState = {
    cumulativePriorRequired: 0,
    carryoverShortfall: 0,
    remainingOverpayment: params.overpaymentCents,
  };
  const details = AI_SPECS.map((spec, i) => {
    const period = byQ.get(spec.quarter);
    if (!period) fail('INVALID_INPUT', 'Missing annualized period for Q' + String(spec.quarter));
    return computeOneAiQuarter({
      spec, period, pack, filingStatus: params.filingStatus,
      regularQuarterCents: regSplit[i] ?? 0, withholdingQuarterCents: whSplit[i] ?? 0, state,
    });
  });
  return { details, netAmounts: details.map((d) => d.netInstallmentDueCents) };
}
