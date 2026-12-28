/**
 * Left-to-right cross-foot math for PY | Auto-Flow | Override | Delta | Final.
 * Untouched override cells stay null; auto-flow values are never overwritten.
 */
import { fail } from '../core/errors.ts';
import { assertCents, sumCents, type Cents } from '../core/money.ts';
import type { CrossFootColumns, CrossFootTotals, WorkpaperRow } from './types.ts';

/** Compute Delta and Final from Auto-Flow and an optional Override. */
export function crossFootColumns(
  pyCents: Cents | null,
  autoFlowCents: Cents,
  overrideCents: Cents | null,
): CrossFootColumns {
  assertCents(autoFlowCents, 'autoFlowCents');
  if (pyCents !== null) assertCents(pyCents, 'pyCents');
  if (overrideCents !== null) assertCents(overrideCents, 'overrideCents');
  const finalCents = overrideCents === null ? autoFlowCents : overrideCents;
  const deltaCents = assertCents(finalCents - autoFlowCents, 'deltaCents');
  return { pyCents, autoFlowCents, overrideCents, deltaCents, finalCents };
}

/** True when Auto-Flow + Delta equals Final. */
export function columnsCrossFoot(columns: CrossFootColumns): boolean {
  return columns.autoFlowCents + columns.deltaCents === columns.finalCents;
}

/** Assert the cross-foot identity; fail closed on mismatch (FM-029). */
export function assertCrossFoot(columns: CrossFootColumns, label = 'workpaper'): void {
  if (!columnsCrossFoot(columns)) {
    fail('INVALID_INPUT', `${label} failed cross-foot: Auto-Flow + Delta must equal Final`);
  }
}

function pyOrZero(pyCents: Cents | null): Cents {
  return pyCents === null ? 0 : pyCents;
}

function overrideOrZero(overrideCents: Cents | null): Cents {
  return overrideCents === null ? 0 : overrideCents;
}

/** Foot active (non-deleted) rows vertically. Archived rows remain in history but do not foot. */
export function footWorkpaperRows(rows: readonly WorkpaperRow[]): CrossFootTotals {
  const live = rows.filter((row) => row.status === 'active');
  for (const row of live) assertCrossFoot(row.columns, row.rowId);
  return {
    pyCents: sumCents(live.map((row) => pyOrZero(row.columns.pyCents))),
    autoFlowCents: sumCents(live.map((row) => row.columns.autoFlowCents)),
    overrideCents: sumCents(live.map((row) => overrideOrZero(row.columns.overrideCents))),
    deltaCents: sumCents(live.map((row) => row.columns.deltaCents)),
    finalCents: sumCents(live.map((row) => row.columns.finalCents)),
  };
}

/** True when column totals cross-foot: Auto-Flow + Delta = Final. */
export function totalsCrossFoot(totals: CrossFootTotals): boolean {
  return totals.autoFlowCents + totals.deltaCents === totals.finalCents;
}

/** Apply a manual override without mutating the auto-flow amount. */
export function applyOverrideAmount(columns: CrossFootColumns, overrideCents: Cents | null): CrossFootColumns {
  return crossFootColumns(columns.pyCents, columns.autoFlowCents, overrideCents);
}
