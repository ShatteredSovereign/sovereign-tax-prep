/**
 * Summarize a parsed source CSV for the preparer: counts, totals, and rejected rows.
 */
import { formatCentsAsDollars } from '../core/dollars-parse.ts';
import type { Form1099B } from '../federal/types.ts';
import type { WorkspaceActivity } from '../return-workspace/types.ts';
import type { ParsedActivityFile } from './parse.ts';
export { parseActivityCsv } from './parse.ts';
import { isSale, saleProceeds } from './import-validation.ts';

/** One imported or rejected source row shown after a CSV import. */
export interface ImportPreviewRow {
  readonly date: string;
  readonly action: string;
  readonly symbol: string;
  readonly quantity: string;
  readonly amount: string;
  readonly status: 'imported' | 'rejected';
  readonly reason: string;
}

/** Import result shown next to the brokerage workpaper. */
export interface ActivityImportSummary {
  readonly filename: string;
  readonly kind: string;
  readonly importedCount: number;
  readonly rejectedCount: number;
  readonly duplicateCount: number;
  readonly priorYearSkipped: number;
  readonly proceeds: string;
  readonly costBasis: string;
  readonly gainLoss: string;
  readonly rows: readonly ImportPreviewRow[];
  readonly rejected: readonly ImportPreviewRow[];
}

function lotGain(lot: Form1099B): number {
  return lot.proceedsCents - lot.costBasisCents + (lot.washSaleDisallowedCents ?? 0);
}

function previewActivity(row: WorkspaceActivity): ImportPreviewRow {
  const rejected = row.symbol.trim() === '' || row.date.trim() === '';
  return {
    date: row.date,
    action: row.action,
    symbol: row.symbol,
    quantity: row.quantity,
    amount: formatCentsAsDollars(row.proceedsCents),
    status: rejected ? 'rejected' : 'imported',
    reason: rejected ? 'Missing date or symbol' : '',
  };
}

function previewLot(lot: Form1099B): ImportPreviewRow {
  return {
    date: lot.dateSold,
    action: 'SALE',
    symbol: lot.ticker ?? lot.description,
    quantity: String(lot.quantity ?? ''),
    amount: formatCentsAsDollars(lot.proceedsCents),
    status: 'imported',
    reason: '',
  };
}

/** Build the import summary shown on the brokerage workpaper. */
export function summarizeActivityImport(filename: string, parsed: ParsedActivityFile): ActivityImportSummary {
  const activityRows = parsed.activity.map(previewActivity);
  const lotRows = parsed.lots.map(previewLot);
  const rows = [...activityRows, ...lotRows];
  const rejected = rows.filter((row) => row.status === 'rejected');
  const proceeds = parsed.lots.reduce((sum, lot) => sum + lot.proceedsCents, 0)
    + parsed.activity.filter((row) => isSale(row.action)).reduce((sum, row) => sum + saleProceeds(row), 0);
  const basis = parsed.lots.reduce((sum, lot) => sum + lot.costBasisCents, 0);
  const gain = parsed.lots.reduce((sum, lot) => sum + lotGain(lot), 0);
  return {
    filename,
    kind: parsed.kind,
    importedCount: rows.length - rejected.length,
    rejectedCount: rejected.length,
    duplicateCount: parsed.duplicateCount ?? 0,
    priorYearSkipped: parsed.priorYearSkipped ?? 0,
    proceeds: formatCentsAsDollars(proceeds),
    costBasis: formatCentsAsDollars(basis),
    gainLoss: formatCentsAsDollars(gain),
    rows: rows.slice(0, 40),
    rejected,
  };
}
