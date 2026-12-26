/**
 * Multi-Scenario "What-If" Tax Projection Engine.
 * Runs a Baseline Form 1040 alongside up to 6 named What-If scenarios using the real
 * computeForm1040 + state tax plugin engines and produces a side-by-side comparison matrix.
 */
import { fail } from '../core/errors.ts';
import {
  applyRateBps, assertCents, clampMinZero, computeBracketTax, type Cents, type RateBracket,
} from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { getStatePlugin } from '../states/catalog.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import type { FederalTaxPack } from '../tax-packs/types.ts';
import type {
  CompareScenariosInput, ScenarioComparisonMatrix, ScenarioComparisonRow, WhatIfScenarioInput,
} from './types.ts';

const MAX_SCENARIOS = 6;
const BPS_SCALE = 10_000;
const QBI_FULL_RATE_BPS = 2_000;

function findMarginalBracketBps(ordinaryTaxableCents: Cents, brackets: readonly RateBracket[]): number {
  const base = clampMinZero(ordinaryTaxableCents);
  for (const b of brackets) {
    if (b.upToCents === null || base <= b.upToCents) return b.rateBps;
  }
  return brackets[brackets.length - 1]?.rateBps ?? 0;
}

function splitRegularAndLtcgTax(
  result: Form1040Result,
  pack: FederalTaxPack,
): { readonly regularCents: Cents; readonly ltcgCents: Cents; readonly marginalBps: number } {
  const netLtcg = clampMinZero(result.capitalGainOrLossCents);
  const prefIncome = Math.min(result.taxableIncomeCents, netLtcg + clampMinZero(result.qualifiedDividendsCents));
  const ordinaryIncome = clampMinZero(result.taxableIncomeCents - prefIncome);
  const brackets = pack.ordinaryBrackets[result.filingStatus];
  const marginalBps = findMarginalBracketBps(ordinaryIncome, brackets);
  if (prefIncome === 0) {
    return { regularCents: result.regularAndLtcgTaxCents, ltcgCents: 0, marginalBps };
  }
  const ordinaryTax = computeBracketTax(ordinaryIncome, brackets);
  const regularCents = Math.min(ordinaryTax, result.regularAndLtcgTaxCents);
  return { regularCents, ltcgCents: clampMinZero(result.regularAndLtcgTaxCents - regularCents), marginalBps };
}

function estimateQbiPhaseoutImpact(result: Form1040Result, input: Form1040Input): Cents {
  let rawQbi = clampMinZero(result.scheduleCNetProfitCents);
  for (const k1 of input.scheduleK1s ?? []) {
    rawQbi += clampMinZero(k1.qbiEligibleCents ?? k1.ordinaryBusinessIncomeCents);
  }
  if (rawQbi <= 0) return 0;
  const taxableBeforeQbi = clampMinZero(result.agiCents - result.deductionAmountCents - result.seniorDeductionCents);
  const netCapGain = clampMinZero(result.capitalGainOrLossCents) + clampMinZero(result.qualifiedDividendsCents);
  const incomeCap = applyRateBps(clampMinZero(taxableBeforeQbi - netCapGain), QBI_FULL_RATE_BPS);
  const unphasedQbi = Math.min(applyRateBps(rawQbi, QBI_FULL_RATE_BPS), incomeCap);
  return clampMinZero(unphasedQbi - result.qbiDeductionCents);
}

function computeStateTax(result: Form1040Result, stateCode: string | undefined): Cents {
  if (!stateCode) return 0;
  const plugin = getStatePlugin(stateCode);
  return plugin.computeIndividual({
    taxYear: result.taxYear,
    filingStatus: result.filingStatus,
    federal: result,
    stateLongTermCapGainsCents: clampMinZero(result.capitalGainOrLossCents),
  }).stateTaxCents;
}

