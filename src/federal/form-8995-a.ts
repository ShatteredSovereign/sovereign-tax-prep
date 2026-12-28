/**
 * Form 8995-A Qualified Business Income Deduction (IRC §199A).
 * Applies the W-2 wage / UBIA limitation and SSTB phase-in above the taxable-income threshold.
 */
import { applyRateBps, assertCents, clampMinZero, type Cents } from '../core/money.ts';
import type { FederalTaxPack, FilingStatus } from '../tax-packs/types.ts';

const QBI_RATE_BPS = 2_000;
const W2_HALF_BPS = 5_000;
const W2_QUARTER_BPS = 2_500;
const UBIA_BPS = 250;
const BPS_SCALE = 10_000;

/** One qualified trade or business for Form 8995-A. */
export interface QbiActivityInput {
  readonly activityId: string;
  readonly qbiCents: Cents;
  readonly w2WagesCents: Cents;
  readonly ubiaCents: Cents;
  readonly isSstb: boolean;
}

/** Per-activity Form 8995-A limitation. */
export interface QbiActivityResult {
  readonly activityId: string;
  readonly qbiCents: Cents;
  readonly twentyPercentCents: Cents;
  readonly wageUbiaLimitCents: Cents;
  readonly allowedQbiDeductionCents: Cents;
  readonly isSstb: boolean;
}

/** Form 8995-A result. */
export interface Form8995AResult {
  readonly activities: readonly QbiActivityResult[];
  readonly combinedDeductionCents: Cents;
  readonly incomeCapCents: Cents;
  readonly deductionCents: Cents;
}

function wageUbiaLimit(w2WagesCents: Cents, ubiaCents: Cents): Cents {
  const halfW2 = applyRateBps(clampMinZero(w2WagesCents), W2_HALF_BPS);
  const quarterPlusUbia = applyRateBps(clampMinZero(w2WagesCents), W2_QUARTER_BPS) + applyRateBps(clampMinZero(ubiaCents), UBIA_BPS);
  return Math.max(halfW2, quarterPlusUbia);
}

function phaseFactor(taxableBeforeQbiCents: Cents, filingStatus: FilingStatus, pack: FederalTaxPack): number {
  const threshold = pack.qbiThreshold[filingStatus];
  if (taxableBeforeQbiCents <= threshold) return 0;
  const range = pack.qbiPhaseInRange[filingStatus];
  if (range <= 0) return BPS_SCALE;
  const excess = taxableBeforeQbiCents - threshold;
  if (excess >= range) return BPS_SCALE;
  return Math.round((excess * BPS_SCALE) / range);
}

function applicableQbi(activity: QbiActivityInput, factorBps: number): {
  readonly qbiCents: Cents;
  readonly w2WagesCents: Cents;
  readonly ubiaCents: Cents;
} {
  if (!activity.isSstb || factorBps === 0) {
    return { qbiCents: activity.qbiCents, w2WagesCents: activity.w2WagesCents, ubiaCents: activity.ubiaCents };
  }
  const keepBps = BPS_SCALE - factorBps;
  return {
    qbiCents: applyRateBps(activity.qbiCents, keepBps),
    w2WagesCents: applyRateBps(activity.w2WagesCents, keepBps),
    ubiaCents: applyRateBps(activity.ubiaCents, keepBps),
  };
}

function allowedForActivity(
  twentyPercentCents: Cents,
  wageLimitCents: Cents,
  factorBps: number,
): Cents {
  if (factorBps === 0) return twentyPercentCents;
  if (twentyPercentCents <= wageLimitCents) return twentyPercentCents;
  const excess = twentyPercentCents - wageLimitCents;
  const reduction = applyRateBps(excess, factorBps);
  return twentyPercentCents - reduction;
}

function computeActivity(
  activity: QbiActivityInput,
  factorBps: number,
): QbiActivityResult {
  const applicable = applicableQbi(activity, factorBps);
  const qbiCents = clampMinZero(assertCents(applicable.qbiCents, 'qbiCents'));
  const twentyPercentCents = applyRateBps(qbiCents, QBI_RATE_BPS);
  const wageUbiaLimitCents = wageUbiaLimit(applicable.w2WagesCents, applicable.ubiaCents);
  return {
    activityId: activity.activityId,
    qbiCents,
    twentyPercentCents,
    wageUbiaLimitCents,
    allowedQbiDeductionCents: allowedForActivity(twentyPercentCents, wageUbiaLimitCents, factorBps),
    isSstb: activity.isSstb,
  };
}

/** Compute Form 8995-A QBI deduction with W-2/UBIA and SSTB limitations. */
export function computeForm8995A(input: {
  readonly activities: readonly QbiActivityInput[];
  readonly taxableBeforeQbiCents: Cents;
  readonly netCapitalGainCents: Cents;
  readonly filingStatus: FilingStatus;
  readonly pack: FederalTaxPack;
}): Form8995AResult {
  const taxableBeforeQbiCents = clampMinZero(assertCents(input.taxableBeforeQbiCents, 'taxableBeforeQbiCents'));
  const factorBps = phaseFactor(taxableBeforeQbiCents, input.filingStatus, input.pack);
  const activities = input.activities.map((activity) => computeActivity(activity, factorBps));
  const combinedDeductionCents = activities.reduce((acc, row) => acc + row.allowedQbiDeductionCents, 0);
  const incomeCapBase = clampMinZero(taxableBeforeQbiCents - clampMinZero(input.netCapitalGainCents));
  const incomeCapCents = applyRateBps(incomeCapBase, QBI_RATE_BPS);
  return {
    activities,
    combinedDeductionCents,
    incomeCapCents,
    deductionCents: Math.min(combinedDeductionCents, incomeCapCents),
  };
}
