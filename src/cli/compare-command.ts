/**
 * CLI: stax compare <prior.json> <current.json> [--json]
 * Line-by-line prior-year vs current-year comparison of computed returns.
 */
import { fail } from '../core/errors.ts';
import { formatUsd, type Cents } from '../core/money.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { computeForm1065, computeForm1120, computeForm1120S, type BusinessIncomeInput } from '../federal/business.ts';
import type { Form1040Input } from '../federal/types.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';

const COMPARE_USAGE = 'Usage: stax compare <prior.json> <current.json> [--json]';
const NOTABLE_DELTA_CENTS = 100_000;
const NOTABLE_VARIANCE_BPS = 1_000;
const BPS_SCALE = 10_000;

/** One compared numeric line. */
export interface ReturnCompareRow {
  readonly line: string;
  readonly priorCents: Cents;
  readonly currentCents: Cents;
  readonly deltaCents: Cents;
  readonly deltaBps: number | null;
  readonly notable: boolean;
  readonly flags: readonly string[];
}

/** Full compare result. */
export interface ReturnCompareResult {
  readonly priorForm: string;
  readonly currentForm: string;
  readonly rows: readonly ReturnCompareRow[];
  readonly notableCount: number;
}

/** JSON object accepted by `stax compare`. */
export interface CompareJsonDocument {
  readonly form?: string;
  readonly taxYear?: number;
  readonly agiCents?: number;
  readonly totalTaxCents?: number;
  readonly ordinaryBusinessIncomeCents?: number;
  readonly entityName?: string;
  readonly ein?: string;
  readonly grossReceiptsCents?: number;
  readonly taxpayer?: Form1040Input['taxpayer'];
  readonly filingStatus?: Form1040Input['filingStatus'];
  readonly filingMode?: Form1040Input['filingMode'];
  readonly federal?: CompareJsonDocument;
  readonly wagesCents?: number;
}

function loadJson(filePath: string): CompareJsonDocument {
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    fail('INVALID_INPUT', `Input file is not valid JSON: ${filePath}`);
  }
  assertSafeJsonObject(parsed);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('INVALID_INPUT', `Compare input must be a JSON object: ${filePath}`);
  }
  return parsed;
}

