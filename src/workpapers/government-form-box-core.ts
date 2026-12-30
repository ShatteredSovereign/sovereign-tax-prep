/**
 * Shared Government Form box catalog helpers: sources, flags, and cross-foot assembly.
 */
import type { Cents } from '../core/money.ts';
import { classifyDrillDown } from './drilldown.ts';
import { crossFootColumns } from './crossfoot.ts';
import { pyVarianceFlags } from './py-compare.ts';
import type { Form1040Input, Form1040Result, ScheduleK1Input } from '../federal/types.ts';
import type {
  GovernmentFormBox,
  GovernmentFormId,
  OverrideAdjustment,
  SourceDocumentRef,
} from './types.ts';

export const BOX_AGGREGATED = 1;
export const BOX_ADJUSTED = 2;
export const BOX_EDGE = 4;
export const BOX_UNSUPPORTED = 8;
export const BOX_SKIPPED = 16;
const ESTIMATE_MASK = 32;
export const BOX_ESTIMATE = ESTIMATE_MASK | BOX_AGGREGATED;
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
  readonly pending?: string;
}

export type LineBoxSpec = readonly [
  readonly [GovernmentFormId, string],
  readonly [string, string],
  Cents,
  readonly SourceDocumentRef[],
  number,
  string?,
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
  const current = box({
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
  if (input.pending) return { ...current, unsupported: true, pending: input.pending, pyFlags: [] };
  if (input.flags & BOX_SKIPPED) return { ...current, unsupported: true, notApplicable: true, pyFlags: [] };
  if (input.flags & BOX_UNSUPPORTED) return { ...current, unsupported: true, pyFlags: [] };
  return input.flags & ESTIMATE_MASK ? { ...current, estimate: true } : current;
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
    ...(spec[5] ? { pending: spec[5] } : {}),
  };
}

/** Flag a line as aggregated unless it has exactly one source document. */
export function sourceCountFlags(count: number, extra: number): number {
  return (count === 1 ? 0 : BOX_AGGREGATED) | extra;
}

/** W-2 source documents for wage and withholding drill-down. */
export function w2Sources(input: Form1040Input, withholding = false): readonly SourceDocumentRef[] {
  return (input.w2s ?? []).flatMap((w, idx) => withholding && w.federalWithholdingMissing ? [] : [{
    ...src(`w2-${String(idx)}`, 'w2', `W-2 ${w.employerName}`, withholding ? 'Box 2' : 'Box 1'),
    contributionCents: withholding ? w.federalWithheldCents : w.wagesCents,
  }]);
}

const K1_AMOUNTS = {
  interest: (k: ScheduleK1Input) => k.interestIncomeCents,
  exempt: (k: ScheduleK1Input) => k.taxExemptInterestCents,
  dividend: (k: ScheduleK1Input) => k.ordinaryDividendsCents ?? k.qualifiedDividendsCents,
  qualified: (k: ScheduleK1Input) => k.qualifiedDividendsCents,
  short: (k: ScheduleK1Input) => k.shortTermGainCents,
  long: (k: ScheduleK1Input) => k.longTermGainCents,
  se: (k: ScheduleK1Input) => k.farmSelfEmployment ? undefined : k.selfEmploymentEarningsCents,
  farm: (k: ScheduleK1Input) => k.farmSelfEmployment ? k.selfEmploymentEarningsCents : undefined,
  business: (k: ScheduleK1Input) => k.entityType === '1041' ? undefined : k.ordinaryBusinessIncomeCents + (k.netRentalIncomeCents ?? 0),
  trust: (k: ScheduleK1Input) => k.entityType === '1041' ? k.ordinaryBusinessIncomeCents + (k.netRentalIncomeCents ?? 0) : undefined,
};

/** Use the same stable index as the K-1 source views, even when filtering by income type. */
export function k1Sources(input: Form1040Input, category: keyof typeof K1_AMOUNTS): SourceDocumentRef[] {
  return (input.scheduleK1s ?? []).flatMap((k, index) => {
    const contributionCents = K1_AMOUNTS[category](k);
    if (contributionCents === undefined) return [];
    if (!contributionCents && category !== 'business' && category !== 'trust') return [];
    const ref = src('schedule-k1-' + String(index), 'k1', 'Schedule K-1 · ' + k.entityName, 'Form ' + k.entityType);
    return [{ ...ref, contributionCents }];
  });
}

/** Interest sources from statements and pass-through entities. */
export function intSources(input: Form1040Input, exempt = false): readonly SourceDocumentRef[] {
  const forms = (input.forms1099Int ?? []).map((f, idx) => ({
    ...src(`1099int-${String(idx)}`, '1099-int', `1099-INT ${f.payerName}`, exempt ? 'Box 8' : 'Box 1'),
    contributionCents: exempt ? f.taxExemptInterestCents ?? 0 : f.taxableInterestCents,
  }));
  return [...forms, ...k1Sources(input, exempt ? 'exempt' : 'interest')];
}

/** Dividend sources from statements and pass-through entities. */
export function divSources(input: Form1040Input, qualified = false): readonly SourceDocumentRef[] {
  const forms = (input.forms1099Div ?? []).map((f, idx) => ({
    ...src(idx === 0 ? '1099div-vanguard' : `1099div-${String(idx)}`, '1099-div', `1099-DIV ${f.payerName}`, qualified ? 'Box 1b' : 'Box 1a'),
    contributionCents: qualified ? f.qualifiedDividendsCents : f.ordinaryDividendsCents,
  }));
  return [...forms, ...k1Sources(input, qualified ? 'qualified' : 'dividend')];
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
