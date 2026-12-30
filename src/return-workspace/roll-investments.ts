/** Compute the carried security positions and remember which entries came from the prior year. */
import { fail } from '../core/errors.ts';
import { walletReview } from '../activity/wallet-review.ts';
import { knownBasis } from '../activity/lot-units.ts';
import { detectWashSales } from '../federal/wash-sales.ts';
import { mergedLots } from './map-input.ts';
import type { ReturnWorkspace } from './types.ts';

/** January purchases help identify washes, but are not December assets. */
export function rollInvestments(workspace: ReturnWorkspace) {
  const yearEnd = String(workspace.taxYear) + '-12-31';
  const { forms1099B, openLots, remainingLots, retirementSales } = mergedLots(workspace);
  const washed = detectWashSales(forms1099B, openLots, retirementSales);
  const adjusted = remainingLots.map((lot, index) => {
    const row = washed.openLots[index];
    if (!row || row.lotId !== lot.lotId || row.description !== lot.symbol || row.quantity !== Math.abs(Number(lot.quantity))) {
      fail('INVALID_INPUT', 'Check unsold lots before rolling forward.');
    }
    return { lot, basis: row.costBasisCents };
  });
  const lots = adjusted.filter(({ lot }) => lot.dateAcquired <= yearEnd)
    .map(({ lot, basis }) => ({ ...lot, costCents: basis }));
  const replacementBasis = adjusted.filter(({ lot }) => !lot.ira && lot.dateAcquired > yearEnd)
    .map(({ lot, basis }) => ({ txnId: lot.lotId, extraCents: knownBasis(basis) - knownBasis(lot.costCents) }))
    .filter((item) => item.extraCents > 0);
  const unresolved = new Set(walletReview(workspace).questions.filter((q) => q.kind === 'deposit').map((q) => q.txnId));
  const activity = workspace.activity.filter((row) => row.date > yearEnd || unresolved.has(row.txnId));
  const future = workspace.lots.filter((lot) => lot.dateAcquired > yearEnd);
  return { lots: [...lots, ...future], replacementBasis, activity };
}
