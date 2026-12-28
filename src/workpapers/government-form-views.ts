/**
 * Source-document views and per-box Glass-Box workpaper assembly for the Government Form workstation.
 */
import type { Form1040Input } from '../federal/types.ts';
import { buildRolloverWorkpaper, type RolloverSeedRow } from './rollover.ts';
import type {
  Form1116SourceLine,
  GlassBoxWorkpaper,
  GovernmentFormBox,
  OilGasLosInput,
  SourceDocumentView,
} from './types.ts';

function autoFlowRowsForBox(formBox: GovernmentFormBox): RolloverSeedRow[] {
  if (formBox.drillDown.sources.length === 0) {
    return [{
      rowId: `${formBox.boxId}-auto`,
      label: formBox.label,
      source: null,
      pyCents: formBox.columns.pyCents,
      autoFlowCents: formBox.columns.autoFlowCents,
      origin: 'auto_flow',
    }];
  }
  return formBox.drillDown.sources.map((source, idx) => ({
    rowId: source.sourceId || `row-${String(idx + 1)}`,
    label: source.label,
    source,
    pyCents: idx === 0 ? formBox.columns.pyCents : null,
    autoFlowCents: idx === 0 ? formBox.columns.autoFlowCents : 0,
    origin: 'auto_flow' as const,
  }));
}

/** Build the live Glass-Box workpaper for an aggregated or adjusted form box. */
export function workpaperForBox(formBox: GovernmentFormBox): GlassBoxWorkpaper | null {
  if (formBox.drillDown.kind !== 'workpaper' || formBox.drillDown.workpaperId === null) return null;
  const autoFlowRows = autoFlowRowsForBox(formBox);
  const first = autoFlowRows[0];
  return buildRolloverWorkpaper({
    workpaperId: formBox.drillDown.workpaperId,
    formId: formBox.formId,
    line: formBox.line,
    title: `${formBox.formId} Line ${formBox.line} — ${formBox.label}`,
    priorYearRows: formBox.columns.pyCents === null || first === undefined ? [] : [{
      rowId: first.rowId,
      label: formBox.label,
      source: first.source,
      pyCents: formBox.columns.pyCents,
      autoFlowCents: 0,
      origin: 'prior_year',
    }],
    autoFlowRows,
  });
}

function form1116SourceKind(kind: Form1116SourceLine['sourceKind']): SourceDocumentView['kind'] {
  if (kind === 'K-3') return 'k3';
  if (kind === 'K-1') return 'k1';
  if (kind === '1099-INT') return '1099-int';
  return '1099-div';
}

function w2Views(input: Form1040Input): SourceDocumentView[] {
  return (input.w2s ?? []).map((w, idx) => ({
    sourceId: `w2-${String(idx)}`,
    kind: 'w2' as const,
    title: `Form W-2 — ${w.employerName}`,
    fields: [
      { label: 'Employer EIN', value: w.employerEin },
      { label: 'Box 1 Wages', value: String(w.wagesCents) },
      { label: 'Box 2 Federal withheld', value: String(w.federalWithheldCents) },
    ],
  }));
}

function interestViews(input: Form1040Input): SourceDocumentView[] {
  return (input.forms1099Int ?? []).map((f, idx) => ({
    sourceId: `1099int-${String(idx)}`,
    kind: '1099-int' as const,
    title: `Form 1099-INT — ${f.payerName}`,
    fields: [{ label: 'Box 1 Interest', value: String(f.taxableInterestCents) }],
  }));
}

function dividendViews(input: Form1040Input): SourceDocumentView[] {
  return (input.forms1099Div ?? []).map((f, idx) => ({
    sourceId: idx === 0 ? '1099div-vanguard' : `1099div-${String(idx)}`,
    kind: '1099-div' as const,
    title: `Form 1099-DIV — ${f.payerName}`,
    fields: [
      { label: 'Box 1a Ordinary dividends', value: String(f.ordinaryDividendsCents) },
      { label: 'Box 7 Foreign tax paid', value: String(f.foreignTaxPaidCents ?? 0) },
    ],
  }));
}

function form1116Views(lines: readonly Form1116SourceLine[]): SourceDocumentView[] {
  return lines.map((line) => ({
    sourceId: line.sourceId,
    kind: form1116SourceKind(line.sourceKind),
    title: line.sourceLabel,
    fields: [
      { label: 'Country', value: line.countryCode },
      { label: 'Foreign tax paid (cents)', value: String(line.foreignTaxPaidCents) },
    ],
  }));
}

function oilGasViews(oilGas: readonly OilGasLosInput[]): SourceDocumentView[] {
  return oilGas.map((los) => ({
    sourceId: los.losId,
    kind: 'los' as const,
    title: `LOS — ${los.propertyName}`,
    fields: [
      { label: 'Interest', value: los.interestKind },
      { label: 'Gross (cents)', value: String(los.grossRoyaltyOrWorkingCents) },
    ],
  }));
}

/** Assemble drill-down source document views for W-2, 1099, K-1/K-3, and LOS packets. */
export function sourceViews(
  input: Form1040Input,
  oilGas: readonly OilGasLosInput[],
  lines: readonly Form1116SourceLine[],
): SourceDocumentView[] {
  return [
    ...w2Views(input),
    ...interestViews(input),
    ...dividendViews(input),
    ...form1116Views(lines),
    ...oilGasViews(oilGas),
  ];
}
