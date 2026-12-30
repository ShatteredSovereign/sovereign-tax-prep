/**
 * Form 4797 disposition: amount realized minus adjusted basis.
 * Section 1245 recapture is ordinary to the extent of depreciation allowed.
 */
import { assertCents, type Cents } from '../core/money.ts';
import { fail } from '../core/errors.ts';
import { nonnegative } from './separate-items.ts';

/** Use the redesigned edition only for the year of this draft. */
export const FORM_4797_DRAFT_YEAR = 2026;

/** Form 4797 draft of October 1, 2026. Two livestock lines move existing amounts.
 * Tuples give the current number and its 2025 equivalent, if any. */
export const MOVED_4797_LINES = [
  ['7', null], ['8', '7'], ['9', '8'], ['10', '9'], ['11', '10'], ['12', '11'], ['13', '12'],
  ['14', '13'], ['15', '14'], ['16', '15'], ['17', '16'], ['18', null], ['19', '17'], ['20a', '18a'],
  ['20b', '18b'], ['22', '20'], ['23', '21'], ['24', '22'], ['25', '23'], ['26', '24'], ['27a', '25a'],
  ['27b', '25b'], ['32', '30'], ['33', '31'], ['34', '32'], ['35', '33'], ['36', '34'], ['37', '35'],
] as const;

/** Preserve stable computational keys while supporting year-specific line references. */
export function equipmentLine(year: number, key: string) {
  return year === FORM_4797_DRAFT_YEAR ? MOVED_4797_LINES.find(([, prior]) => key === prior)?.[0] ?? key : key;
}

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
  const proceeds = nonnegative(input.proceedsCents, 'Sale proceeds');
  const cost = nonnegative(input.costCents, 'Cost');
  const accum = nonnegative(input.accumulatedDepreciationCents, 'Accumulated depreciation');
  if (accum > cost) fail('INVALID_INPUT', 'Accumulated depreciation exceeds the asset cost.');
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
