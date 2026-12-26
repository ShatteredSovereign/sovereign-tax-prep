/**
 * Collect Louisiana / state withholding from W-2 Box 17, top-level payments, and estimates.
 */
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import type { Form1040Input } from '../federal/types.ts';

/** Resolved state withholding and estimated payments in integer cents. */
export interface StatePaymentTotals {
  readonly stateWithheldCents: Cents;
  readonly stateEstimatedPaymentsCents: Cents;
}

function sumW2StateWithheld(input: Form1040Input): Cents {
  return sumCents((input.w2s ?? []).map((w) => clampMinZero(w.stateWithheldCents ?? 0)));
}

/**
 * Prefer the W-2 Box 17 total when any W-2 reports state withholding.
 * Otherwise use a top-level `stateWithheldCents` so handoff/CLI fixtures still credit payments.
 */
export function resolveStatePayments(input: Form1040Input): StatePaymentTotals {
  const w2Withheld = sumW2StateWithheld(input);
  const topLevel = clampMinZero(input.stateWithheldCents ?? 0);
  return {
    stateWithheldCents: w2Withheld > 0 ? w2Withheld : topLevel,
    stateEstimatedPaymentsCents: clampMinZero(input.stateEstimatedPaymentsCents ?? 0),
  };
}
