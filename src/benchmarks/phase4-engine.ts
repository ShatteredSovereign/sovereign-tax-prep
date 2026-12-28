/**
 * Real deterministic Form 1040 / 1116 / 6251 calls for the Phase 4 pack.
 */
import { computeForm1040 } from '../federal/form1040.ts';
import { computeForm1116 } from '../federal/form-1116.ts';
import { computeForm6251 } from '../federal/form-6251.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { FtcCarryforwardVintage } from '../workpapers/types.ts';
import type { Phase4MappedReturn } from './phase4-types.ts';
import { PACK } from './phase4-seed.ts';

/** Compute Form 1040 for a mapped Phase 4 packet. */
export function computePhase4Form1040(mapped: Phase4MappedReturn): Form1040Result {
  return computeForm1040(mapped.form1040);
}

/** Compute Form 1116 for one Phase 4 year. */
export function computePhase4Form1116(
  taxYear: typeof PACK.priorTaxYear | typeof PACK.currentTaxYear,
  result: Form1040Result,
  mapped: Phase4MappedReturn,
  carryforwards: readonly FtcCarryforwardVintage[],
) {
  return computeForm1116({
    taxYear, usTaxCents: result.regularAndLtcgTaxCents, worldwideTaxableIncomeCents: result.taxableIncomeCents,
    lines: mapped.form1116Lines, carryforwards,
  });
}

/** Compute Form 6251 AMT from the mapped preference items. */
export function computePhase4Amt(mapped: Phase4MappedReturn, result: Form1040Result) {
  const saltAddback = result.deductionUsed === 'itemized' ? (mapped.form1040.scheduleA?.stateAndLocalTaxesCents ?? 0) : 0;
  return computeForm6251({
    taxYear: result.taxYear, filingStatus: result.filingStatus, taxableIncomeCents: result.taxableIncomeCents,
    regularTaxCents: result.regularAndLtcgTaxCents,
    deductionAddbackCents: result.deductionUsed === 'standard' ? result.deductionAmountCents : saltAddback,
    preferenceCents: mapped.amtPreferenceCents,
  });
}
