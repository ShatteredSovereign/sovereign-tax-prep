/**
 * Source-document views and per-box Glass-Box workpaper assembly for the Government Form workstation.
 */
import { formatUsd } from '../core/money.ts';
import type { Form1040Input } from '../federal/types.ts';
import { buildRolloverWorkpaper, type RolloverSeedRow } from './rollover.ts';
import type {
  Form1116SourceLine,
  GlassBoxWorkpaper,
  GovernmentFormBox,
  OilGasLosInput,
  SourceDocumentView,
} from './types.ts';

function measuredRows(formBox: GovernmentFormBox): RolloverSeedRow[] {
  const rows: RolloverSeedRow[] = formBox.drillDown.sources.map((source, index) => ({
    rowId: source.sourceId, label: source.label, source,
    pyCents: index === 0 ? formBox.columns.pyCents : null,
    autoFlowCents: source.contributionCents ?? 0, origin: 'auto_flow',
  }));
  const remainder = formBox.columns.autoFlowCents - rows.reduce((sum, row) => sum + row.autoFlowCents, 0);
  if (remainder) rows.push({
    rowId: formBox.boxId + '-adjustment', label: 'Other income or return adjustments',
    source: null, pyCents: null, autoFlowCents: remainder, origin: 'auto_flow',
  });
  return rows;
}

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
  if (formBox.drillDown.sources.every(s => s.contributionCents !== undefined)) return measuredRows(formBox);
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
export function workpaperForBox(input: GovernmentFormBox): GlassBoxWorkpaper | null {
  if (input.drillDown.kind !== 'workpaper' || input.drillDown.workpaperId === null) return null;
  // Schedule L uses its left column for opening balances. A linked prior return supplies PY separately.
  const formBox = input.formId === 'f1065L' || input.formId === 'f1120sL'
    ? { ...input, columns: { ...input.columns, pyCents: null } } : input;
  const autoFlowRows = autoFlowRowsForBox(formBox);
  const first = autoFlowRows[0];
  return buildRolloverWorkpaper({
    workpaperId: input.drillDown.workpaperId,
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

function reported(value: number | undefined): string {
  return value === undefined ? 'Not provided' : formatUsd(value);
}

function w2Views(input: Form1040Input): SourceDocumentView[] {
  return (input.w2s ?? []).map((w, idx) => ({
    sourceId: `w2-${String(idx)}`,
    kind: 'w2' as const,
    title: `Form W-2 — ${w.employerName}`,
    fields: [
      { label: 'Employer EIN', value: w.employerEin },
      { label: 'Box 1 Wages', value: formatUsd(w.wagesCents) },
      { label: 'Box 2 Federal withheld', value: w.federalWithholdingMissing ? 'Not provided' : formatUsd(w.federalWithheldCents) },
      { label: 'Box 3 Social Security wages', value: w.socialSecurityWagesFromBox1 ? 'Not provided. Schedule SE uses Box 1 provisionally.' : formatUsd(w.socialSecurityWagesCents) },
      { label: 'Box 5 Medicare wages', value: w.medicareWagesFromBox1 ? 'Not provided. Using Box 1 for the estimate.' : formatUsd(w.medicareWagesCents) },
      { label: 'Box 6 Medicare tax withheld', value: reported(w.medicareWithheldCents) },
      { label: 'Box 7 Social Security tips', value: reported(w.socialSecurityTipsCents) },
    ],
  }));
}

function scheduleCViews(input: Form1040Input): SourceDocumentView[] {
  return (input.scheduleC ?? []).map((row, index) => ({
    sourceId: 'schC-' + String(index),
    kind: 'manual' as const,
    title: 'Schedule C workpaper · ' + row.businessName,
    fields: [
      { label: 'Gross receipts', value: formatUsd(row.grossReceiptsCents) },
      { label: 'Returns and allowances', value: formatUsd(row.returnsAndAllowancesCents ?? 0) },
      { label: 'Cost of goods sold', value: formatUsd(row.costOfGoodsSoldCents ?? 0) },
      { label: 'Operating expenses before depreciation', value: formatUsd(row.operatingExpensesCents) },
    ],
  }));
}

function interestViews(input: Form1040Input): SourceDocumentView[] {
  return (input.forms1099Int ?? []).map((f, idx) => ({
    sourceId: `1099int-${String(idx)}`,
    kind: '1099-int' as const,
    title: `Form 1099-INT — ${f.payerName}`,
    fields: [
      incomeField('Box 1 Interest', f.taxableInterestCents), incomeField('Box 8 Tax-exempt interest', f.taxExemptInterestCents),
    ],
  }));
}

function dividendViews(input: Form1040Input): SourceDocumentView[] {
  return (input.forms1099Div ?? []).map((f, idx) => ({
    sourceId: idx === 0 ? '1099div-vanguard' : `1099div-${String(idx)}`,
    kind: '1099-div' as const,
    title: `Form 1099-DIV — ${f.payerName}`,
    fields: [
      incomeField('Box 1a Ordinary dividends', f.ordinaryDividendsCents),
      incomeField('Box 1b Qualified dividends', f.qualifiedDividendsCents),
      incomeField('Box 7 Foreign tax paid', f.foreignTaxPaidCents),
    ],
  }));
}

function incomeField(label: string, cents?: number) {
  return { label, value: formatUsd(cents ?? 0) };
}

function activityField(label: string, cents?: number, entered?: boolean) {
  return { label, value: reported(cents || entered ? cents : undefined) };
}

function k1Views(input: Form1040Input): SourceDocumentView[] {
  return (input.scheduleK1s ?? []).map((k, index) => ({
    sourceId: 'schedule-k1-' + String(index),
    kind: 'k1' as const,
    title: 'Schedule K-1 · Form ' + k.entityType + ' · ' + k.entityName,
    fields: [
      activityField('Ordinary business income or loss', k.ordinaryBusinessIncomeCents, k.ordinaryReported),
      activityField('Net rental income or loss', k.netRentalIncomeCents, k.rentalReported),
      incomeField('Taxable interest', k.interestIncomeCents),
      incomeField('Tax-exempt interest and exempt-interest dividends', k.taxExemptInterestCents),
      incomeField('Ordinary dividends', k.ordinaryDividendsCents ?? k.qualifiedDividendsCents),
      incomeField('Qualified dividends', k.qualifiedDividendsCents),
      incomeField('Net short-term gain or loss', k.shortTermGainCents),
      incomeField('Net long-term gain or loss', k.longTermGainCents),
      incomeField('Net self-employment earnings', k.selfEmploymentEarningsCents),
      incomeField('Qualified business income', k.qbiEligibleCents ?? k.ordinaryBusinessIncomeCents),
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
      { label: 'Foreign tax paid', value: formatUsd(line.foreignTaxPaidCents) },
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
      { label: 'Gross', value: formatUsd(los.grossRoyaltyOrWorkingCents) },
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
    ...scheduleCViews(input),
    ...interestViews(input),
    ...dividendViews(input),
    ...k1Views(input),
    ...form1116Views(lines),
    ...oilGasViews(oilGas),
  ];
}
