/**
 * CPA-facing Form 1040 + State summary used by Quick Compute and UI cards.
 */
import type { Form1040Result } from '../federal/types.ts';
import { computeEffectiveRateBps, computeMarginalRateBps } from '../packages/comparison.ts';
import type { StateIndividualResult } from '../states/types.ts';

/** Structured Quick Compute summary rendered as a CPA card (not raw JSON). */
export interface CpaReturnSummary {
  readonly filingStatus: string;
  readonly stateCode: string;
  readonly taxYear: number;
  readonly grossIncomeCents: number;
  readonly agiCents: number;
  readonly deductionAmountCents: number;
  readonly taxableIncomeCents: number;
  readonly federalTaxCents: number;
  readonly stateTaxCents: number;
  readonly withholdingCents: number;
  readonly federalRefundCents: number;
  readonly federalBalanceDueCents: number;
  readonly stateRefundCents: number;
  readonly stateBalanceDueCents: number;
  readonly effectiveRateBps: number;
  readonly marginalBracketBps: number;
}

/** Build a CPA summary card payload from a computed federal + optional state return. */
export function buildCpaReturnSummary(
  federal: Form1040Result,
  state: StateIndividualResult | null | undefined,
  stateCode: string,
): CpaReturnSummary {
  const stateTaxCents = zeroIfMissing(state, (s) => s.stateTaxCents);
  const stateWithholding = zeroIfMissing(state, (s) => s.stateWithholdingAndPaymentsCents);
  return {
    filingStatus: federal.filingStatus,
    stateCode,
    taxYear: federal.taxYear,
    grossIncomeCents: federal.totalIncomeCents,
    agiCents: federal.agiCents,
    deductionAmountCents: federal.deductionAmountCents,
    taxableIncomeCents: federal.taxableIncomeCents,
    federalTaxCents: federal.totalTaxCents,
    stateTaxCents,
    withholdingCents: federal.federalWithholdingCents + stateWithholding,
    federalRefundCents: federal.refundCents,
    federalBalanceDueCents: federal.amountOwedCents,
    stateRefundCents: zeroIfMissing(state, (s) => s.refundCents),
    stateBalanceDueCents: zeroIfMissing(state, (s) => s.amountOwedCents),
    effectiveRateBps: computeEffectiveRateBps(federal.totalTaxCents, federal.agiCents),
    marginalBracketBps: computeMarginalRateBps(federal),
  };
}

function zeroIfMissing(state: StateIndividualResult | null | undefined, pick: (s: StateIndividualResult) => number): number {
  return state === null || state === undefined ? 0 : pick(state);
}
