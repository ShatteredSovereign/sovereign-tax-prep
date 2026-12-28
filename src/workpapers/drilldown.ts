/**
 * 3-Tier Adaptive Glass-Box drill-down:
 * 1-to-1 pass-through boxes open the source document;
 * aggregated, adjusted, or edge-case lines open the live workpaper first.
 */
import type { DrillDownTarget, SourceDocumentRef } from './types.ts';

/** Classify a form box from its contributing sources and adjustment flags. */
export function classifyDrillDown(input: {
  readonly sources: readonly SourceDocumentRef[];
  readonly aggregated: boolean;
  readonly adjusted: boolean;
  readonly edgeCase: boolean;
  readonly workpaperId: string;
}): DrillDownTarget {
  const passThrough = input.sources.length === 1
    && !input.aggregated
    && !input.adjusted
    && !input.edgeCase;
  if (passThrough) {
    return { kind: 'source', workpaperId: null, sources: input.sources };
  }
  return { kind: 'workpaper', workpaperId: input.workpaperId, sources: input.sources };
}

/** True when a box is a 1-to-1 pass-through to a single source document. */
export function isPassThroughDrillDown(target: DrillDownTarget): boolean {
  return target.kind === 'source' && target.sources.length === 1 && target.workpaperId === null;
}