function isRecord(value: unknown): value is CompareJsonDocument {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function looksLike1040Result(doc: CompareJsonDocument): boolean {
  return typeof doc.agiCents === 'number' && typeof doc.totalTaxCents === 'number';
}

function looksLikeBusinessResult(doc: CompareJsonDocument): boolean {
  return typeof doc.form === 'string' && typeof doc.ordinaryBusinessIncomeCents === 'number';
}

function asRecord(value: object): CompareJsonDocument {
  return value;
}

function looksLikeBusinessInput(doc: CompareJsonDocument): boolean {
  return typeof doc.taxYear === 'number'
    && typeof doc.entityName === 'string'
    && typeof doc.grossReceiptsCents === 'number';
}

function asBusinessInput(doc: CompareJsonDocument): BusinessIncomeInput {
  if (!looksLikeBusinessInput(doc) || doc.taxYear === undefined || doc.entityName === undefined || doc.grossReceiptsCents === undefined) {
    fail('INVALID_INPUT', 'Business compare input requires taxYear, entityName, and grossReceiptsCents');
  }
  return {
    ...(doc as BusinessIncomeInput),
    taxYear: doc.taxYear as BusinessIncomeInput['taxYear'],
    entityName: doc.entityName,
    ein: doc.ein ?? '',
    grossReceiptsCents: doc.grossReceiptsCents,
  };
}

function asForm1040Input(doc: CompareJsonDocument): Form1040Input {
  return doc as Form1040Input;
}

function computeBusinessInput(doc: CompareJsonDocument): CompareJsonDocument | null {
  if (!looksLikeBusinessInput(doc)) return null;
  const form = doc.form ?? '';
  const business = asBusinessInput(doc);
  if (form === '1120-S' || form === '1120S') return asRecord(computeForm1120S(business));
  if (form === '1065') return asRecord(computeForm1065(business));
  if (form === '1120') return asRecord(computeForm1120(business));
  return asRecord(computeForm1120S(business));
}

function computeIfInput(doc: CompareJsonDocument): CompareJsonDocument {
  if (looksLike1040Result(doc) || looksLikeBusinessResult(doc)) return doc;
  if (doc.federal !== undefined && looksLike1040Result(doc.federal)) return doc.federal;
  if (doc.taxpayer !== undefined) return asRecord(computeForm1040(asForm1040Input(doc)));
  const computed = computeBusinessInput(doc);
  if (computed !== null) return computed;
  fail('INVALID_INPUT', 'Compare input must be a computed return or a computable 1040 / 1120-S / 1065 / 1120 document');
}

function formLabel(doc: CompareJsonDocument): string {
  if (typeof doc.form === 'string') return doc.form;
  if (looksLike1040Result(doc)) return '1040';
  return 'unknown';
}

function collectNumericLines(value: unknown, prefix: string, out: Map<string, Cents>): void {
  if (typeof value === 'number' && Number.isSafeInteger(value) && prefix.endsWith('Cents')) {
    out.set(prefix, value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => { collectNumericLines(item, `${prefix}[${String(i)}]`, out); });
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const next = prefix === '' ? key : `${prefix}.${key}`;
    collectNumericLines(child, next, out);
  }
}

function varianceBps(prior: Cents, current: Cents): number | null {
  if (prior === 0) return null;
  return Math.round(((current - prior) * BPS_SCALE) / Math.abs(prior));
}

function signChange(prior: Cents, current: Cents): boolean {
  return prior !== 0 && current !== 0 && Math.sign(prior) !== Math.sign(current);
}

function pushFlag(flags: string[], condition: boolean, flag: string): void {
  if (condition) flags.push(flag);
}

function flagsFor(prior: Cents, current: Cents, delta: Cents, bps: number | null): string[] {
  const flags: string[] = [];
  pushFlag(flags, prior === 0 && current !== 0, 'NEW_LINE');
  pushFlag(flags, prior !== 0 && current === 0, 'LINE_ZEROED');
  pushFlag(flags, signChange(prior, current), 'SIGN_CHANGE');
  pushFlag(flags, Math.abs(delta) >= NOTABLE_DELTA_CENTS, 'DOLLAR_VARIANCE');
  pushFlag(flags, bps !== null && Math.abs(bps) >= NOTABLE_VARIANCE_BPS, 'PERCENT_VARIANCE');
  return flags;
}

function compareMaps(prior: Map<string, Cents>, current: Map<string, Cents>): ReturnCompareRow[] {
  const keys = [...new Set([...prior.keys(), ...current.keys()])].sort();
  return keys.map((line) => {
    const priorCents = prior.get(line) ?? 0;
    const currentCents = current.get(line) ?? 0;
    const deltaCents = currentCents - priorCents;
    const deltaBps = varianceBps(priorCents, currentCents);
    const flags = flagsFor(priorCents, currentCents, deltaCents, deltaBps);
    return { line, priorCents, currentCents, deltaCents, deltaBps, notable: flags.length > 0, flags };
  });
}

/** Compare two computed (or computable) returns line-by-line. */
export function compareComputedReturns(priorDoc: CompareJsonDocument, currentDoc: CompareJsonDocument): ReturnCompareResult {
  const prior = computeIfInput(priorDoc);
  const current = computeIfInput(currentDoc);
  const priorMap = new Map<string, Cents>();
  const currentMap = new Map<string, Cents>();
  collectNumericLines(prior, '', priorMap);
  collectNumericLines(current, '', currentMap);
  const rows = compareMaps(priorMap, currentMap);
  return {
    priorForm: formLabel(prior),
    currentForm: formLabel(current),
    rows,
    notableCount: rows.filter((r) => r.notable).length,
  };
}

function formatBps(bps: number | null): string {
  if (bps === null) return 'n/a';
  const sign = bps > 0 ? '+' : '';
  return `${sign}${(bps / 100).toFixed(2)}%`;
}

function renderText(result: ReturnCompareResult): string {
  const header = `Prior ${result.priorForm} vs current ${result.currentForm}  (${String(result.notableCount)} notable variances)`;
  const lines = result.rows.map((row) => {
    const flag = row.notable ? `  [${row.flags.join(',')}]` : '';
    return `${row.line}: ${formatUsd(row.priorCents)} -> ${formatUsd(row.currentCents)}  delta ${formatUsd(row.deltaCents)} (${formatBps(row.deltaBps)})${flag}`;
  });
  return [header, ...lines].join('\n');
}

function positionalPaths(args: readonly string[]): { prior: string; current: string } {
  const paths = args.slice(1).filter((token) => !token.startsWith('-'));
  const prior = paths[0];
  const current = paths[1];
  if (prior === undefined || current === undefined) fail('INVALID_INPUT', COMPARE_USAGE);
  return { prior, current };
}

function assertCompareFlags(args: readonly string[]): void {
  for (const token of args.slice(1)) {
    if (!token.startsWith('-')) continue;
    if (token === '--json' || token === '--help' || token === '-h') continue;
    fail('INVALID_INPUT', `Unknown flag: ${token}. ${COMPARE_USAGE}`);
  }
}

/** Execute `stax compare` and return text or JSON. */
export function executeCompareCommand(args: readonly string[]): string {
  if (args.slice(1).some((a) => a === '--help' || a === '-h')) return COMPARE_USAGE;
  assertCompareFlags(args);
  const paths = positionalPaths(args);
  const result = compareComputedReturns(loadJson(paths.prior), loadJson(paths.current));
  if (args.includes('--json')) return JSON.stringify(result, null, 2);
  return renderText(result);
}
