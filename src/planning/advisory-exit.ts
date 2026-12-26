/**
 * High-Net-Worth Business Exit / Sale Modeler:
 * - Multi-price comparison ($1M / $5M / $10M etc.)
 * - Stock Sale (LTCG over stock basis) vs. Asset Sale (IRC § 1245 ordinary recapture + goodwill LTCG)
 * - IRC § 453 Installment Sale (multi-year gain spread showing bracket & NIIT savings)
 * - IRC § 1202 QSBS Exclusion check (up to max($10M, 10x basis); $5M MFS)
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, dollars, formatUsd, type Cents } from '../core/money.ts';
import type { Form1040Input, Form1099B } from '../federal/types.ts';
import { assessIrmaa } from './irmaa.ts';
import { compareTaxScenarios } from './scenarios.ts';
import type {
  BusinessExitComparison, BusinessExitInput, InstallmentMultiYearSummary, WhatIfScenarioInput,
} from './types.ts';

const QSBS_DEFAULT_CAP = dollars(10_000_000);
const QSBS_MFS_CAP = dollars(5_000_000);
const QSBS_BASIS_MULT = 10;
const DEFAULT_INSTALLMENT_YEARS = 5;
const DEFAULT_DOWN_PAYMENT_BPS = 2_000;
const MAX_INSTALLMENT_YEARS = 30;
const BPS_100 = 10_000;

const QSBS_CHECKLIST: readonly string[] = [
  'Issuer must be a domestic C-corporation (not S-corp, LLC, or partnership).',
  'Stock must be acquired at original issuance after August 10, 1993.',
  'Holding period must exceed 5 years prior to sale date.',
  'Aggregate gross assets must not have exceeded $50,000,000 at or before issuance.',
  'At least 80% of corporate assets must be used in a qualified active trade or business (excludes professional services, finance, hospitality, farming, mining).',
];

function assertPositiveCents(value: Cents, label: string): Cents {
  assertCents(value, label);
  if (value <= 0) fail('INVALID_INPUT', label + ' must be positive cents; received ' + String(value));
  return value;
}

function assertNonNeg(value: Cents | undefined, label: string): Cents {
  const v = value ?? 0;
  assertCents(v, label);
  if (v < 0) fail('INVALID_INPUT', label + ' must be non-negative cents; received ' + String(v));
  return v;
}

function append1099B(base: Form1040Input, item: Form1099B): Form1040Input {
  return { ...base, forms1099B: [...(base.forms1099B ?? []), item] };
}

function makeSale1099B(desc: string, proceedsCents: Cents, costBasisCents: Cents, taxYear: number): Form1099B {
  return {
    description: desc,
    dateAcquired: String(taxYear - 6) + '-01-15',
    dateSold: String(taxYear) + '-09-15',
    proceedsCents,
    costBasisCents,
    term: 'long',
    basisReportedToIrs: true,
  };
}

function buildStockScenario(
  input: BusinessExitInput,
  salePrice: Cents,
  labelPrefix: string,
  index: number,
): WhatIfScenarioInput {
  const stockBasis = assertNonNeg(input.stockBasisCents, 'stockBasisCents');
  const desc = labelPrefix + ' Stock Sale (' + formatUsd(salePrice) + ')';
  const advisories = salePrice < stockBasis
    ? ['Capital loss realized (basis exceeds sale price); Schedule D limits annual net loss deduction to $3,000 ($1,500 MFS) with carryforward.']
    : [];
  return {
    id: 'stock-' + String(index + 1),
    name: 'Stock Sale ' + formatUsd(salePrice),
    description: desc,
    input: append1099B(input.baseline, makeSale1099B(desc, salePrice, stockBasis, input.baseline.taxYear)),
    grossCashProceedsCents: salePrice,
    advisories,
  };
}

function buildAssetScenario(input: BusinessExitInput, salePrice: Cents, labelPrefix: string): WhatIfScenarioInput {
  const assetBasis = assertNonNeg(input.assetBasisCents ?? input.stockBasisCents, 'assetBasisCents');
  const recaptureCap = assertNonNeg(input.depreciationRecaptureCents, 'depreciationRecaptureCents');
  const totalGain = salePrice - assetBasis;
  const recapture = totalGain > 0 ? Math.min(totalGain, recaptureCap) : 0;
  const withGoodwill = append1099B(
    input.baseline,
    makeSale1099B(labelPrefix + ' Asset Sale Goodwill', salePrice - recapture, assetBasis, input.baseline.taxYear),
  );
  const scenarioInput: Form1040Input = {
    ...withGoodwill,
    form4797OrdinaryGainLossCents: (input.baseline.form4797OrdinaryGainLossCents ?? 0) + recapture,
  };
  const advisories = recapture > 0
    ? ['IRC § 1245 depreciation recapture of ' + formatUsd(recapture) + ' is taxed as ordinary income (Form 4797).']
    : ['No § 1245 ordinary recapture triggered.'];
  return {
    id: 'asset-sale',
    name: 'Asset Sale ' + formatUsd(salePrice),
    description: 'Asset sale with § 1245 depreciation recapture + goodwill LTCG',
    input: scenarioInput,
    grossCashProceedsCents: salePrice,
    advisories,
  };
}

function assertIntRange(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail('INVALID_INPUT', label + ' must be an integer between ' + String(min) + ' and ' + String(max) + '; received ' + String(value));
  }
  return value;
}

function validateInstallmentParams(input: BusinessExitInput): { readonly years: number; readonly downBps: number } {
  return {
    years: assertIntRange(input.installmentYears ?? DEFAULT_INSTALLMENT_YEARS, 2, MAX_INSTALLMENT_YEARS, 'installmentYears'),
    downBps: assertIntRange(input.installmentDownPaymentBps ?? DEFAULT_DOWN_PAYMENT_BPS, 0, BPS_100, 'installmentDownPaymentBps'),
  };
}

function buildInstallmentProceedsSchedule(salePrice: Cents, years: number, downBps: number): readonly Cents[] {
  const downProceeds = applyRateBps(salePrice, downBps);
  const remaining = salePrice - downProceeds;
  const perYear = Math.floor(remaining / (years - 1));
  const extra = remaining - perYear * (years - 1);
  const out: Cents[] = [downProceeds];
  for (let y = 1; y < years; y++) out.push(perYear + (y === years - 1 ? extra : 0));
  return out;
}

function evaluateInstallmentYears(params: {
  readonly input: BusinessExitInput;
  readonly salePrice: Cents;
  readonly stockBasis: Cents;
  readonly schedule: readonly Cents[];
  readonly labelPrefix: string;
}): { readonly year1Input: Form1040Input; readonly cumulativeTax: Cents; readonly cumulativeNiit: Cents } {
  const totalGain = params.salePrice - params.stockBasis;
  let cumulativeTax = 0;
  let cumulativeNiit = 0;
  let year1Input = params.input.baseline;
  for (let y = 0; y < params.schedule.length; y++) {
    const p = params.schedule[y] ?? 0;
    const basisAlloc = Math.round((params.stockBasis * p) / params.salePrice);
    const yrInput = p > 0 && totalGain > 0
      ? append1099B(params.input.baseline, makeSale1099B(params.labelPrefix + ' §453 Yr ' + String(y + 1), p, basisAlloc, params.input.baseline.taxYear))
      : params.input.baseline;
    if (y === 0) year1Input = yrInput;
    const res = compareTaxScenarios({
      baseline: params.input.baseline,
      scenarios: [{ id: 'yr', name: 'Yr', input: yrInput }],
      ...(params.input.stateCode ? { stateCode: params.input.stateCode } : {}),
    });
    const row = res.scenarios[0];
    if (row) {
      cumulativeTax += row.deltaTaxVsBaselineCents;
      cumulativeNiit += clampMinZero(row.niitCents - res.baseline.niitCents);
    }
  }
  return { year1Input, cumulativeTax, cumulativeNiit };
}

function measureLumpSumTax(
  input: BusinessExitInput,
  salePrice: Cents,
  labelPrefix: string,
): { readonly lumpTax: Cents; readonly lumpNiit: Cents } {
  const m = compareTaxScenarios({
    baseline: input.baseline,
    scenarios: [buildStockScenario(input, salePrice, labelPrefix, 0)],
    ...(input.stateCode ? { stateCode: input.stateCode } : {}),
  });
  const row = m.scenarios[0];
  return {
    lumpTax: row ? row.deltaTaxVsBaselineCents : 0,
    lumpNiit: row ? clampMinZero(row.niitCents - m.baseline.niitCents) : 0,
  };
}

function buildInstallmentAndSummary(
  input: BusinessExitInput,
  salePrice: Cents,
  labelPrefix: string,
): { readonly scenario: WhatIfScenarioInput; readonly summary: InstallmentMultiYearSummary } {
  const { years, downBps } = validateInstallmentParams(input);
  const stockBasis = assertNonNeg(input.stockBasisCents, 'stockBasisCents');
  const totalGain = salePrice - stockBasis;
  const { lumpTax, lumpNiit } = measureLumpSumTax(input, salePrice, labelPrefix);
  const schedule = buildInstallmentProceedsSchedule(salePrice, years, downBps);
  const evalRes = evaluateInstallmentYears({ input, salePrice, stockBasis, schedule, labelPrefix });
  const isLoss = totalGain <= 0;
  const scenInput = isLoss
    ? append1099B(input.baseline, makeSale1099B(labelPrefix + ' Loss', salePrice, stockBasis, input.baseline.taxYear))
    : evalRes.year1Input;
  const advisories = isLoss
    ? ['IRC § 453 installment reporting does not apply to losses; loss is recognized in Year 1.']
    : ['IRC § 453 spreads ' + formatUsd(totalGain) + ' gain over ' + String(years) + ' years (' + String(downBps / 100) + '% down).'];
  return {
    scenario: {
      id: 'installment-453',
      name: '§453 Installment (' + String(years) + 'yr) ' + formatUsd(salePrice),
      description: 'Year 1 of ' + String(years) + '-year IRC § 453 installment sale',
      input: scenInput,
      grossCashProceedsCents: schedule[0] ?? 0,
      advisories,
    },
    summary: {
      salePriceCents: salePrice,
      totalGainCents: totalGain,
      years,
      downPaymentBps: downBps,
      cumulativeTaxCents: isLoss ? lumpTax : evalRes.cumulativeTax,
      lumpSumTaxCents: lumpTax,
      cumulativeTaxSavingsCents: isLoss ? 0 : lumpTax - evalRes.cumulativeTax,
      cumulativeNiitSavingsCents: isLoss ? 0 : lumpNiit - evalRes.cumulativeNiit,
    },
  };
}

function buildQsbsScenario(input: BusinessExitInput, salePrice: Cents, capCents: Cents, labelPrefix: string): WhatIfScenarioInput {
  const stockBasis = assertNonNeg(input.stockBasisCents, 'stockBasisCents');
  const excluded = input.qsbsEligible ? Math.min(clampMinZero(salePrice - stockBasis), capCents) : 0;
  const advisories = input.qsbsEligible
    ? ['IRC § 1202 QSBS excludes ' + formatUsd(excluded) + ' of federal gain (verify state conformity & 5-year holding rule).']
    : ['QSBS eligibility not confirmed; modeled without exclusion. Verify C-corp, 5-year hold, and $50M gross-asset test.'];
  return {
    id: 'qsbs-1202',
    name: '§1202 QSBS ' + formatUsd(salePrice),
    description: 'Stock sale with IRC § 1202 QSBS exclusion check',
    input: append1099B(input.baseline, makeSale1099B(labelPrefix + ' §1202 QSBS', salePrice - excluded, stockBasis, input.baseline.taxYear)),
    grossCashProceedsCents: salePrice,
    advisories,
  };
}

function buildQsbsNotes(input: BusinessExitInput, firstScenarioAgiCents: Cents): readonly string[] {
  const irmaaCheck = assessIrmaa({
    magiCents: firstScenarioAgiCents,
    filingStatus: input.baseline.filingStatus,
    taxYear: input.baseline.taxYear,
  });
  return irmaaCheck.cliffTriggered
    ? [...QSBS_CHECKLIST, 'Exit MAGI triggers Medicare ' + irmaaCheck.tierLabel + ' (' + formatUsd(irmaaCheck.householdAnnualCents) + '/yr lookback surcharge).']
    : QSBS_CHECKLIST;
}

/**
 * Build side-by-side Business Exit scenarios across multiple sale prices ($1M/$5M/$10M)
 * and deal structures (Stock Sale, Asset Sale w/ §1245 recapture, §453 Installment, §1202 QSBS).
 */