function evaluateRow(params: {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isBaseline: boolean;
  readonly input: Form1040Input;
  readonly stateCode?: string;
  readonly baselineTaxCents: Cents | null;
  readonly grossCashProceedsCents?: Cents;
  readonly extraPayrollTaxCents: Cents;
  readonly advisories: readonly string[];
}): ScenarioComparisonRow {
  const federal = computeForm1040(params.input);
  const split = splitRegularAndLtcgTax(federal, getFederalTaxPack(federal.taxYear));
  const stateTaxCents = computeStateTax(federal, params.stateCode);
  const totalCombined = federal.totalTaxCents + stateTaxCents + params.extraPayrollTaxCents;
  const effectiveRateBps = federal.totalIncomeCents > 0 ? Math.round((totalCombined * BPS_SCALE) / federal.totalIncomeCents) : 0;
  const baseTax = params.baselineTaxCents ?? totalCombined;
  const deltaTax = params.isBaseline ? 0 : totalCombined - baseTax;
  const deltaBps = params.isBaseline ? 0 : baseTax === 0 ? null : Math.round((deltaTax * BPS_SCALE) / baseTax);
  const netIncome = federal.totalIncomeCents - totalCombined;
  const netCash = params.grossCashProceedsCents !== undefined
    ? assertCents(params.grossCashProceedsCents, 'grossCashProceedsCents') - deltaTax
    : netIncome;
  return {
    id: params.id, name: params.name, description: params.description, isBaseline: params.isBaseline,
    totalIncomeCents: federal.totalIncomeCents, agiCents: federal.agiCents,
    deductionAmountCents: federal.deductionAmountCents, qbiDeductionCents: federal.qbiDeductionCents,
    qbiPhaseoutImpactCents: estimateQbiPhaseoutImpact(federal, params.input),
    taxableIncomeCents: federal.taxableIncomeCents,
    regularFederalTaxCents: split.regularCents, preferentialLtcgTaxCents: split.ltcgCents,
    niitCents: federal.niitCents, additionalMedicareTaxCents: federal.additionalMedicareTaxCents,
    selfEmploymentTaxCents: federal.selfEmploymentTaxCents, extraPayrollTaxCents: params.extraPayrollTaxCents,
    federalTotalTaxCents: federal.totalTaxCents, stateTaxCents, totalCombinedTaxCents: totalCombined,
    effectiveRateBps, marginalBracketBps: split.marginalBps,
    deltaTaxVsBaselineCents: deltaTax, deltaTaxVsBaselineBps: deltaBps,
    netAfterTaxIncomeCents: netIncome, netAfterTaxCashInPocketCents: netCash,
    federalResult: federal, advisories: params.advisories,
  };
}

function validateScenarios(scenarios: readonly WhatIfScenarioInput[]): void {
  if (scenarios.length > MAX_SCENARIOS) {
    fail('INVALID_INPUT', 'At most ' + String(MAX_SCENARIOS) + ' What-If scenarios are supported; received ' + String(scenarios.length));
  }
  const seen = new Set<string>(['baseline']);
  for (const sc of scenarios) {
    if (!sc.id || sc.id.trim().length === 0) fail('INVALID_INPUT', 'Scenario id must be non-empty');
    if (seen.has(sc.id)) fail('INVALID_INPUT', 'Duplicate scenario id: ' + sc.id);
    seen.add(sc.id);
  }
}

/**
 * Evaluate a Baseline Form 1040 return alongside up to 6 named What-If scenarios
 * using the real federal and optional state tax calculation engines.
 */
function evaluateScenarioInput(
  sc: WhatIfScenarioInput,
  baselineTaxCents: Cents,
  stateCode: string | undefined,
): ScenarioComparisonRow {
  const extraPayroll = assertCents(
    (sc.extraEmployerPayrollTaxCents ?? 0) + (sc.extraEmployeePayrollTaxCents ?? 0),
    'extraPayrollTaxCents',
  );
  return evaluateRow({
    id: sc.id,
    name: sc.name,
    description: sc.description ?? '',
    isBaseline: false,
    input: sc.input,
    ...(stateCode ? { stateCode } : {}),
    baselineTaxCents,
    ...(sc.grossCashProceedsCents !== undefined ? { grossCashProceedsCents: sc.grossCashProceedsCents } : {}),
    extraPayrollTaxCents: extraPayroll,
    advisories: sc.advisories ?? [],
  });
}

/**
 * Evaluate a Baseline Form 1040 return alongside up to 6 named What-If scenarios
 * using the real federal and optional state tax calculation engines.
 */
export function compareTaxScenarios(input: CompareScenariosInput): ScenarioComparisonMatrix {
  validateScenarios(input.scenarios);
  const baseline = evaluateRow({
    id: 'baseline',
    name: input.baselineName ?? 'Baseline (Current Projection)',
    description: 'Baseline return without planning adjustments',
    isBaseline: true,
    input: input.baseline,
    ...(input.stateCode ? { stateCode: input.stateCode } : {}),
    baselineTaxCents: null,
    extraPayrollTaxCents: 0,
    advisories: [],
  });
  const scenarios = input.scenarios.map((sc) => evaluateScenarioInput(sc, baseline.totalCombinedTaxCents, input.stateCode));
  return {
    taxYear: input.baseline.taxYear,
    filingStatus: input.baseline.filingStatus,
    ...(input.stateCode ? { stateCode: input.stateCode } : {}),
    baseline,
    scenarios,
    allRows: [baseline, ...scenarios],
  };
}
