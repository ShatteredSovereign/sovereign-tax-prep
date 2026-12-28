/**
 * Zero-dependency OOXML .xlsx Calculation Workbook Exporter.
 * Produces a valid Excel workbook with:
 * - Sheet 1: "Override Audit" summary tab with live SUM() formula totals
 * - Sheets 2..N: One tab per CalculationWorksheet with live Excel <f> formulas
 *   (SUM, MAX, MIN, IF, ISNUMBER), Computed / Override / Final Return Total columns,
 *   and FM-016 formula injection neutralization on all text cells.
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { fail } from '../core/errors.ts';
import { neutralizeSpreadsheetCell } from '../core/sanitizer.ts';
import { escapeXml } from '../mef/generator.ts';
import type { CalculationWorksheet, OverrideReport, WorksheetBundle } from './types.ts';

const ZIP_LOCAL_SIG = 0x04034b50;
const ZIP_CENTRAL_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_VERSION_20 = 20;
const ZIP_LOCAL_HEADER_BYTES = 30;
const ZIP_CENTRAL_HEADER_BYTES = 46;
const ZIP_EOCD_BYTES = 22;
const LOFF_METHOD = 8;
const LOFF_CRC = 14;
const LOFF_COMP = 18;
const LOFF_RAW = 22;
const LOFF_NAME = 26;
const LOFF_EXTRA = 28;
const COFF_METHOD = 10;
const COFF_CRC = 16;
const COFF_COMP = 20;
const COFF_RAW = 24;
const COFF_NAME = 28;
const COFF_OFFSET = 42;
const EOCD_ENTRIES_DISK = 8;
const EOCD_ENTRIES_TOTAL = 10;
const EOCD_CENTRAL_SIZE = 12;
const EOCD_CENTRAL_OFFSET = 16;
const DEFLATE_METHOD = 8;
const CRC_TABLE_SIZE = 256;
const CRC_BITS = 8;
const CRC_POLY = 0xedb88320;
const CRC_INIT = 0xffffffff;
const BYTE_MASK = 0xff;
const CENTS_PER_DOLLAR = 100;
const MAX_SHEET_NAME_LEN = 31;
const AUDIT_FIRST_DATA_ROW = 5;
const CALC_FIRST_DATA_ROW = 7;
const INVALID_SHEET_CHARS = /[\\/?*[\]:]/g;

interface ZipEntry {
  readonly name: string;
  readonly data: Buffer;
}

const CRC32_TABLE = buildCrc32Table();

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(CRC_TABLE_SIZE);
  for (let i = 0; i < CRC_TABLE_SIZE; i += 1) {
    let c = i;
    for (let k = 0; k < CRC_BITS; k += 1) {
      c = (c & 1) !== 0 ? (CRC_POLY ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
}

function crc32(buf: Buffer): number {
  let c = CRC_INIT;
  for (const byte of buf) {
    const idx = (c ^ byte) & BYTE_MASK;
    c = (CRC32_TABLE[idx] ?? 0) ^ (c >>> CRC_BITS);
  }
  return (c ^ CRC_INIT) >>> 0;
}

function buildLocalHeader(nameBuf: Buffer, crc: number, compLen: number, rawLen: number): Buffer {
  const local = Buffer.alloc(ZIP_LOCAL_HEADER_BYTES + nameBuf.length);
  local.writeUInt32LE(ZIP_LOCAL_SIG, 0);
  local.writeUInt16LE(ZIP_VERSION_20, 4);
  local.writeUInt16LE(DEFLATE_METHOD, LOFF_METHOD);
  local.writeUInt32LE(crc, LOFF_CRC);
  local.writeUInt32LE(compLen, LOFF_COMP);
  local.writeUInt32LE(rawLen, LOFF_RAW);
  local.writeUInt16LE(nameBuf.length, LOFF_NAME);
  nameBuf.copy(local, ZIP_LOCAL_HEADER_BYTES);
  return local;
}

function buildCentralHeader(
  nameBuf: Buffer,
  meta: { crc: number; compLen: number; rawLen: number; offset: number },
): Buffer {
  const central = Buffer.alloc(ZIP_CENTRAL_HEADER_BYTES + nameBuf.length);
  central.writeUInt32LE(ZIP_CENTRAL_SIG, 0);
  central.writeUInt16LE(ZIP_VERSION_20, 4);
  central.writeUInt16LE(ZIP_VERSION_20, 6);
  central.writeUInt16LE(DEFLATE_METHOD, COFF_METHOD);
  central.writeUInt32LE(meta.crc, COFF_CRC);
  central.writeUInt32LE(meta.compLen, COFF_COMP);
  central.writeUInt32LE(meta.rawLen, COFF_RAW);
  central.writeUInt16LE(nameBuf.length, COFF_NAME);
  central.writeUInt32LE(meta.offset, COFF_OFFSET);
  nameBuf.copy(central, ZIP_CENTRAL_HEADER_BYTES);
  return central;
}

function buildZipArchive(entries: readonly ZipEntry[]): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = deflateRawSync(entry.data);
    const crc = crc32(entry.data);
    const local = buildLocalHeader(nameBuf, crc, compressed.length, entry.data.length);
    const central = buildCentralHeader(nameBuf, { crc, compLen: compressed.length, rawLen: entry.data.length, offset });
    localParts.push(local, compressed);
    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(ZIP_EOCD_BYTES);
  eocd.writeUInt32LE(ZIP_EOCD_SIG, 0);
  eocd.writeUInt16LE(entries.length, EOCD_ENTRIES_DISK);
  eocd.writeUInt16LE(entries.length, EOCD_ENTRIES_TOTAL);
  eocd.writeUInt32LE(centralBuf.length, EOCD_CENTRAL_SIZE);
  eocd.writeUInt32LE(offset, EOCD_CENTRAL_OFFSET);
  return new Uint8Array(Buffer.concat([...localParts, centralBuf, eocd]));
}

function centsToExcelNum(cents: number): string {
  return (cents / CENTS_PER_DOLLAR).toFixed(2);
}

function inlineStrCell(ref: string, text: string, styleId = 0): string {
  const safe = escapeXml(neutralizeSpreadsheetCell(text));
  return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t>${safe}</t></is></c>`;
}

function numCell(ref: string, cents: number, styleId = 2): string {
  return `<c r="${ref}" s="${styleId}"><v>${centsToExcelNum(cents)}</v></c>`;
}

function formulaCell(ref: string, formula: string, cachedCents: number, styleId = 2): string {
  return `<c r="${ref}" s="${styleId}"><f>${escapeXml(formula)}</f><v>${centsToExcelNum(cachedCents)}</v></c>`;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(INVALID_SHEET_CHARS, '_').trim().slice(0, MAX_SHEET_NAME_LEN) || 'Sheet';
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = `_${suffix}`;
    candidate = `${base.slice(0, MAX_SHEET_NAME_LEN - tag.length)}${tag}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function renderAuditEntryRow(e: OverrideReport['entries'][number], rowIdx: number): string {
  const style = e.active ? 3 : 2;
  const reasonText = e.ircCitation ? `${e.reason} [${e.ircCitation}]` : e.reason;
  return `<row r="${rowIdx}">`
    + inlineStrCell(`A${rowIdx}`, e.formName) + inlineStrCell(`B${rowIdx}`, e.lineNumber) + inlineStrCell(`C${rowIdx}`, e.lineLabel)
    + numCell(`D${rowIdx}`, e.computedTotalCents) + numCell(`E${rowIdx}`, e.overrideValueCents, style)
    + formulaCell(`F${rowIdx}`, `E${rowIdx}-D${rowIdx}`, e.deltaCents, style)
    + inlineStrCell(`G${rowIdx}`, reasonText) + inlineStrCell(`H${rowIdx}`, e.preparer) + inlineStrCell(`I${rowIdx}`, e.preparerRole)
    + inlineStrCell(`J${rowIdx}`, e.workstation) + inlineStrCell(`K${rowIdx}`, e.timestamp) + inlineStrCell(`L${rowIdx}`, e.reviewStatus)
    + '</row>';
}

function renderAuditTotalRow(report: OverrideReport, rowIdx: number): string {
  const lastData = Math.max(AUDIT_FIRST_DATA_ROW, rowIdx - 1);
  const sumComp = report.entries.reduce((acc, e) => acc + e.computedTotalCents, 0);
  const sumOvr = report.entries.reduce((acc, e) => acc + e.overrideValueCents, 0);
  const sumDelta = report.entries.reduce((acc, e) => acc + e.deltaCents, 0);
  const f = (col: string): string => (report.entries.length > 0 ? `SUM(${col}5:${col}${lastData})` : '0');
  return `<row r="${rowIdx}">${inlineStrCell(`A${rowIdx}`, 'TOTALS', 1)}`
    + formulaCell(`D${rowIdx}`, f('D'), sumComp)
    + formulaCell(`E${rowIdx}`, f('E'), sumOvr)
    + formulaCell(`F${rowIdx}`, f('F'), sumDelta) + '</row>';
}

function renderOverrideAuditSheet(report: OverrideReport): string {
  const headers = ['Form', 'Line', 'Description', 'Computed ($)', 'Override ($)', 'Delta ($)', 'Reason / IRC Citation', 'Preparer', 'Role', 'Workstation', 'Timestamp', 'Partner Review Status'];
  const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
  const rows: string[] = [
    `<row r="1">${inlineStrCell('A1', 'Sovereign Tax Prep — Partner Override Audit Report', 1)}</row>`,
    `<row r="2">${inlineStrCell('A2', `Generated: ${report.generatedAt} | Active Overrides: ${report.activeOverrides} | Pending Partner Review: ${report.pendingPartnerReviewCount}`, 0)}</row>`,
    `<row r="4">${headers.map((h, i) => inlineStrCell(`${cols[i] ?? 'A'}4`, h, 1)).join('')}</row>`,
    ...report.entries.map((e, i) => renderAuditEntryRow(e, AUDIT_FIRST_DATA_ROW + i)),
    renderAuditTotalRow(report, AUDIT_FIRST_DATA_ROW + report.entries.length),
  ];
  return wrapWorksheetXml(rows);
}

function renderSheetTotalsRows(ws: CalculationWorksheet, totalRow: number): readonly string[] {
  const lastInputRow = Math.max(CALC_FIRST_DATA_ROW, totalRow - 1);
  const totalFormula = ws.totalExcelFormula ?? `SUM(E7:E${lastInputRow})`;
  const ovrCell = ws.override ? numCell(`F${totalRow}`, ws.override.valueCents, 3) : inlineStrCell(`F${totalRow}`, '');
  const finalStyle = ws.override ? 3 : 2;
  const deltaRow = totalRow + 1;
  return [
    `<row r="${totalRow}">`
      + inlineStrCell(`A${totalRow}`, 'TOTAL', 1) + inlineStrCell(`B${totalRow}`, `${ws.formName} Line ${ws.lineNumber} Total`, 1)
      + inlineStrCell(`C${totalRow}`, ws.ircCitation) + inlineStrCell(`D${totalRow}`, `=${totalFormula}`)
      + formulaCell(`E${totalRow}`, totalFormula, ws.computedTotalCents) + ovrCell
      + formulaCell(`G${totalRow}`, `IF(ISNUMBER(F${totalRow}),F${totalRow},E${totalRow})`, ws.finalReturnTotalCents, finalStyle) + '</row>',
    `<row r="${deltaRow}">`
      + inlineStrCell(`A${deltaRow}`, 'DELTA', 1) + inlineStrCell(`B${deltaRow}`, 'Override Variance (Final - Computed)')
      + formulaCell(`G${deltaRow}`, `G${totalRow}-E${totalRow}`, ws.finalReturnTotalCents - ws.computedTotalCents, finalStyle) + '</row>',
  ];
}

function renderCalculationSheet(ws: CalculationWorksheet): string {
  const statusBanner = ws.override
    ? `GOVERNED OVERRIDE ACTIVE (${ws.override.reviewStatus}) by ${ws.override.preparer}: ${ws.override.reason}`
    : 'Deterministic Computed Total (No Override)';
  const rows: string[] = [
    `<row r="1">${inlineStrCell('A1', `${ws.formName} Line ${ws.lineNumber} — ${ws.lineLabel}`, 1)}</row>`,
    `<row r="2">${inlineStrCell('A2', `Worksheet ID: ${ws.worksheetId} | Citation: ${ws.ircCitation}`)}</row>`,
    `<row r="3">${inlineStrCell('A3', statusBanner)}</row>`,
    `<row r="6">${[inlineStrCell('A6', 'Row', 1), inlineStrCell('B6', 'Description', 1), inlineStrCell('C6', 'Source Ref', 1), inlineStrCell('D6', 'Formula', 1), inlineStrCell('E6', 'Computed ($)', 1), inlineStrCell('F6', 'Override ($)', 1), inlineStrCell('G6', 'Final Return Total ($)', 1)].join('')}</row>`,
  ];
  let r = CALC_FIRST_DATA_ROW;
  for (const row of ws.rows) {
    rows.push(`<row r="${r}">`
      + inlineStrCell(`A${r}`, row.rowId) + inlineStrCell(`B${r}`, row.label) + inlineStrCell(`C${r}`, row.sourceRef.label)
      + inlineStrCell(`D${r}`, row.formula) + numCell(`E${r}`, row.computedCents) + inlineStrCell(`F${r}`, '')
      + formulaCell(`G${r}`, `E${r}`, row.computedCents) + '</row>');
    r += 1;
  }
  rows.push(...renderSheetTotalsRows(ws, r));
  return wrapWorksheetXml(rows);
}

function wrapWorksheetXml(rows: readonly string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="$#,##0.00;($#,##0.00);&quot;-&quot;"/></numFmts>
  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF3CD"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

/** Pack named worksheet XML parts into a live OOXML .xlsx workbook. */
export function packSpreadsheetSheets(sheets: readonly { readonly name: string; readonly xml: string }[]): Uint8Array {
  const overridesXml = sheets.map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overridesXml}</Types>`;
  const sheetsXml = sheets.map((s, idx) => `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`).join('');
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetsXml}</sheets></workbook>`;
  const wbRels = sheets.map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`).join('');
  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${wbRels}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(ROOT_RELS_XML, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(wbRelsXml, 'utf8') },
    { name: 'xl/styles.xml', data: Buffer.from(STYLES_XML, 'utf8') },
    ...sheets.map((s, idx) => ({ name: `xl/worksheets/sheet${idx + 1}.xml`, data: Buffer.from(s.xml, 'utf8') })),
  ];
  return buildZipArchive(entries);
}

/** Export a WorksheetBundle to a live-formula OOXML .xlsx workbook byte buffer. */
export function exportWorksheetsToXlsx(bundle: WorksheetBundle): Uint8Array {
  const usedNames = new Set<string>();
  const sheets = [
    { name: sanitizeSheetName('Override Audit', usedNames), xml: renderOverrideAuditSheet(bundle.overrideReport) },
    ...bundle.worksheets.map((ws) => ({ name: sanitizeSheetName(ws.worksheetId.replace(/:/g, '_'), usedNames), xml: renderCalculationSheet(ws) })),
  ];
  return packSpreadsheetSheets(sheets);
}

/** Parse and extract all XML parts from an exported .xlsx archive (for verification). */
export function readXlsxArchiveEntries(xlsxBytes: Uint8Array): ReadonlyMap<string, string> {
  const buf = Buffer.from(xlsxBytes);
  const out = new Map<string, string>();
  let pos = 0;
  while (pos + ZIP_LOCAL_HEADER_BYTES <= buf.length && buf.readUInt32LE(pos) === ZIP_LOCAL_SIG) {
    const method = buf.readUInt16LE(pos + LOFF_METHOD);
    const compSize = buf.readUInt32LE(pos + LOFF_COMP);
    const nameLen = buf.readUInt16LE(pos + LOFF_NAME);
    const extraLen = buf.readUInt16LE(pos + LOFF_EXTRA);
    const name = buf.subarray(pos + ZIP_LOCAL_HEADER_BYTES, pos + ZIP_LOCAL_HEADER_BYTES + nameLen).toString('utf8');
    const dataStart = pos + ZIP_LOCAL_HEADER_BYTES + nameLen + extraLen;
    const compSlice = buf.subarray(dataStart, dataStart + compSize);
    if (method !== DEFLATE_METHOD && method !== 0) {
      fail('INVALID_INPUT', `Unsupported ZIP compression method ${method} in .xlsx archive`);
    }
    const plain = method === DEFLATE_METHOD ? inflateRawSync(compSlice) : compSlice;
    out.set(name, plain.toString('utf8'));
    pos = dataStart + compSize;
  }
  return out;
}
