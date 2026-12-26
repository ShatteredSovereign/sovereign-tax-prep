/**
 * Printable layout for compliance documents: clean plain text, print-ready HTML, and a zero-dependency
 * US Letter PDF. Rev. Proc. 2013-14 section 5.02: Letter (8.5 x 11 in) or larger, all text >= 12 pt and
 * <= 12 characters per inch. PDF uses 12-pt Courier (10 cpi) with 0.75 in margins.
 * Section 5.03 (electronic): consent text >= app body size, sufficient contrast, printer-friendly.
 */
import { fail } from '../../core/errors.ts';

/** PDF body font size in points (minimum 12). */
export const PDF_FONT_SIZE_PT = 12;
/** US Letter width/height in points. */
export const PDF_PAGE_WIDTH_PT = 612;
/** US Letter height in points. */
export const PDF_PAGE_HEIGHT_PT = 792;
const PDF_MARGIN_PT = 54;
const COURIER_CHAR_WIDTH_PT = PDF_FONT_SIZE_PT * 0.6;
const PDF_LINE_HEIGHT_PT = 15;
const PDF_MAX_COLS = Math.floor((PDF_PAGE_WIDTH_PT - 2 * PDF_MARGIN_PT) / COURIER_CHAR_WIDTH_PT);
const PDF_MAX_LINES = Math.floor((PDF_PAGE_HEIGHT_PT - 2 * PDF_MARGIN_PT) / PDF_LINE_HEIGHT_PT);

interface Span { readonly text: string; readonly bold: boolean }
type Align = 'left' | 'center';
interface Line { readonly spans: readonly Span[]; readonly align: Align; readonly blank: boolean }

/** Parse inline **bold** markers into spans. */
function parseSpans(text: string): Span[] {
  const spans: Span[] = [];
  const parts = text.split('**');
  parts.forEach((part, i) => {
    if (part.length > 0) spans.push({ text: part, bold: i % 2 === 1 });
  });
  return spans;
}

function visibleLength(spans: readonly Span[]): number {
  return spans.reduce((n, s) => n + s.text.length, 0);
}

/** Convert canonical Markdown into logical lines (headings centered + bold, rules dropped). */
function toLines(markdown: string): Line[] {
  const out: Line[] = [];
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (/^-{3,}$/.test(line.trim())) continue;
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      out.push({ spans: [{ text: (heading[2] ?? '').replace(/\*\*/g, ''), bold: true }], align: 'left', blank: false });
      continue;
    }
    const spans = parseSpans(line);
    out.push({ spans, align: 'left', blank: visibleLength(spans) === 0 });
  }
  return out;
}

