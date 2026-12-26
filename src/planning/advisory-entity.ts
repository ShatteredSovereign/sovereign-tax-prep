/**
 * Entity Choice & S-Corp Reasonable Compensation Optimizer:
 * Compares Sole Proprietorship / Single-Member LLC (Schedule C + SE tax + QBI)
 * against S-Corporation election at candidate W-2 reasonable salary levels
 * (employer + employee FICA vs. SE tax + § 199A QBI deduction impact).
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, formatUsd, type Cents } from '../core/money.ts';
import type { Form1040Input, ScheduleCInput, ScheduleK1Input, W2Input } from '../federal/types.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import { compareTaxScenarios } from './scenarios.ts';
import type {
  EntityCandidateDetail, EntityComparisonInput, EntityComparisonResult,
  ScenarioComparisonMatrix, WhatIfScenarioInput,
} from './types.ts';

const SS_FICA_ONE_SIDE_BPS = 620;
const MEDICARE_ONE_SIDE_BPS = 145;
const REASONABLE_COMP_MIN_BPS = 3_000;
const BPS_SCALE = 10_000;

interface SCorpMeta {
  readonly salary: Cents;
  readonly k1: Cents;
  readonly empFica: Cents;
  readonly warn: string | null;
}

function computeFicaOneSide(salaryCents: Cents, existingSsWagesCents: Cents, ssCapCents: Cents): Cents {
  const remainingSs = clampMinZero(ssCapCents - existingSsWagesCents);
  const ssTaxable = Math.min(salaryCents, remainingSs);
  return applyRateBps(ssTaxable, SS_FICA_ONE_SIDE_BPS) + applyRateBps(salaryCents, MEDICARE_ONE_SIDE_BPS);
}

function buildSolePropBaseline(base: Form1040Input, businessName: string, profitCents: Cents): Form1040Input {
  const schedC: ScheduleCInput = {
    businessName,
    principalBusinessCode: '541990',
    grossReceiptsCents: profitCents,
    operatingExpensesCents: 0,
  };
  return { ...base, scheduleC: [...(base.scheduleC ?? []), schedC] };
}

function buildSCorpInput(params: {
  readonly base: Form1040Input;
  readonly businessName: string;
  readonly salaryCents: Cents;
  readonly k1ProfitCents: Cents;
  readonly ssWageCapCents: Cents;
  readonly existingSsWagesCents: Cents;
}): Form1040Input {
  const remainingSs = clampMinZero(params.ssWageCapCents - params.existingSsWagesCents);
  const w2: W2Input = {
    employerName: params.businessName + ' (S-Corp)',
    employerEin: '00-0000001',
    wagesCents: params.salaryCents,
    federalWithheldCents: 0,
    socialSecurityWagesCents: Math.min(params.salaryCents, remainingSs),
    medicareWagesCents: params.salaryCents,
  };
  const k1: ScheduleK1Input = {
    entityName: params.businessName + ' (S-Corp)',
    entityEin: '00-0000001',
    entityType: '1120-S',
    ordinaryBusinessIncomeCents: params.k1ProfitCents,
    qbiEligibleCents: params.k1ProfitCents,
    selfEmploymentEarningsCents: 0,
  };
  return {
    ...params.base,
    w2s: [...(params.base.w2s ?? []), w2],
    scheduleK1s: [...(params.base.scheduleK1s ?? []), k1],
  };
}

function buildOneSCorpScenario(params: {
  readonly input: EntityComparisonInput;
  readonly businessName: string;
  readonly salary: Cents;
  readonly profit: Cents;
  readonly index: number;
  readonly existingSs: Cents;
  readonly ssCap: Cents;
}): { readonly scenario: WhatIfScenarioInput; readonly meta: SCorpMeta } {
  const { salary, profit, index, existingSs, ssCap } = params;
  assertCents(salary, 'candidateSalariesCents[' + String(index) + ']');
  if (salary <= 0 || salary > profit) {
    fail('INVALID_INPUT', 'Candidate salary must be > 0 and <= netBusinessProfitCents; received ' + String(salary));
  }
  const fica = computeFicaOneSide(salary, existingSs, ssCap);
  const k1 = clampMinZero(profit - salary - fica);
  const isLowComp = salary * BPS_SCALE < profit * REASONABLE_COMP_MIN_BPS;
  const warn = isLowComp
    ? 'IRS reasonable compensation risk: W-2 salary (' + formatUsd(salary) + ') is below 30% of net business profit.'
    : null;
  const scenario: WhatIfScenarioInput = {
    id: 'scorp-' + String(index + 1),
    name: 'S-Corp (' + formatUsd(salary) + ' W-2)',
    description: 'S-Corp with ' + formatUsd(salary) + ' W-2 salary and ' + formatUsd(k1) + ' K-1 pass-through',
    input: buildSCorpInput({
      base: params.input.baseline,
      businessName: params.businessName,
      salaryCents: salary,
      k1ProfitCents: k1,
      ssWageCapCents: ssCap,
      existingSsWagesCents: existingSs,
    }),
    extraEmployerPayrollTaxCents: fica,
    extraEmployeePayrollTaxCents: fica,
    advisories: warn ? [warn] : [],
  };
  return { scenario, meta: { salary, k1, empFica: fica, warn } };
}

function buildEntityDetails(
  matrix: ScenarioComparisonMatrix,
  metaById: ReadonlyMap<string, SCorpMeta>,
): { readonly details: readonly EntityCandidateDetail[]; readonly optimalScenarioId: string } {
  const soleProp: EntityCandidateDetail = {
    scenarioId: 'baseline', entityType: 'sole-prop',
    w2SalaryCents: 0, k1PassThroughCents: 0, employerFicaCents: 0, employeeFicaCents: 0,
    qbiDeductionCents: matrix.baseline.qbiDeductionCents,
    totalTaxBurdenCents: matrix.baseline.totalCombinedTaxCents,
    netSavingsVsSolePropCents: 0, reasonableCompWarning: null,
  };
  const sCorps = matrix.scenarios.map((row): EntityCandidateDetail => {
    const m = metaById.get(row.id) ?? { salary: 0, k1: 0, empFica: 0, warn: null };
    return {
      scenarioId: row.id, entityType: 's-corp',
      w2SalaryCents: m.salary, k1PassThroughCents: m.k1,
      employerFicaCents: m.empFica, employeeFicaCents: m.empFica,
      qbiDeductionCents: row.qbiDeductionCents,
      totalTaxBurdenCents: row.totalCombinedTaxCents,
      netSavingsVsSolePropCents: matrix.baseline.totalCombinedTaxCents - row.totalCombinedTaxCents,
      reasonableCompWarning: m.warn,
    };
  });
  const details = [soleProp, ...sCorps];
  const optimal = details.reduce((best, cur) => (cur.totalTaxBurdenCents < best.totalTaxBurdenCents ? cur : best), soleProp);
  return { details, optimalScenarioId: optimal.scenarioId };
}

/**
 * Compare Sole Prop / Single-Member LLC against S-Corp at candidate W-2 salary levels,
 * accounting for SE tax, employer/employee FICA, QBI (§ 199A), and state tax.
 */
