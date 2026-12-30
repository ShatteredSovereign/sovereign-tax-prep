/**
 * Live-formula .xlsx export for Glass-Box workpapers.
 * Reconcile live review proposals to calculated form lines, with FM-016 neutralization.
 */
import { neutralizeSpreadsheetCell } from '../core/sanitizer.ts';
import { escapeXml } from '../mef/generator.ts';
import type { ReturnWorkspace } from '../return-workspace/types.ts';
import { packSpreadsheetSheets } from '../worksheets/xlsx-export.ts';
import type { GlassBoxWorkpaper, GovernmentFormWorkstation, WorkpaperRow } from './types.ts';

const CENTS_PER_DOLLAR = 100;
const FIRST_DETAIL_ROW = 3;

type ReturnContext = Pick<ReturnWorkspace, 'live' | 'form' | 'taxYear'>;

interface ReviewContext {
  readonly heading: string;
  readonly amounts: ReadonlyMap<string, number>;
}

function liveHeading(ws: GovernmentFormWorkstation, live?: ReturnContext | null): string | null {
  if (live?.live) return `Form ${live.form} · ${String(live.taxYear)}`;
  if (!('liveReturn' in ws) || ws.liveReturn !== true) return null;
  const form = 'returnForm' in ws && typeof ws.returnForm === 'string' ? 'Form ' + ws.returnForm : 'Return';
  return `${form} · ${String(ws.taxYear)}`;
}

function reviewContext(ws: GovernmentFormWorkstation, live?: ReturnContext | null): ReviewContext | null {
  const heading = liveHeading(ws, live);
  if (!heading) return null;
  const amounts = new Map<string, number>();
  for (const box of ws.boxes) {
    const id = box.drillDown.workpaperId;
    if (id && !box.unsupported) amounts.set(id, box.columns.finalCents);
  }
  return { heading, amounts };
}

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

