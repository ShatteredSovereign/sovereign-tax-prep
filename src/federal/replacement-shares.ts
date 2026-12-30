/** Share counts and retirement sale slices used exclusively for wash-sale matching. */
import { fail } from '../core/errors.ts';
import { units } from '../activity/lot-units.ts';
import type { RetirementSale } from './investment-types.ts';

/** Keep fractional replacement capacity in the same fixed units as FIFO. */
export function replacementUnits(row: { quantity?: number; digitalAsset?: boolean }): bigint {
  if (row.digitalAsset) return 0n;
  const quantity = row.quantity ?? 1;
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > Number.MAX_SAFE_INTEGER) {
    fail('INVALID_INPUT', 'Check the security lot quantity.');
  }
  const exact = quantity.toFixed(8);
  if (Number(exact) !== quantity) fail('INVALID_INPUT', 'Lot quantities support up to eight decimal places.');
  return units(exact);
}

function sliceId(row: Partial<RetirementSale>): string {
  if (row.ira !== true || !row.lotId?.trim() || !row.saleTxnId?.trim() || row.quantity == null) {
    fail('INVALID_INPUT', 'Check the retirement account, lot and sale details.');
  }
  return JSON.stringify([row.saleTxnId, row.lotId]);
}

/** Separate exits from the same purchase, and multiple purchases in a single exit,
 * each retain their shares. Never add the same sale and lot pair twice. */
export function retirementSlices(rows: readonly RetirementSale[]): RetirementSale[] {
  const seen = new Map<string, RetirementSale>();
  for (const row of rows) {
    if (row.dateSold < row.dateAcquired) fail('INVALID_INPUT', 'The retirement sale precedes the acquisition.');
    const key = sliceId(row);
    const previous = seen.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row)) {
      fail('INVALID_INPUT', 'Conflicting details for one retirement sale and lot. Review the source records.');
    }
    seen.set(key, row);
  }
  return [...seen.values()];
}