export function buildEntityComparisonScenarios(input: EntityComparisonInput): EntityComparisonResult {
  const profit = assertCents(input.netBusinessProfitCents, 'netBusinessProfitCents');
  if (profit <= 0) fail('INVALID_INPUT', 'netBusinessProfitCents must be positive cents; received ' + String(profit));
  if (input.candidateSalariesCents.length === 0) fail('INVALID_INPUT', 'candidateSalariesCents must not be empty');
  const businessName = input.businessName ?? 'Operating Business';
  const ssCap = getFederalTaxPack(input.baseline.taxYear).socialSecurityWageBaseCents;
  const existingSs = (input.baseline.w2s ?? []).reduce((acc, w) => acc + w.socialSecurityWagesCents, 0);
  const metaById = new Map<string, SCorpMeta>();
  const scenarios = input.candidateSalariesCents.map((salary, index) => {
    const built = buildOneSCorpScenario({ input, businessName, salary, profit, index, existingSs, ssCap });
    metaById.set(built.scenario.id, built.meta);
    return built.scenario;
  });
  const matrix = compareTaxScenarios({
    baselineName: 'Sole Prop / SMLLC (' + formatUsd(profit) + ')',
    baseline: buildSolePropBaseline(input.baseline, businessName, profit),
    scenarios,
    ...(input.stateCode ? { stateCode: input.stateCode } : {}),
  });
  const { details, optimalScenarioId } = buildEntityDetails(matrix, metaById);
  return { matrix, details, optimalScenarioId };
}
