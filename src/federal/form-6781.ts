/**
 * Form 6781 — Section 1256 Contracts and Straddles.
 * Net §1256 gain or loss is split 40% short-term / 60% long-term into Schedule D.
 */
import { applyRateBps, assertCents, type Cents } from '../core/money.ts';
import type { Form6781Input } from './types.ts';

const SHORT_TERM_1256_BPS = 4_000;

/** Type `Form6781Result`. */
export interface Form6781Result {
  readonly section1256GainLossCents: Cents;
  readonly shortTermCents: Cents;
  readonly longTermCents: Cents;
}

/** Split a §1256 net amount 40% short-term and 60% long-term with exact-cent remainder on the long-term side. */
export function splitSection1256GainLoss(gainLossCents: Cents): Form6781Result {
  const total = assertCents(gainLossCents, 'section1256GainLossCents');
  const shortTermCents = applyRateBps(Math.abs(total), SHORT_TERM_1256_BPS) * (total < 0 ? -1 : 1);
  return {
    section1256GainLossCents: total,
    shortTermCents,
    longTermCents: total - shortTermCents,
  };
}

/** Compute Form 6781 when §1256 contracts are present. */
export function computeForm6781(input: Form6781Input | undefined): Form6781Result | null {
  if (input === undefined) return null;
  return splitSection1256GainLoss(input.section1256GainLossCents);
}