/** Clean printable plain text (Markdown markers removed). */
export function renderPlainText(markdown: string): string {
  return toLines(markdown)
    .map((l) => l.spans.map((s) => s.text).join(''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}

function escapeHtmlText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function spansToHtml(spans: readonly Span[]): string {
  return spans.map((s) => (s.bold ? '<strong>' + escapeHtmlText(s.text) + '</strong>' : escapeHtmlText(s.text))).join('');
}

/** Options for HTML rendering. */
export interface HtmlOptions {
  readonly title: string;
  /** Consent documents get signing controls and the section 5.03 electronic display rules. */
  readonly consent: boolean;
  readonly electronic: boolean;
  readonly signerLabels: readonly string[];
}

const BASE_CSS = [
  ':root { --body-font-size: 16px; }',
  'body { margin: 0; background: #ffffff; color: #000000; font-family: "Courier New", Courier, monospace; font-size: var(--body-font-size); line-height: 1.45; }',
  'main { max-width: 7in; margin: 0 auto; padding: 0.75in; }',
  'p { margin: 0 0 0.6em 0; } p.blank { margin: 0; height: 0.6em; }',
  'h3 { font-size: 1em; margin: 1em 0 0.5em 0; }',
  '.doc-title { text-align: center; }',
  '@page { size: letter; margin: 0.75in; }',
  '@media print { body { font-size: 12pt; } main { padding: 0; max-width: none; } .no-print { display: none; } }',
].join('\n');

const CONSENT_CSS = [
  '.consent-text { font-size: max(12pt, var(--body-font-size)); color: #000000; background: #ffffff; }',
  '.sign-controls fieldset { border: 1px solid #000; margin: 1em 0; padding: 0.75em; }',
  '.sign-controls input[type=text] { font-size: inherit; border: none; border-bottom: 1px solid #000; min-width: 18em; }',
  '.sign-controls label { display: block; margin: 0.4em 0; }',
].join('\n');

function htmlLine(line: string, first: boolean): string | undefined {
  if (/^-{3,}$/.test(line.trim())) return undefined;
  const heading = /^#{1,6}\s+(.*)$/.exec(line);
  if (heading) return '<h3>' + spansToHtml(parseSpans(heading[1] ?? '')) + '</h3>';
  if (line.trim().length === 0) return '<p class="blank"></p>';
  const cls = first ? ' class="doc-title"' : '';
  return '<p' + cls + '>' + spansToHtml(parseSpans(line)) + '</p>';
}

function bodyHtml(markdown: string): string {
  const out: string[] = [];
  let seenContent = false;
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const rendered = htmlLine(raw.replace(/\s+$/, ''), !seenContent);
    if (rendered === undefined) continue;
    if (rendered.startsWith('<p') && !rendered.includes('class="blank"')) seenContent = true;
    out.push(rendered);
  }
  return out.join('\n');
}

function signingControls(opts: HtmlOptions): string {
  if (!opts.consent) return '';
  const boxes = opts.signerLabels.map((label, i) => [
    '<fieldset><legend>' + escapeHtmlText(label) + '</legend>',
    '<label><input type="checkbox" name="affirm-' + String(i) + '" /> I affirmatively consent to the disclosure or use described above.</label>',
    opts.electronic
      ? '<label>Type your full name or assigned PIN to sign: <input type="text" name="signature-' + String(i) + '" autocomplete="off" value="" /></label>'
      : '<p>Sign by hand on the printed copy.</p>',
    '<label>Date (entered by signer): <input type="text" name="date-' + String(i) + '" autocomplete="off" value="" placeholder="YYYY-MM-DD" /></label>',
    '</fieldset>',
  ].join('\n')).join('\n');
  return [
    '<section class="sign-controls no-print" aria-label="Signature">',
    boxes,
    '<button type="button" onclick="window.print()">Print</button> <button type="button" id="saveConsentBtn">Save a copy</button>',
    '</section>',
  ].join('\n');
}

/** Render canonical Markdown as a standalone, printer-friendly HTML document. */
export function renderHtml(markdown: string, opts: HtmlOptions): string {
  const consentClass = opts.consent ? ' consent-text' : '';
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />',
    '<title>' + escapeHtmlText(opts.title) + '</title>',
    '<style>' + BASE_CSS + (opts.consent ? '\n' + CONSENT_CSS : '') + '</style></head>',
    '<body><main class="document' + consentClass + '">',
    bodyHtml(markdown),
    signingControls(opts),
    '</main></body></html>',
    '',
  ].join('\n');
}

/** Windows-1252 code points for characters outside Latin-1 that appear in templates. */
const CP1252: ReadonlyMap<string, number> = new Map([
  ['\u2018', 0x91], ['\u2019', 0x92], ['\u201c', 0x93], ['\u201d', 0x94], ['\u2022', 0x95],
  ['\u2013', 0x96], ['\u2014', 0x97], ['\u2026', 0x85],
]);

function encodePdfChar(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0x3f;
  if (cp >= 0x20 && cp <= 0x7e) return cp;
  if (cp >= 0xa0 && cp <= 0xff) return cp;
  const mapped = CP1252.get(ch);
  if (mapped !== undefined) return mapped;
  fail('INVALID_INPUT', 'Character U+' + cp.toString(16).toUpperCase().padStart(4, '0') + ' cannot be printed in the PDF font');
}

function pdfLiteral(text: string): string {
  let out = '';
  for (const ch of text) {
    const b = encodePdfChar(ch);
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += '\\';
    out += b <= 0x7e && b >= 0x20 ? String.fromCharCode(b) : '\\' + b.toString(8).padStart(3, '0');
  }
  return out;
}

interface Piece { text: string; bold: boolean }

