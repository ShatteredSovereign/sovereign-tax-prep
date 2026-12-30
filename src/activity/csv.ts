/**
 * Bounded CSV reader for brokerage, crypto, and 1099 source files (FM-009, FM-013).
 */
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';

const MAX_CSV_CHARS = 800_000;
const MAX_CSV_ROWS = 20_000;
const MAX_CSV_COLS = 40;

/** Parsed CSV table with a header row. */
export interface CsvTable {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

function pushCell(cells: string[], current: string): void {
  cells.push(sanitizeText(current));
  if (cells.length > MAX_CSV_COLS) fail('INVALID_INPUT', 'CSV row has too many columns.');
}

function quotedCell(line: string, start: number): number {
  let end = line.indexOf('"', start + 1);
  while (end >= 0 && line[end + 1] === '"') end = line.indexOf('"', end + 2);
  if (end < 0) fail('INVALID_INPUT', 'CSV field has an unclosed quote.');
  const comma = line.indexOf(',', end + 1);
  const limit = comma < 0 ? line.length : comma;
  if (line.slice(end + 1, limit).trim()) fail('INVALID_INPUT', 'Unexpected text after a quoted CSV field.');
  return limit;
}

function cellEnd(line: string, start: number): number {
  if (line[start] === '"') return quotedCell(line, start);
  const comma = line.indexOf(',', start);
  const end = comma < 0 ? line.length : comma;
  if (line.slice(start, end).includes('"')) fail('INVALID_INPUT', 'Unexpected quote in an unquoted CSV field.');
  return end;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let start = 0;
  while (start <= line.length) {
    while (line[start] === ' ' || line[start] === '\t') start++;
    const end = cellEnd(line, start);
    const raw = line.slice(start, end).trim();
    pushCell(cells, raw.startsWith('"') ? raw.slice(1, -1).replaceAll('""', '"') : raw);
    start = end + 1;
  }
  return cells;
}

/** Parse a CSV document. Fail closed on oversized or headerless files. */
export function parseCsvTable(text: string): CsvTable {
  if (text.length > MAX_CSV_CHARS) fail('INVALID_INPUT', 'CSV file exceeds the 800,000 character limit.');
  const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n').filter((line) => line.trim() !== '');
  if (lines.length < 2) fail('INVALID_INPUT', 'CSV file must include a header row and at least one data row.');
  if (lines.length - 1 > MAX_CSV_ROWS) fail('INVALID_INPUT', 'CSV file exceeds the 20,000 row limit.');
  const headers = splitCsvLine((lines[0] ?? '').trimStart()).map((h) => h.toLowerCase());
  if (headers.includes('') || new Set(headers).size !== headers.length) {
    fail('INVALID_INPUT', 'CSV column names must be nonblank and unique.');
  }
  const rows = lines.slice(1).map(splitCsvLine);
  const bad = rows.findIndex((row) => row.length !== headers.length);
  if (bad >= 0) fail('INVALID_INPUT', `CSV data row ${String(bad + 1)} has the wrong number of columns. Check missing fields or commas.`);
  return { headers, rows };
}

/** Read a named column. Missing columns fail closed. */
export function csvCell(table: CsvTable, row: readonly string[], name: string): string {
  const idx = table.headers.indexOf(name.toLowerCase());
  if (idx < 0) fail('INVALID_INPUT', `CSV is missing required column "${name}".`);
  return row[idx] ?? '';
}

/** True when every listed header is present. */
export function csvHasHeaders(table: CsvTable, names: readonly string[]): boolean {
  return names.every((name) => table.headers.includes(name.toLowerCase()));
}
