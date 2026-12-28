/**
 * Shared Government Form box catalog helpers: sources, flags, and cross-foot assembly.
 */
import type { Cents } from '../core/money.ts';
import { classifyDrillDown } from './drilldown.ts';
import { crossFootColumns } from './crossfoot.ts';
import { pyVarianceFlags } from './py-compare.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type {
  GovernmentFormBox,
  GovernmentFormId,
  OverrideAdjustment,
  SourceDocumentRef,
} from './types.ts';

export const BOX_AGGREGATED = 1;
export const BOX_ADJUSTED = 2;
export const BOX_EDGE = 4;
export const BOX_ROLLUP = BOX_AGGREGATED;
export const BOX_COMPUTED = BOX_AGGREGATED | BOX_ADJUSTED;
export const BOX_EDGE_ROLLUP = BOX_AGGREGATED | BOX_EDGE;
export const BOX_EDGE_COMPUTED = BOX_AGGREGATED | BOX_ADJUSTED | BOX_EDGE;

/** One catalogued government-form line before PY flags and drill-down. */
export interface CatalogBoxInput {
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly label: string;
  readonly citation: string;
  readonly amount: Cents;
  readonly sources: readonly SourceDocumentRef[];
  readonly flags: number;
}

export type LineBoxSpec = readonly [
  readonly [GovernmentFormId, string],
  readonly [string, string],
  Cents,
  readonly SourceDocumentRef[],
  number,
];

/** Build a source-document reference for 3-tier drill-down. */
export function src(sourceId: string, kind: SourceDocumentRef['kind'], label: string, pageHint: string): SourceDocumentRef {
  return { sourceId, kind, label, pageHint };
}

function pyOf(prior: Readonly<Record<string, number>>, boxId: string): Cents | null {
  const value = prior[boxId];
  return typeof value === 'number' ? value : null;
}

function reviewed(adjustments: readonly OverrideAdjustment[], formId: GovernmentFormId, line: string): boolean {
  return adjustments.some((adj) => adj.formId === formId && adj.line === line);
}

function box(input: {
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly label: string;
  readonly citation: string;
  readonly amount: Cents;
  readonly py: Cents | null;
  readonly sources: readonly SourceDocumentRef[];
  readonly aggregated: boolean;
  readonly adjusted: boolean;
  readonly edgeCase: boolean;
  readonly reviewBadge: boolean;
}): GovernmentFormBox {
  const boxId = `${input.formId}:${input.line}`;
  const workpaperId = `wp:${boxId}`;
  return {
    formId: input.formId,
    boxId,
    line: input.line,
    label: input.label,
    irsCitation: input.citation,
    columns: crossFootColumns(input.py, input.amount, null),
    drillDown: classifyDrillDown({
      sources: input.sources,
      aggregated: input.aggregated,
      adjusted: input.adjusted,
      edgeCase: input.edgeCase,
      workpaperId,
    }),
    reviewBadge: input.reviewBadge,
    pyFlags: pyVarianceFlags(input.py, input.amount),
  };
}

function catalogBox(
  input: CatalogBoxInput,
  prior: Readonly<Record<string, number>>,
  adjustments: readonly OverrideAdjustment[],
): GovernmentFormBox {
  return box({
    formId: input.formId,
    line: input.line,
    label: input.label,
    citation: input.citation,
    amount: input.amount,
    py: pyOf(prior, `${input.formId}:${input.line}`),
    sources: input.sources,
    aggregated: (input.flags & BOX_AGGREGATED) !== 0,
    adjusted: (input.flags & BOX_ADJUSTED) !== 0,
    edgeCase: (input.flags & BOX_EDGE) !== 0,
    reviewBadge: reviewed(adjustments, input.formId, input.line),
  });
}

/** Assemble catalogued lines into government-form boxes. */
export function catalogBoxes(
  prior: Readonly<Record<string, number>>,
  adjustments: readonly OverrideAdjustment[],
  specs: readonly CatalogBoxInput[],
): GovernmentFormBox[] {
  return specs.map((spec) => catalogBox(spec, prior, adjustments));
}

/** Convert a compact line-box tuple into a catalog input. */
export function lineBox(spec: LineBoxSpec): CatalogBoxInput {
  return {
    formId: spec[0][0],
    line: spec[0][1],
    label: spec[1][0],
    citation: spec[1][1],
    amount: spec[2],
    sources: spec[3],
    flags: spec[4],
  };
}

/** Flag a line as aggregated unless it has exactly one source document. */
export function sourceCountFlags(count: number, extra: number): number {
  return (count === 1 ? 0 : BOX_AGGREGATED) | extra;
}

/** W-2 source documents for wage and withholding drill-down. */
export function w2Sources(input: Form1040Input): readonly SourceDocumentRef[] {
  return (input.w2s ?? []).map((w, idx) => src(`w2-${String(idx)}`, 'w2', `W-2 ${w.employerName}`, 'Box 1'));
}

/** 1099-INT source documents for interest drill-down. */
export function intSources(input: Form1040Input): readonly SourceDocumentRef[] {
  return (input.forms1099Int ?? []).map((f, idx) => src(`1099int-${String(idx)}`, '1099-int', `1099-INT ${f.payerName}`, 'Box 1'));
}

/** 1099-DIV source documents for dividend drill-down. */
export function divSources(input: Form1040Input): readonly SourceDocumentRef[] {
  return (input.forms1099Div ?? []).map((f, idx) => src(`1099div-${String(idx)}`, '1099-div', `1099-DIV ${f.payerName}`, 'Box 1a'));
}

/** Manual rollup source used by computed IRS total lines. */
export function rollupSource(sourceId: string, label: string, pageHint: string): readonly SourceDocumentRef[] {
  return [src(sourceId, 'manual', label, pageHint)];
}

/** Inputs for the Government Form box catalog. */
export interface WorkstationBoxInput {
  readonly result: Form1040Result;
  readonly current: Form1040Input;
  readonly prior: Readonly<Record<string, number>>;
  readonly ftcCredit: Cents;
  readonly adjustments: readonly OverrideAdjustment[];
}
