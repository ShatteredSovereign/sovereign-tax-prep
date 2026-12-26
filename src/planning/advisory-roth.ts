/**
 * Roth IRA Conversion & Traditional IRA Rollover Ladder Modeler:
 * - Auto-computes exact bracket-fill headroom (e.g. top of 22%, 24%, 32% brackets)
 * - Supports custom conversion amounts capped at Traditional IRA balance
 * - Checks Medicare IRMAA Part B/D surcharge cliffs (exact cents to next cliff or triggered surcharge)
 * - Evaluates 3.8% NIIT ripple impact and multi-year breakeven vs. keeping Traditional IRA
 */
import { fail } from '../core/errors.ts';
import { assertCents, clampMinZero, formatUsd, type Cents } from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input, Form1099R } from '../federal/types.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import { assessIrmaa } from './irmaa.ts';
import { compareTaxScenarios } from './scenarios.ts';
import type {
  RothConversionComparison, RothConversionInput, RothConversionScenarioDetail, WhatIfScenarioInput,
} from './types.ts';

const DEFAULT_TARGET_BRACKETS_BPS: readonly number[] = [2_200, 2_400, 3_200];
const DEFAULT_GROWTH_BPS = 700;
const DEFAULT_FUTURE_TAX_BPS = 2_400;
const TAXABLE_DRAG_RATE_BPS = 1_500;
const MAX_BREAKEVEN_YEARS = 50;
const BPS_SCALE = 10_000;

interface RothCandidate {
  readonly id: string;
  readonly name: string;
  readonly amountCents: Cents;
}

function resolveIraCap(balance: Cents | undefined): Cents | null {
  if (balance === undefined) return null;
  assertCents(balance, 'traditionalIraBalanceCents');
  if (balance <= 0) fail('INVALID_INPUT', 'traditionalIraBalanceCents must be positive');
  return balance;
}

function makeBracketCandidate(params: {
  readonly rateBps: number;
  readonly brackets: readonly { readonly upToCents: Cents | null; readonly rateBps: number }[];
  readonly unusedDed: Cents;
  readonly ordinaryTaxable: Cents;
  readonly cap: Cents | null;
}): RothCandidate | null {
  const bracket = params.brackets.find((b) => b.rateBps === params.rateBps);
  if (!bracket || bracket.upToCents === null) return null;
  const raw = params.unusedDed + clampMinZero(bracket.upToCents - params.ordinaryTaxable);
  const amount = params.cap !== null ? Math.min(raw, params.cap) : raw;
  if (amount <= 0) return null;
  const pct = String(params.rateBps / 100);
  return { id: 'fill-' + pct + 'pct', name: 'Fill ' + pct + '% Bracket (' + formatUsd(amount) + ')', amountCents: amount };
}

function computeBracketFillCandidates(input: RothConversionInput): readonly RothCandidate[] {
  const baseResult = computeForm1040(input.baseline);
  const brackets = getFederalTaxPack(input.baseline.taxYear).ordinaryBrackets[input.baseline.filingStatus];
  const prefIncome = Math.min(
    baseResult.taxableIncomeCents,
    clampMinZero(baseResult.capitalGainOrLossCents) + clampMinZero(baseResult.qualifiedDividendsCents),
  );
  const ordinaryTaxable = clampMinZero(baseResult.taxableIncomeCents - prefIncome);
  const unusedDed = clampMinZero(baseResult.deductionAmountCents + baseResult.seniorDeductionCents - baseResult.agiCents);
  const cap = resolveIraCap(input.traditionalIraBalanceCents);
  const out: RothCandidate[] = [];
  for (const rateBps of input.targetBracketRatesBps ?? DEFAULT_TARGET_BRACKETS_BPS) {
    const item = makeBracketCandidate({ rateBps, brackets, unusedDed, ordinaryTaxable, cap });
    if (item) out.push(item);
  }
  return out;
}

function buildCandidates(input: RothConversionInput): readonly { readonly id: string; readonly name: string; readonly amountCents: Cents }[] {
  if (input.customAmountsCents && input.customAmountsCents.length > 0) {
    const cap = input.traditionalIraBalanceCents !== undefined
      ? assertCents(input.traditionalIraBalanceCents, 'traditionalIraBalanceCents')
      : null;
    return input.customAmountsCents.map((amt, idx) => {
      assertCents(amt, 'customAmountsCents[' + String(idx) + ']');
      if (amt <= 0) fail('INVALID_INPUT', 'Roth conversion amount must be positive cents; received ' + String(amt));
      const capped = cap !== null ? Math.min(amt, cap) : amt;
      return { id: 'roth-' + String(idx + 1), name: 'Convert ' + formatUsd(capped), amountCents: capped };
    });
  }
  return computeBracketFillCandidates(input);
}

