/**
 * Assemble the synthetic Phase 4 source packet for 2024 or 2025.
 */
import { generatePhase4K1s } from './phase4-k1s.ts';
import { generatePhase4Forms1099 } from './phase4-1099s.ts';
import { generatePhase4OilGasLos } from './phase4-oil-gas.ts';
import { generatePhase4Statements } from './phase4-statements.ts';
import type { Phase4SourcePacket } from './phase4-types.ts';
import { PACK } from './phase4-seed.ts';

/** Build the prior-year or current-year synthetic document packet. */
export function buildPhase4Source(priorYear: boolean): Phase4SourcePacket {
  return {
    taxYear: priorYear ? PACK.priorTaxYear : PACK.currentTaxYear,
    k1s: generatePhase4K1s(priorYear),
    forms1099: generatePhase4Forms1099(priorYear),
    oilGasLos: generatePhase4OilGasLos(priorYear),
    statements: generatePhase4Statements(priorYear),
    dropToZeroPayer: priorYear,
  };
}