/** Wrap one logical line into visual lines of at most PDF_MAX_COLS characters, preserving bold spans. */
interface WrapState { readonly rows: Piece[][]; col: number }

function placeWord(st: WrapState, word: string, bold: boolean): void {
  if (word.length === 0) return;
  if (st.col + word.length > PDF_MAX_COLS && st.col > 0) {
    st.rows.push([]);
    st.col = 0;
    if (/^ +$/.test(word)) return;
  }
  appendWord(st.rows, word, bold);
  st.col += word.length;
}

function wrapLine(line: Line): Piece[][] {
  const st: WrapState = { rows: [[]], col: 0 };
  if (line.blank) return st.rows;
  for (const span of line.spans) {
    for (const word of span.text.split(/( +)/)) placeWord(st, word, span.bold);
  }
  return st.rows;
}

function appendWord(rows: Piece[][], word: string, bold: boolean): void {
  let rest = word;
  while (rest.length > PDF_MAX_COLS) {
    (rows[rows.length - 1] ?? []).push({ text: rest.slice(0, PDF_MAX_COLS), bold });
    rows.push([]);
    rest = rest.slice(PDF_MAX_COLS);
  }
  if (rest.length > 0) (rows[rows.length - 1] ?? []).push({ text: rest, bold });
}

function rowStream(row: readonly Piece[], y: number): string {
  const x = PDF_MARGIN_PT;
  let s = '';
  let cx = x;
  for (const p of row) {
    const font = p.bold ? '/F2' : '/F1';
    s += 'BT ' + font + ' ' + String(PDF_FONT_SIZE_PT) + ' Tf ' + cx.toFixed(2) + ' ' + y.toFixed(2) + ' Td (' + pdfLiteral(p.text) + ') Tj ET\n';
    cx += p.text.length * COURIER_CHAR_WIDTH_PT;
  }
  return s;
}

function trimBlankRows(rows: Piece[][]): void {
  const isBlank = (r: Piece[] | undefined): boolean => (r ?? []).length === 0;
  while (rows.length > 0 && isBlank(rows.at(-1))) rows.pop();
  while (rows.length > 0 && isBlank(rows[0])) rows.shift();
}

function paginate(markdown: string): string[] {
  const rows: Piece[][] = [];
  for (const line of toLines(markdown)) rows.push(...wrapLine(line));
  trimBlankRows(rows);
  const pages: string[] = [];
  for (let i = 0; i < rows.length; i += PDF_MAX_LINES) {
    let stream = '';
    rows.slice(i, i + PDF_MAX_LINES).forEach((row, j) => {
      const y = PDF_PAGE_HEIGHT_PT - PDF_MARGIN_PT - PDF_FONT_SIZE_PT - j * PDF_LINE_HEIGHT_PT;
      stream += rowStream(row, y);
    });
    pages.push(stream);
  }
  return pages.length > 0 ? pages : [''];
}

function latin1Bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** Render canonical Markdown as a deterministic US Letter PDF (12-pt Courier, 0.75 in margins). */
export function renderPdf(markdown: string): Uint8Array {
  const streams = paginate(markdown);
  const objects: string[] = [];
  const pageIds = streams.map((_, i) => 5 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = '<< /Type /Pages /Kids [' + pageIds.map((id) => String(id) + ' 0 R').join(' ') + '] /Count ' + String(streams.length) + ' >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>';
  streams.forEach((stream, i) => {
    const pid = 5 + i * 2;
    objects[pid] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + String(pid + 1) + ' 0 R >>';
    objects[pid + 1] = '<< /Length ' + String(stream.length) + ' >>\nstream\n' + stream + 'endstream';
  });
  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = pdf.length;
    pdf += String(id) + ' 0 obj\n' + (objects[id] ?? '') + '\nendobj\n';
  }
  const xref = pdf.length;
  pdf += 'xref\n0 ' + String(objects.length) + '\n0000000000 65535 f \n';
  for (let id = 1; id < objects.length; id += 1) pdf += String(offsets[id] ?? 0).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + String(objects.length) + ' /Root 1 0 R >>\nstartxref\n' + String(xref) + '\n%%EOF\n';
  return latin1Bytes(pdf);
}
