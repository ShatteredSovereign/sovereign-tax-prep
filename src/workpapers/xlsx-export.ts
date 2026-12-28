/**
 * Live-formula .xlsx export for Glass-Box workpapers.
 * Columns: PY | Auto-Flow | Override | Delta | Final, with FM-016 neutralization.
 */
import { neutralizeSpreadsheetCell } from '../core/sanitizer.ts';
import { escapeXml } from '../mef/generator.ts';
import { packSpreadsheetSheets } from '../worksheets/xlsx-export.ts';
import type { GlassBoxWorkpaper, GovernmentFormWorkstation, WorkpaperRow } from './types.ts';

const CENTS_PER_DOLLAR = 100;

function centsToExcelNum(cents: number): string {
  return (cents / CENTS_PER_DOLLAR).toFixed(2);
}

function inlineStrCell(ref: string, text: string): string {
  const safe = escapeXml(neutralizeSpreadsheetCell(text));
  return `<c r="${ref}" t="inlineStr"><is><t>${safe}</t></is></c>`;
}

function numCell(ref: string, cents: number): string {
  return `<c r="${ref}"><v>${centsToExcelNum(cents)}</v></c>`;
}

function formulaCell(ref: string, formula: string, cachedCents: number): string {
  return `<c r="${ref}"><f>${escapeXml(formula)}</f><v>${centsToExcelNum(cachedCents)}</v></c>`;
}

function wrapSheet(rows: readonly string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

function overrideCell(ref: string, row: WorkpaperRow): string {
  if (row.columns.overrideCents === null) return inlineStrCell(ref, '');
  return numCell(ref, row.columns.overrideCents);
}

function pyCell(ref: string, row: WorkpaperRow): string {
  if (row.columns.pyCents === null) return inlineStrCell(ref, '');
  return numCell(ref, row.columns.pyCents);
}

function renderWorkpaperSheet(wp: GlassBoxWorkpaper): string {
  const rows: string[] = [
    `<row r="1">${inlineStrCell('A1', wp.title)}</row>`,
    `<row r="2">${inlineStrCell('A2', 'Description')}${inlineStrCell('B2', 'PY')}${inlineStrCell('C2', 'Auto-Flow')}${inlineStrCell('D2', 'Override')}${inlineStrCell('E2', 'Delta')}${inlineStrCell('F2', 'Final')}</row>`,
  ];
  let r = 3;
  const live = wp.rows.filter((row) => row.status === 'active');
  for (const row of live) {
    rows.push(`<row r="${String(r)}">`
      + inlineStrCell(`A${String(r)}`, row.label)
      + pyCell(`B${String(r)}`, row)
      + numCell(`C${String(r)}`, row.columns.autoFlowCents)
      + overrideCell(`D${String(r)}`, row)
      + formulaCell(`E${String(r)}`, `IF(ISNUMBER(D${String(r)}),D${String(r)},C${String(r)})-C${String(r)}`, row.columns.deltaCents)
      + formulaCell(`F${String(r)}`, `C${String(r)}+E${String(r)}`, row.columns.finalCents)
      + '</row>');
    r += 1;
  }
  const last = Math.max(3, r - 1);
  rows.push(`<row r="${String(r)}">${inlineStrCell(`A${String(r)}`, 'TOTAL')}`
    + formulaCell(`C${String(r)}`, `SUM(C3:C${String(last)})`, wp.totals.autoFlowCents)
    + formulaCell(`E${String(r)}`, `SUM(E3:E${String(last)})`, wp.totals.deltaCents)
    + formulaCell(`F${String(r)}`, `C${String(r)}+E${String(r)}`, wp.totals.finalCents)
    + '</row>');
  return wrapSheet(rows);
}

function renderAuditSheet(workstation: GovernmentFormWorkstation): string {
  const rows: string[] = [
    `<row r="1">${inlineStrCell('A1', 'Override Adjustment Binder')}</row>`,
    `<row r="2">${inlineStrCell('A2', 'Actor')}${inlineStrCell('B2', 'Seat')}${inlineStrCell('C2', 'Timestamp')}${inlineStrCell('D2', 'Original')}${inlineStrCell('E2', 'New')}${inlineStrCell('F2', 'Reason')}</row>`,
  ];
  workstation.adjustments.forEach((adj, idx) => {
    const r = idx + 3;
    rows.push(`<row r="${String(r)}">${inlineStrCell(`A${String(r)}`, adj.actor)}${inlineStrCell(`B${String(r)}`, adj.seat)}`
      + `${inlineStrCell(`C${String(r)}`, adj.timestamp)}${numCell(`D${String(r)}`, adj.originalCents)}`
      + `${numCell(`E${String(r)}`, adj.newCents)}${inlineStrCell(`F${String(r)}`, adj.reasonMemo)}</row>`);
  });
  return wrapSheet(rows);
}

function sheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet';
  let candidate = base;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base.slice(0, 28)}_${String(n)}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/** Export the Government Form workpaper binder to a live-formula .xlsx workbook. */
export function exportWorkpapersToXlsx(workstation: GovernmentFormWorkstation): Uint8Array {
  const used = new Set<string>();
  const sheets = [
    { name: sheetName('Override Binder', used), xml: renderAuditSheet(workstation) },
    ...workstation.workpapers.map((wp) => ({ name: sheetName(wp.workpaperId, used), xml: renderWorkpaperSheet(wp) })),
  ];
  return packSpreadsheetSheets(sheets);
}
