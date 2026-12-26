/**
 * Two-Year Tax Comparison & Exact Integer-Cent / Basis-Point Rate Calculations.
 */
import { assertCents, type Cents } from '../core/money.ts';
import type { Form1040Result } from '../federal/types.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import type { PriorYearTaxSummary, TwoYearComparison, TwoYearComparisonRow } from './types.ts';

const BPS_SCALE = 10_000;

/** Compute effective tax rate in integer basis points (totalTax / AGI * 10000). */
export function computeEffectiveRateBps(totalTaxCents: Cents, agiCents: Cents): number {
  assertCents(totalTaxCents, 'totalTaxCents');
  assertCents(agiCents, 'agiCents');
  if (agiCents <= 0 || totalTaxCents <= 0) return 0;
  return Math.round((totalTaxCents * BPS_SCALE) / agiCents);
}

/** Determine federal marginal tax bracket in basis points from the active tax pack. */
export function computeMarginalRateBps(federal: Form1040Result): number {
  if (federal.taxableIncomeCents <= 0) return 0;
  const pack = getFederalTaxPack(federal.taxYear);
  const brackets = pack.ordinaryBrackets[federal.filingStatus];
  let rateBps = brackets[0]?.rateBps ?? 1000;
  for (const b of brackets) {
    rateBps = b.rateBps;
    if (b.upToCents === null || federal.taxableIncomeCents <= b.upToCents) break;
  }
  return rateBps;
}

/** Compute percentage variance in integer basis points, or null when prior is 0. */
export function computeVarianceBps(priorCents: Cents, currentCents: Cents): number | null {
  assertCents(priorCents, 'priorCents');
  assertCents(currentCents, 'currentCents');
  if (priorCents === 0) return null;
  const delta = currentCents - priorCents;
  return Math.round((delta * BPS_SCALE) / Math.abs(priorCents));
}

function makeRow(metric: string, prior: Cents | null, current: Cents): TwoYearComparisonRow {
  assertCents(current, metric);
  if (prior === null) {
    return { metric, priorYearCents: null, currentYearCents: current, varianceCents: null, varianceBps: null };
  }
  assertCents(prior, `prior.${metric}`);
  return {
    metric,
    priorYearCents: prior,
    currentYearCents: current,
    varianceCents: current - prior,
    varianceBps: computeVarianceBps(prior, current),
  };
}

function netOutcomeCents(refundCents: Cents, amountOwedCents: Cents): Cents {
  return refundCents > 0 ? refundCents : -amountOwedCents;
}

function buildRowsWithPrior(federal: Form1040Result, prior: PriorYearTaxSummary): readonly TwoYearComparisonRow[] {
  const currentNet = netOutcomeCents(federal.refundCents, federal.amountOwedCents);
  const priorNet = netOutcomeCents(prior.refundCents, prior.amountOwedCents);
  return [
    makeRow('Total Income', prior.totalIncomeCents, federal.totalIncomeCents),
    makeRow('Adjusted Gross Income (AGI)', prior.agiCents, federal.agiCents),
    makeRow('Deductions', prior.deductionsCents, federal.deductionAmountCents),
    makeRow('Taxable Income', prior.taxableIncomeCents, federal.taxableIncomeCents),
    makeRow('Total Tax', prior.totalTaxCents, federal.totalTaxCents),
    makeRow('Total Payments & Withholding', prior.totalPaymentsCents, federal.totalPaymentsCents),
    makeRow('Refund (+) / Balance Due (-)', priorNet, currentNet),
  ];
}

function buildRowsCurrentOnly(federal: Form1040Result): readonly TwoYearComparisonRow[] {
  const currentNet = netOutcomeCents(federal.refundCents, federal.amountOwedCents);
  return [
    makeRow('Total Income', null, federal.totalIncomeCents),
    makeRow('Adjusted Gross Income (AGI)', null, federal.agiCents),
    makeRow('Deductions', null, federal.deductionAmountCents),
    makeRow('Taxable Income', null, federal.taxableIncomeCents),
    makeRow('Total Tax', null, federal.totalTaxCents),
    makeRow('Total Payments & Withholding', null, federal.totalPaymentsCents),
    makeRow('Refund (+) / Balance Due (-)', null, currentNet),
  ];
}

/** Build side-by-side Prior Year vs. Current Year tax comparison table. */
export function buildTwoYearComparison(
  federal: Form1040Result,
  prior?: PriorYearTaxSummary,
): TwoYearComparison {
  const rows = prior ? buildRowsWithPrior(federal, prior) : buildRowsCurrentOnly(federal);
  const priorEff = prior
    ? (prior.effectiveRateBps ?? computeEffectiveRateBps(prior.totalTaxCents, prior.agiCents))
    : null;
  return {
    priorTaxYear: prior?.taxYear ?? null,
    currentTaxYear: federal.taxYear,
    rows,
    priorEffectiveRateBps: priorEff,
    currentEffectiveRateBps: computeEffectiveRateBps(federal.totalTaxCents, federal.agiCents),
    priorMarginalRateBps: prior?.marginalRateBps ?? null,
    currentMarginalRateBps: computeMarginalRateBps(federal),
  };
}
