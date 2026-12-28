/**
 * Document and line counts for the Phase 4 master return.
 */
import type { Form1040Result } from '../federal/types.ts';
import type { Phase4Counts, Phase4MappedReturn } from './phase4-types.ts';

const PRIOR_AND_CURRENT_RETURNS = 2;

function countKind(mapped: Phase4MappedReturn, kind: Phase4MappedReturn['source']['forms1099'][number]['kind']): number {
  return mapped.source.forms1099.filter((form) => form.kind === kind).length;
}

/** Count K-1s, 1099s, LOS rows, statements, and Form 1040 trace lines. */
export function countPhase4Documents(mapped: Phase4MappedReturn, result: Form1040Result): Phase4Counts {
  const k1s = mapped.source.k1s;
  const form1099Count = mapped.source.forms1099.length;
  const oilGasLosCount = mapped.source.oilGasLos.length;
  const statementCount = mapped.source.statements.length;
  const form1116LineCount = mapped.form1116Lines.length;
  return {
    k1Count: k1s.length,
    k1PartnershipCount: k1s.filter((k1) => k1.entityType === '1065').length,
    k1SCorpCount: k1s.filter((k1) => k1.entityType === '1120-S').length,
    k1TrustCount: k1s.filter((k1) => k1.entityType === '1041').length,
    form1099Count,
    form1099BCount: countKind(mapped, '1099-B'),
    form1099DivCount: countKind(mapped, '1099-DIV'),
    form1099IntCount: countKind(mapped, '1099-INT'),
    form1099MiscCount: countKind(mapped, '1099-MISC'),
    form1099NecCount: countKind(mapped, '1099-NEC'),
    form1099RCount: countKind(mapped, '1099-R'),
    form1099DaCount: countKind(mapped, '1099-DA'),
    oilGasLosCount,
    statementCount,
    form1116LineCount,
    documentCount: k1s.length + form1099Count + oilGasLosCount + statementCount + form1116LineCount + PRIOR_AND_CURRENT_RETURNS,
    traceLineCount: result.trace.length,
  };
}