function estimateBreakevenYears(effectiveRateBps: number, futureRateBps: number, growthBps: number): number | null {
  if (futureRateBps >= effectiveRateBps) return 0;
  if (growthBps <= 0) return null;
  const g = growthBps / BPS_SCALE;
  const rNow = effectiveRateBps / BPS_SCALE;
  const rFuture = futureRateBps / BPS_SCALE;
  const drag = TAXABLE_DRAG_RATE_BPS / BPS_SCALE;
  const netGrowth = g * (1 - drag);
  for (let yr = 1; yr <= MAX_BREAKEVEN_YEARS; yr++) {
    const rothValue = Math.pow(1 + g, yr);
    const tradValue = Math.pow(1 + g, yr) * (1 - rFuture) + rNow * Math.pow(1 + netGrowth, yr);
    if (rothValue >= tradValue) return yr;
  }
  return null;
}

function append1099R(base: Form1040Input, conversionCents: Cents): Form1040Input {
  const dist: Form1099R = {
    payerName: 'Traditional IRA -> Roth IRA Conversion',
    grossDistributionCents: conversionCents,
    taxableAmountCents: conversionCents,
    isIraDistribution: true,
    federalWithheldCents: 0,
  };
  return { ...base, forms1099R: [...(base.forms1099R ?? []), dist] };
}

/**
 * Build Roth IRA Conversion scenarios with automatic bracket-fill headroom,
 * Medicare IRMAA cliff detection, NIIT ripple check, and multi-year breakeven estimate.
 */
function buildRothDetail(params: {
  readonly input: RothConversionInput;
  readonly row: { readonly id: string; readonly agiCents: Cents; readonly niitCents: Cents; readonly deltaTaxVsBaselineCents: Cents };
  readonly conversionAmountCents: Cents;
  readonly baselineNiitCents: Cents;
  readonly irmaaBaseline: ReturnType<typeof assessIrmaa>;
  readonly futureTaxBps: number;
  readonly growthBps: number;
}): RothConversionScenarioDetail {
  const { input, row, conversionAmountCents, irmaaBaseline } = params;
  const effBps = conversionAmountCents > 0 ? Math.round((row.deltaTaxVsBaselineCents * BPS_SCALE) / conversionAmountCents) : 0;
  const irmaaAfter = assessIrmaa({
    magiCents: row.agiCents,
    filingStatus: input.baseline.filingStatus,
    taxYear: input.baseline.taxYear,
    ...(input.bothSpousesOnMedicare !== undefined ? { bothSpousesOnMedicare: input.bothSpousesOnMedicare } : {}),
  });
  return {
    scenarioId: row.id,
    conversionAmountCents,
    incrementalTaxCents: row.deltaTaxVsBaselineCents,
    effectiveConversionRateBps: effBps,
    niitDeltaCents: clampMinZero(row.niitCents - params.baselineNiitCents),
    irmaaBaseline,
    irmaaAfter,
    irmaaAnnualSurchargeDeltaCents: clampMinZero(irmaaAfter.householdAnnualCents - irmaaBaseline.householdAnnualCents),
    breakevenYears: estimateBreakevenYears(effBps, params.futureTaxBps, params.growthBps),
  };
}

/**
 * Build Roth IRA Conversion scenarios with automatic bracket-fill headroom,
 * Medicare IRMAA cliff detection, NIIT ripple check, and multi-year breakeven estimate.
 */
export function buildRothConversionScenarios(input: RothConversionInput): RothConversionComparison {
  const candidates = buildCandidates(input);
  const scenarios: WhatIfScenarioInput[] = candidates.map((c) => ({
    id: c.id,
    name: c.name,
    description: 'Traditional-to-Roth IRA conversion of ' + formatUsd(c.amountCents),
    input: append1099R(input.baseline, c.amountCents),
  }));
  const matrix = compareTaxScenarios({
    baselineName: 'Baseline (No Conversion)',
    baseline: input.baseline,
    scenarios,
    ...(input.stateCode ? { stateCode: input.stateCode } : {}),
  });
  const irmaaBaseline = assessIrmaa({
    magiCents: matrix.baseline.agiCents,
    filingStatus: input.baseline.filingStatus,
    taxYear: input.baseline.taxYear,
    ...(input.bothSpousesOnMedicare !== undefined ? { bothSpousesOnMedicare: input.bothSpousesOnMedicare } : {}),
  });
  const growthBps = input.assumedGrowthRateBps ?? DEFAULT_GROWTH_BPS;
  const futureTaxBps = input.assumedFutureTaxRateBps ?? DEFAULT_FUTURE_TAX_BPS;
  const details = matrix.scenarios.map((row, idx) => buildRothDetail({
    input, row, conversionAmountCents: candidates[idx]?.amountCents ?? 0,
    baselineNiitCents: matrix.baseline.niitCents, irmaaBaseline, futureTaxBps, growthBps,
  }));
  return { matrix, details };
}
