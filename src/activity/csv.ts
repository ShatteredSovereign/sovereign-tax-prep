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

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? '';
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (ch === ',' && !quoted) {
      cells.push(sanitizeText(current));
      current = '';
      if (cells.length > MAX_CSV_COLS) fail('INVALID_INPUT', 'CSV row has too many columns.');
      continue;
    }
    current += ch;
  }
  cells.push(sanitizeText(current));
  return cells;
}

/** Parse a CSV document. Fail closed on oversized or headerless files. */
export function parseCsvTable(text: string): CsvTable {
  if (text.length > MAX_CSV_CHARS) fail('INVALID_INPUT', 'CSV file exceeds the 800,000 character limit.');
  const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n').filter((line) => line.trim() !== '');
  if (lines.length < 2) fail('INVALID_INPUT', 'CSV file must include a header row and at least one data row.');
  if (lines.length - 1 > MAX_CSV_ROWS) fail('INVALID_INPUT', 'CSV file exceeds the 20,000 row limit.');
  const headers = splitCsvLine(lines[0] ?? '').map((h) => h.toLowerCase());
  const rows = lines.slice(1).map(splitCsvLine);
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
