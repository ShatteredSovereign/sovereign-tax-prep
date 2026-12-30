/**
 * Form 4797 disposition: amount realized minus adjusted basis.
 * Section 1245 recapture is ordinary to the extent of depreciation allowed.
 */
import { assertCents, clampMinZero, type Cents } from '../core/money.ts';

/** One business-property sale. */
export interface Form4797DispositionInput {
  readonly description: string;
  readonly proceedsCents: Cents;
  readonly costCents: Cents;
  readonly accumulatedDepreciationCents: Cents;
}

/** Computed gain split between ordinary recapture and remaining gain. */
export interface Form4797DispositionResult {
  readonly description: string;
  readonly adjustedBasisCents: Cents;
  readonly totalGainCents: Cents;
  readonly ordinaryRecaptureCents: Cents;
  readonly remainingGainCents: Cents;
}

/** Compute §1245 recapture and remaining gain for one disposition. */
export function computeForm4797Disposition(input: Form4797DispositionInput): Form4797DispositionResult {
  const proceeds = assertCents(input.proceedsCents, 'proceedsCents');
  const cost = assertCents(input.costCents, 'costCents');
  const accum = clampMinZero(assertCents(input.accumulatedDepreciationCents, 'accumulatedDepreciationCents'));
  const adjustedBasisCents = cost - accum;
  const totalGainCents = proceeds - adjustedBasisCents;
  const ordinaryRecaptureCents = totalGainCents > 0 ? Math.min(totalGainCents, accum) : 0;
  return {
    description: input.description,
    adjustedBasisCents,
    totalGainCents,
    ordinaryRecaptureCents,
    remainingGainCents: totalGainCents - ordinaryRecaptureCents,
  };
}

/** Sum ordinary Form 4797 gain or loss across dispositions. */
export function sumForm4797OrdinaryCents(rows: readonly Form4797DispositionInput[]): Cents {
  let total = 0;
  for (const row of rows) {
    const computed = computeForm4797Disposition(row);
    total += computed.ordinaryRecaptureCents + (computed.totalGainCents < 0 ? computed.totalGainCents : 0);
  }
  return assertCents(total, 'form4797Ordinary');
}
