/**
 * Prior-year compare flags for government-form boxes and workpaper rows.
 */
import { assertCents, type Cents } from '../core/money.ts';
import type { PyVarianceFlag } from './types.ts';

const YOY_VARIANCE_BPS = 1_000;
const YOY_VARIANCE_CENTS = 100_000;
const BPS_SCALE = 10_000;

function isMaterialVariance(pyCents: Cents, currentCents: Cents): boolean {
  const delta = Math.abs(currentCents - pyCents);
  if (delta >= YOY_VARIANCE_CENTS) return true;
  if (pyCents === 0) return false;
  const bps = Math.round((delta * BPS_SCALE) / Math.abs(pyCents));
  return bps >= YOY_VARIANCE_BPS;
}

/** Flags for drop-to-$0, material YoY variance, and newly appearing amounts. */
export function pyVarianceFlags(pyCents: Cents | null, currentCents: Cents): readonly PyVarianceFlag[] {
  assertCents(currentCents, 'currentCents');
  if (pyCents === null) return currentCents === 0 ? [] : ['new_this_year'];
  assertCents(pyCents, 'pyCents');
  const flags: PyVarianceFlag[] = [];
  if (pyCents !== 0 && currentCents === 0) flags.push('drop_to_zero');
  if (isMaterialVariance(pyCents, currentCents)) flags.push('yoy_variance');
  return flags;
}

/** Pair current government-form boxes with prior-year amounts for side-by-side compare. */
export function sideBySideAmount(pyCents: Cents | null, currentCents: Cents): {
  readonly pyCents: Cents | null;
  readonly currentCents: Cents;
  readonly deltaCents: Cents | null;
  readonly flags: readonly PyVarianceFlag[];
} {
  return {
    pyCents,
    currentCents,
    deltaCents: pyCents === null ? null : currentCents - pyCents,
    flags: pyVarianceFlags(pyCents, currentCents),
  };
}