function assembleExitScenarios(params: {
  readonly input: BusinessExitInput;
  readonly prices: readonly Cents[];
  readonly anchorPrice: Cents;
  readonly qsbsCap: Cents;
  readonly labelPrefix: string;
}): { readonly scenarios: WhatIfScenarioInput[]; readonly installmentSummary?: InstallmentMultiYearSummary } {
  const { input, prices, anchorPrice, qsbsCap, labelPrefix } = params;
  const scenarios: WhatIfScenarioInput[] = prices.map((p, i) => buildStockScenario(input, p, labelPrefix, i));
  if (input.includeAssetSale) scenarios.push(buildAssetScenario(input, anchorPrice, labelPrefix));
  let installmentSummary: InstallmentMultiYearSummary | undefined;
  if (input.includeInstallmentSale) {
    const built = buildInstallmentAndSummary(input, anchorPrice, labelPrefix);
    scenarios.push(built.scenario);
    installmentSummary = built.summary;
  }
  if (input.includeQsbsCheck) scenarios.push(buildQsbsScenario(input, anchorPrice, qsbsCap, labelPrefix));
  return installmentSummary ? { scenarios, installmentSummary } : { scenarios };
}

/**
 * Build side-by-side Business Exit scenarios across multiple sale prices ($1M/$5M/$10M)
 * and deal structures (Stock Sale, Asset Sale w/ §1245 recapture, §453 Installment, §1202 QSBS).
 */
