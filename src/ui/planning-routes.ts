/**
 * Local Web UI routes for Delivery Package, What-If planning, and Quarterly Estimates.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dollars } from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import {
  buildAccountantCopyPackage,
  buildClientDeliveryPackage,
  buildGovernmentCopyPackage,
  renderPackageHtml,
  type DeliveryPackageType,
} from '../packages/index.ts';
import {
  buildBusinessExitScenarios,
  buildEntityComparisonScenarios,
  buildRothConversionScenarios,
  computeQuarterlyEstimates,
  runEntityFlowThroughPlanning,
} from '../planning/index.ts';
import { computeOptionalStateReturn } from '../states/payments.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';
import type { CoreRouteDeps } from './compute-routes.ts';
import { buildUiWageReturn } from './sample-1040.ts';

const HTTP_OK = 200;
const DEFAULT_TAX_YEAR = 2025;
const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2026 = 2026;
const DEFAULT_WAGES_DOLLARS = 90_000;
const DEFAULT_FED_WITHHELD_DOLLARS = 13_000;
const DEFAULT_STATE_WITHHELD_DOLLARS = 2_500;
const DEFAULT_PLAN_WAGES_DOLLARS = 180_000;
const DEFAULT_PLAN_FED_WITHHELD_DOLLARS = 24_000;
const DEFAULT_SALE_PRICE_DOLLARS = 1_000_000;
const DEFAULT_BASIS_DOLLARS = 500_000;
const DEFAULT_IRA_DOLLARS = 250_000;
const DEFAULT_PROFIT_DOLLARS = 200_000;
const DEFAULT_SALARY_DOLLARS = 80_000;
const SALARY_STEP_DOLLARS = 20_000;
const FULL_OWNERSHIP_BPS = 10_000;
const DEFAULT_OWNER_PRIOR_TAX_DOLLARS = 28_000;
const DEFAULT_PRIOR_AGI_DOLLARS = 120_000;
const DEFAULT_PRIOR_TAX_DOLLARS = 18_000;
const DEFAULT_CURRENT_TAX_DOLLARS = 22_000;
const DEFAULT_WITHHOLDING_DOLLARS = 8_000;
const DEFAULT_STATE_PRIOR_TAX_DOLLARS = 3_200;
const DEFAULT_STATE_CURRENT_TAX_DOLLARS = 3_600;
const AI_Q2_MONTHS = 5;
const AI_Q3_MONTHS = 8;
const AI_Q1_MONTHS = 3;
const AI_YEAR_MONTHS = 4;
const CENTS_PER_DOLLAR = 100;
const BPS_100 = 10_000;
type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function readStr(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

function readNum(body: Record<string, unknown>, key: string, fallback = 0): number {
  const v = Number(body[key] ?? fallback);
  return Number.isFinite(v) ? v : fallback;
}

function readYear(body: Record<string, unknown>): TaxYear {
  const y = Math.round(readNum(body, 'taxYear', DEFAULT_TAX_YEAR));
  if (y === TAX_YEAR_2024 || y === TAX_YEAR_2026) return y;
  return DEFAULT_TAX_YEAR;
}

function readStatus(body: Record<string, unknown>, fallback: FilingStatus = 'single'): FilingStatus {
  const raw = readStr(body, 'filingStatus', fallback);
  if (raw === 'mfj' || raw === 'hoh' || raw === 'mfs' || raw === 'qss' || raw === 'single') return raw;
  return fallback;
}

function wageInputFromBody(body: Record<string, unknown>) {
  return {
    taxYear: readYear(body),
    filingStatus: readStatus(body),
    wagesDollars: readNum(body, 'wagesDollars', DEFAULT_WAGES_DOLLARS),
    fedWithheldDollars: readNum(body, 'fedWithheldDollars', DEFAULT_FED_WITHHELD_DOLLARS),
    stateWithheldDollars: readNum(body, 'stateWithheldDollars', DEFAULT_STATE_WITHHELD_DOLLARS),
    taxpayerName: readStr(body, 'taxpayerName', 'Jordan Mercer'),
  };
}

function packageTypeOf(raw: string): DeliveryPackageType {
  if (raw === 'accountant' || raw === 'government' || raw === 'client') return raw;
  return 'client';
}

async function handleDeliveryPackage(req: IncomingMessage, res: ServerResponse, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const input = buildUiWageReturn(wageInputFromBody(body));
  const federal = computeForm1040(input);
  const stateCode = readStr(body, 'stateCode', 'LA').toUpperCase();
  const state = computeOptionalStateReturn(input, federal, stateCode);
  const type = packageTypeOf(readStr(body, 'packageType', 'client'));
  const pkgInput = {
    federal,
    state,
    taxpayerName: `${input.taxpayer.firstName} ${input.taxpayer.lastName}`,
    taxpayerTin: input.taxpayer.ssn,
    maskTin: true,
  };
  const pkg = type === 'accountant'
    ? buildAccountantCopyPackage(pkgInput)
    : type === 'government'
      ? buildGovernmentCopyPackage(pkgInput)
      : buildClientDeliveryPackage(pkgInput);
  deps.sendJson(res, HTTP_OK, {
    packageType: type,
    sectionOrder: pkg.sectionOrder,
    html: renderPackageHtml(pkg),
  });
}

function baselineFromBody(body: Record<string, unknown>) {
  return buildUiWageReturn({
    ...wageInputFromBody(body),
    filingStatus: readStatus(body, 'mfj'),
    wagesDollars: readNum(body, 'wagesDollars', DEFAULT_PLAN_WAGES_DOLLARS),
    fedWithheldDollars: readNum(body, 'fedWithheldDollars', DEFAULT_PLAN_FED_WITHHELD_DOLLARS),
  });
}

function runExitPlan(body: Record<string, unknown>) {
  const sale = dollars(Math.max(1, Math.round(readNum(body, 'salePriceDollars', DEFAULT_SALE_PRICE_DOLLARS))));
  const basis = dollars(Math.max(0, Math.round(readNum(body, 'basisDollars', DEFAULT_BASIS_DOLLARS))));
  return buildBusinessExitScenarios({
    baseline: baselineFromBody(body),
    stateCode: readStr(body, 'stateCode', 'LA').toUpperCase(),
    businessName: 'Operating Business',
    salePricesCents: [sale],
    stockBasisCents: basis,
    assetBasisCents: basis,
    includeAssetSale: true,
    includeInstallmentSale: true,
  });
}

function runRothPlan(body: Record<string, unknown>) {
  return buildRothConversionScenarios({
    baseline: baselineFromBody(body),
    stateCode: readStr(body, 'stateCode', 'LA').toUpperCase(),
    traditionalIraBalanceCents: dollars(Math.max(1, Math.round(readNum(body, 'iraBalanceDollars', DEFAULT_IRA_DOLLARS)))),
  });
}

function runEntityPlan(body: Record<string, unknown>) {
  const salary = dollars(Math.max(1, Math.round(readNum(body, 'officerSalaryDollars', DEFAULT_SALARY_DOLLARS))));
  return buildEntityComparisonScenarios({
    baseline: baselineFromBody(body),
    stateCode: readStr(body, 'stateCode', 'LA').toUpperCase(),
    businessName: 'Operating Business',
    netBusinessProfitCents: dollars(Math.max(1, Math.round(readNum(body, 'profitDollars', DEFAULT_PROFIT_DOLLARS)))),
    candidateSalariesCents: [salary, dollars(Math.round(salary / CENTS_PER_DOLLAR) + SALARY_STEP_DOLLARS)],
  });
}

function runFlowThroughPlan(body: Record<string, unknown>) {
  const baseline = baselineFromBody(body);
  const profit = dollars(Math.max(1, Math.round(readNum(body, 'profitDollars', DEFAULT_PROFIT_DOLLARS))));
  const salary = dollars(Math.max(0, Math.round(readNum(body, 'officerSalaryDollars', DEFAULT_SALARY_DOLLARS))));
  return runEntityFlowThroughPlanning({
    entity: {
      entityId: 'ui-scorp',
      entityName: 'UI Sample S-Corp',
      entityType: '1120-S',
      taxYear: baseline.taxYear,
      stateCode: readStr(body, 'stateCode', 'LA').toUpperCase(),
      baseline: { ordinaryBusinessIncomeCents: profit },
    },
    owners: [{
      ownerId: 'o1',
      ownerName: `${baseline.taxpayer.firstName} ${baseline.taxpayer.lastName}`,
      ownershipBps: FULL_OWNERSHIP_BPS,
      isActiveMaterialParticipant: true,
      officerSalaryCents: salary,
      individualBaseline: baseline,
      estimateProfile: {
        priorYearAgiCents: dollars(DEFAULT_PLAN_WAGES_DOLLARS),
        priorYearTaxCents: dollars(DEFAULT_OWNER_PRIOR_TAX_DOLLARS),
        projectedWithholdingCents: dollars(DEFAULT_PLAN_FED_WITHHELD_DOLLARS),
      },
    }],
    scenarios: [{
      id: 'raise-salary',
      name: 'Increase officer salary',
      ownerCompensationOverrides: { o1: dollars(Math.round(salary / CENTS_PER_DOLLAR) + SALARY_STEP_DOLLARS) },
    }],
  });
}

function deltaTaxBps(deltaCents: number, baselineCents: number): number | null {
  if (baselineCents === 0) return null;
  return Math.round((deltaCents * BPS_100) / baselineCents);
}

function flowThroughCards(result: unknown): unknown {
  const ft = result as ReturnType<typeof runFlowThroughPlan>;
  const baseline = ft.allScenarios.find((sc) => sc.isBaseline)?.groupTotals.totalCombinedTaxCents ?? 0;
  return {
    kind: 'flow-through',
    title: ft.entityName,
    cards: ft.allScenarios.map((sc) => ({
      id: sc.id,
      name: sc.name,
      isBaseline: sc.isBaseline,
      totalTaxCents: sc.groupTotals.totalCombinedTaxCents,
      deltaTaxCents: sc.groupTotals.deltaCombinedTaxVsBaselineCents,
      deltaTaxBps: deltaTaxBps(sc.groupTotals.deltaCombinedTaxVsBaselineCents, baseline),
    })),
  };
}

function matrixCards(kind: string, result: unknown): unknown {
  if (kind === 'flow-through') return flowThroughCards(result);
  const matrix = (result as { matrix?: { allRows: readonly { id: string; name: string; isBaseline: boolean; totalCombinedTaxCents: number; deltaTaxVsBaselineCents: number; deltaTaxVsBaselineBps: number | null }[] } }).matrix
    ?? (result as { allRows: readonly { id: string; name: string; isBaseline: boolean; totalCombinedTaxCents: number; deltaTaxVsBaselineCents: number; deltaTaxVsBaselineBps: number | null }[] });
  const rows = 'allRows' in matrix ? matrix.allRows : [];
  return {
    kind,
    title: kind,
    cards: rows.map((row) => ({
      id: row.id,
      name: row.name,
      isBaseline: row.isBaseline,
      totalTaxCents: row.totalCombinedTaxCents,
      deltaTaxCents: row.deltaTaxVsBaselineCents,
      deltaTaxBps: row.deltaTaxVsBaselineBps,
    })),
    detail: result,
  };
}

function runWhatIfKind(kind: string, body: Record<string, unknown>): unknown {
  if (kind === 'roth') return runRothPlan(body);
  if (kind === 'entity') return runEntityPlan(body);
  if (kind === 'flow-through') return runFlowThroughPlan(body);
  return runExitPlan(body);
}

async function handleWhatIf(req: IncomingMessage, res: ServerResponse, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const kind = readStr(body, 'kind', 'exit');
  deps.sendJson(res, HTTP_OK, matrixCards(kind, runWhatIfKind(kind, body)));
}

function optionalPaid(body: Record<string, unknown>, key: string): number | undefined {
  const n = readNum(body, key, 0);
  return n > 0 ? dollars(Math.round(n)) : undefined;
}

function dollarsField(body: Record<string, unknown>, key: string, fallback: number): number {
  return dollars(Math.max(0, Math.round(readNum(body, key, fallback))));
}

function annualizedFromQ1(q1Cents: number) {
  const scale = (num: number, den: number): number => Math.round((q1Cents * num) / den);
  return [
    { quarter: 1 as const, cumulativeIncomeCents: q1Cents },
    { quarter: 2 as const, cumulativeIncomeCents: scale(AI_Q2_MONTHS, AI_Q1_MONTHS) },
    { quarter: 3 as const, cumulativeIncomeCents: scale(AI_Q3_MONTHS, AI_Q1_MONTHS) },
    { quarter: 4 as const, cumulativeIncomeCents: q1Cents * AI_YEAR_MONTHS },
  ];
}

function estimatesInputFromBody(body: Record<string, unknown>) {
  const q1Paid = optionalPaid(body, 'q1PaidDollars');
  const q2Paid = optionalPaid(body, 'q2PaidDollars');
  const aiIncome = readNum(body, 'annualizedQ1IncomeDollars', 0);
  return {
    taxYear: readYear(body),
    filingStatus: readStatus(body),
    priorYearAgiCents: dollarsField(body, 'priorYearAgiDollars', DEFAULT_PRIOR_AGI_DOLLARS),
    priorYearTaxCents: dollarsField(body, 'priorYearTaxDollars', DEFAULT_PRIOR_TAX_DOLLARS),
    currentYearProjectedTaxCents: dollarsField(body, 'currentYearProjectedTaxDollars', DEFAULT_CURRENT_TAX_DOLLARS),
    projectedWithholdingCents: dollarsField(body, 'projectedWithholdingDollars', DEFAULT_WITHHOLDING_DOLLARS),
    stateCode: readStr(body, 'stateCode', 'LA').toUpperCase(),
    statePriorYearTaxCents: dollarsField(body, 'statePriorYearTaxDollars', DEFAULT_STATE_PRIOR_TAX_DOLLARS),
    stateCurrentYearProjectedTaxCents: dollarsField(body, 'stateCurrentYearTaxDollars', DEFAULT_STATE_CURRENT_TAX_DOLLARS),
    ...(q1Paid !== undefined || q2Paid !== undefined
      ? { actualPaymentsMade: { ...(q1Paid !== undefined ? { q1Cents: q1Paid } : {}), ...(q2Paid !== undefined ? { q2Cents: q2Paid } : {}) } }
      : {}),
    ...(aiIncome > 0 ? { annualizedPeriods: annualizedFromQ1(dollars(Math.round(aiIncome))) } : {}),
  };
}

async function handleEstimates(req: IncomingMessage, res: ServerResponse, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  deps.sendJson(res, HTTP_OK, computeQuarterlyEstimates(estimatesInputFromBody(body)));
}

/** Delivery package, what-if planning, and quarterly estimates API routes. */
export function planningRoutes(deps: CoreRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['POST /api/delivery-package', (req, res) => handleDeliveryPackage(req, res, deps)],
    ['POST /api/plan/what-if', (req, res) => handleWhatIf(req, res, deps)],
    ['POST /api/estimates', (req, res) => handleEstimates(req, res, deps)],
  ];
}