function wrapSheet(rows: readonly string[], audit = false): string {
  const widths = audit
    ? '<col min="1" max="3" width="30" customWidth="1"/><col min="4" max="5" width="18" customWidth="1"/>'
      + '<col min="6" max="6" width="45" customWidth="1"/><col min="7" max="8" width="16" customWidth="1"/>'
    : '<col min="1" max="1" width="46" customWidth="1"/><col min="2" max="8" width="19" customWidth="1"/>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<cols>${widths}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

function headerRows(title: string, columns: readonly string[], context: ReviewContext | null): string[] {
  const heading = context ? context.heading + ' · ' + title : title;
  const headers = columns.map((label, i) => inlineStrCell('ABCDEFGH'.charAt(i) + '2', label));
  return [`<row r="1">${inlineStrCell('A1', heading)}</row>`, `<row r="2">${headers.join('')}</row>`];
}

function overrideCell(ref: string, row: WorkpaperRow): string {
  if (row.columns.overrideCents === null) return inlineStrCell(ref, '');
  return numCell(ref, row.columns.overrideCents);
}

function pyCell(ref: string, row: WorkpaperRow): string {
  if (row.columns.pyCents === null) return inlineStrCell(ref, '');
  return numCell(ref, row.columns.pyCents);
}

function columnTotal(column: string, r: number, cents: number): string {
  const ref = column + String(r);
  if (r === FIRST_DETAIL_ROW) return numCell(ref, 0);
  return formulaCell(ref, `SUM(${column}${String(FIRST_DETAIL_ROW)}:${column}${String(r - 1)})`, cents);
}

// The return contains a line total, even if the review archived its last source.
// Never apportion that amount among the remaining or manually added rows.
function returnCells(wp: GlassBoxWorkpaper, row: string, context: ReviewContext | null): string {
  if (!context) return '';
  const returnCents = context.amounts.get(wp.workpaperId);
  if (returnCents === undefined) return inlineStrCell('G' + row, 'Unavailable');
  return numCell('G' + row, returnCents)
    + formulaCell('H' + row, `F${row}-G${row}`, wp.totals.finalCents - returnCents);
}

function renderWorkpaperSheet(wp: GlassBoxWorkpaper, context: ReviewContext | null): string {
  const totals = context ? ['Proposed', 'Return', 'Proposed − Return'] : ['Final'];
  const rows = headerRows(wp.title, ['Description', 'PY', 'Auto-Flow', 'Override', 'Delta', ...totals], context);
  let r = FIRST_DETAIL_ROW;
  const live = wp.rows.filter((row) => row.status === 'active');
  for (const row of live) {
    if (row.origin === 'prior_year') {
      rows.push(`<row r="${String(r)}">` + inlineStrCell('A' + String(r), row.label) + pyCell('B' + String(r), row) + '</row>');
      r += 1;
      continue;
    }
    rows.push(`<row r="${String(r)}">`
      + inlineStrCell(`A${String(r)}`, row.entryDate ? row.entryDate + ' · ' + row.label : row.label)
      + pyCell(`B${String(r)}`, row)
      + numCell(`C${String(r)}`, row.columns.autoFlowCents)
      + overrideCell(`D${String(r)}`, row)
      + formulaCell(`E${String(r)}`, `IF(ISNUMBER(D${String(r)}),D${String(r)},C${String(r)})-C${String(r)}`, row.columns.deltaCents)
      + formulaCell(`F${String(r)}`, `C${String(r)}+E${String(r)}`, row.columns.finalCents)
      + '</row>');
    r += 1;
  }
  rows.push(`<row r="${String(r)}">${inlineStrCell(`A${String(r)}`, 'TOTAL')}`
    + (live.some(row => row.columns.pyCents !== null) ? columnTotal('B', r, wp.totals.pyCents) : '')
    + columnTotal('C', r, wp.totals.autoFlowCents)
    + columnTotal('E', r, wp.totals.deltaCents)
    + formulaCell(`F${String(r)}`, `C${String(r)}+E${String(r)}`, wp.totals.finalCents)
    + returnCells(wp, String(r), context)
    + '</row>');
  return wrapSheet(rows);
}

function renderAuditSheet(workstation: GovernmentFormWorkstation, context: ReviewContext | null): string {
  const title = context ? 'Workpaper review proposals' : 'Override Adjustment Binder';
  const columns = ['Actor', 'Seat', 'Timestamp', 'Original', context ? 'Proposed' : 'New', 'Reason', 'Form', 'Line'];
  const rows = headerRows(title, columns, context);
  workstation.adjustments.forEach((adj, idx) => {
    const r = idx + FIRST_DETAIL_ROW;
    rows.push(`<row r="${String(r)}">${inlineStrCell(`A${String(r)}`, adj.actor)}${inlineStrCell(`B${String(r)}`, adj.seat)}`
      + `${inlineStrCell(`C${String(r)}`, adj.timestamp)}${numCell(`D${String(r)}`, adj.originalCents)}`
      + `${numCell(`E${String(r)}`, adj.newCents)}${inlineStrCell(`F${String(r)}`, adj.reasonMemo)}`
      + `${inlineStrCell(`G${String(r)}`, adj.formId)}${inlineStrCell(`H${String(r)}`, adj.line)}</row>`);
  });
  return wrapSheet(rows, true);
}

function renderHistory(ws: GovernmentFormWorkstation, context: ReviewContext | null): string {
  const rows = headerRows('Workpaper history', ['Actor', 'Seat', 'Timestamp', 'Action', 'Line', 'Detail'], context);
  const papers = new Map(ws.workpapers.map(paper => [paper.workpaperId, paper.formId + ' · ' + paper.line]));
  ws.audit.forEach((event, index) => {
    const r = String(FIRST_DETAIL_ROW + index);
    const line = papers.get(event.workpaperId) ?? event.workpaperId;
    rows.push('<row r="' + r + '">' + inlineStrCell('A' + r, event.actor) + inlineStrCell('B' + r, event.seat)
      + inlineStrCell('C' + r, event.timestamp) + inlineStrCell('D' + r, event.action)
      + inlineStrCell('E' + r, line) + inlineStrCell('F' + r, event.detail) + '</row>');
  });
  return wrapSheet(rows, true);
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
export function exportWorkpapersToXlsx(workstation: GovernmentFormWorkstation, live?: ReturnContext | null): Uint8Array {
  const used = new Set<string>();
  const context = reviewContext(workstation, live);
  const sheets = [
    { name: sheetName('Override Binder', used), xml: renderAuditSheet(workstation, context) },
    ...workstation.workpapers.map((wp) => ({ name: sheetName(wp.workpaperId, used), xml: renderWorkpaperSheet(wp, context) })),
    { name: sheetName('Workpaper history', used), xml: renderHistory(workstation, context) },
  ];
  return packSpreadsheetSheets(sheets);
}