export function buildBusinessExitScenarios(input: BusinessExitInput): BusinessExitComparison {
  if (input.salePricesCents.length === 0) fail('INVALID_INPUT', 'salePricesCents must contain at least one sale price');
  const prices = input.salePricesCents.map((p, idx) => assertPositiveCents(p, 'salePricesCents[' + String(idx) + ']'));
  const stockBasis = assertNonNeg(input.stockBasisCents, 'stockBasisCents');
  const labelPrefix = input.businessName ?? 'Business';
  const qsbsCap = Math.max(input.baseline.filingStatus === 'mfs' ? QSBS_MFS_CAP : QSBS_DEFAULT_CAP, stockBasis * QSBS_BASIS_MULT);
  const anchorPrice = prices[prices.length - 1] as Cents;
  const { scenarios, installmentSummary } = assembleExitScenarios({ input, prices, anchorPrice, qsbsCap, labelPrefix });
  const matrix = compareTaxScenarios({
    baselineName: 'Baseline (No Sale)',
    baseline: input.baseline,
    scenarios,
    ...(input.stateCode ? { stateCode: input.stateCode } : {}),
  });
  const firstAgi = matrix.scenarios[0]?.agiCents ?? matrix.baseline.agiCents;
  return {
    matrix,
    ...(installmentSummary ? { installmentSummary } : {}),
    qsbsExclusionCapCents: qsbsCap,
    qsbsEligibilityNotes: buildQsbsNotes(input, firstAgi),
  };
}
