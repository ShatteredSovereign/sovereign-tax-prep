/**
 * Normalize sovereign-accounting tax-handoff JSON into sovereign.tax-handoff.v1.
 * Accepts current sealed packets (including structured trial-balance rows), CLI
 * envelopes, and legacy Accounting exports that omit schemaVersion.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import type { FilingMode, Form1040Input, ScheduleCInput, TaxpayerIdentity, W2Input } from '../federal/types.ts';
import { getFederalTaxPack, type TaxYear } from '../tax-packs/registry.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import { canonicalizeRfc8785, TAX_HANDOFF_SCHEMA_VERSION, requireRecord } from './seal.ts';

const ACTIONABLE_HINT =
  'Export a sealed packet with `sa tax-handoff --out handoff.json`, then run `stax import-handoff handoff.json`.';

/** True when the object looks like Accounting TaxSummaryJson schema 1.0. */
export function isLegacyTaxSummary(payload: unknown): boolean {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const obj = requireRecord(payload, 'Tax handoff payload must be a JSON object');
  return obj['schemaVersion'] === '1.0' && Array.isArray(obj['rollups']);
}

function parseJsonObject(raw: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    fail('INVALID_INPUT', `Malformed ${label} JSON: ${msg}`);
  }
  assertSafeJsonObject(parsed);
  return requireRecord(parsed, `${label} must be a JSON object`);
}

function unwrapContentField(obj: Record<string, unknown>): Record<string, unknown> | null {
  const content = obj['content'];
  if (typeof content !== 'string' || content.trim() === '') return null;
  return parseJsonObject(content, 'handoff content');
}

function looksLikeCliStatusEnvelope(obj: Record<string, unknown>): boolean {
  return typeof obj['outPath'] === 'string' && obj['sixColumnTrialBalance'] === undefined && obj['content'] === undefined;
}

/** Unwrap `sa tax-handoff --json` / ExportOutput envelopes down to the handoff object. */
export function unwrapAccountingEnvelope(payload: unknown): Record<string, unknown> {
  const obj = requireRecord(payload, 'Tax handoff payload must be a JSON object');
  if (looksLikeCliStatusEnvelope(obj)) {
    fail(
      'INVALID_INPUT',
      `This JSON is a CLI status envelope (outPath=${String(obj['outPath'])}), not a tax handoff. ${ACTIONABLE_HINT}`,
    );
  }
  const nested = obj['handoff'] ?? obj['payload'];
  if (nested !== null && typeof nested === 'object' && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return unwrapContentField(obj) ?? obj;
}

function readSchemaToken(obj: Record<string, unknown>): string | undefined {
  const version = obj['schemaVersion'] ?? obj['schema'];
  return typeof version === 'string' && version.trim() !== '' ? version.trim() : undefined;
}

function hasV1TrialBalance(obj: Record<string, unknown>): boolean {
  return obj['sixColumnTrialBalance'] !== undefined || Array.isArray(obj['trialBalance']);
}

/** Resolve schemaVersion, treating a missing version on a v1-shaped packet as legacy v1. */
export function resolveHandoffSchemaVersion(payload: unknown): string {
  const obj = requireRecord(payload, 'Tax handoff payload must be a JSON object');
  const token = readSchemaToken(obj);
  if (token === TAX_HANDOFF_SCHEMA_VERSION) return TAX_HANDOFF_SCHEMA_VERSION;
  if (token === undefined && hasV1TrialBalance(obj)) return TAX_HANDOFF_SCHEMA_VERSION;
  const got = token ?? 'missing';
  fail(
    'INVALID_INPUT',
    `Unsupported tax handoff schemaVersion: expected "${TAX_HANDOFF_SCHEMA_VERSION}", got "${got}". ${ACTIONABLE_HINT}`,
  );
}

function centsToMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${String(whole)}.${frac}`;
}

function moneyFromUnknown(value: unknown, centsFallback: unknown): string {
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (typeof centsFallback === 'number' && Number.isSafeInteger(centsFallback)) return centsToMoney(centsFallback);
  return '0.00';
}

function accountCodeOf(row: Record<string, unknown>): string {
  const raw = row['account'] ?? row['accountCode'] ?? row['accountNumber'];
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : '';
}

function normalizeSixColumnRow(raw: unknown, index: number): Record<string, unknown> {
  const row = requireRecord(raw, `sixColumnTrialBalance.rows[${String(index)}] must be an object`);
  const account = accountCodeOf(row);
  if (account === '') {
    fail('INVALID_INPUT', `sixColumnTrialBalance.rows[${String(index)}] is missing account/accountCode`);
  }
  const tax = moneyFromUnknown(row['tax'], row['taxCents'] ?? row['balanceCents']);
  return {
    ...row,
    account,
    name: typeof row['name'] === 'string' ? row['name'] : account,
    class: typeof row['class'] === 'string' ? row['class'] : 'A',
    unadjusted: moneyFromUnknown(row['unadjusted'], row['unadjustedCents']),
    aje: moneyFromUnknown(row['aje'], 0),
    rje: moneyFromUnknown(row['rje'], 0),
    tje: moneyFromUnknown(row['tje'], 0),
    adjusted: moneyFromUnknown(row['adjusted'], row['adjustedCents'] ?? row['taxCents'] ?? row['balanceCents']),
    tax,
  };
}

function structuredRowToSixColumn(raw: unknown, index: number): Record<string, unknown> {
  const row = requireRecord(raw, `trialBalance[${String(index)}] must be an object`);
  const account = accountCodeOf(row);
  if (account === '') fail('INVALID_INPUT', `trialBalance[${String(index)}] is missing accountCode`);
  const balance = typeof row['balanceCents'] === 'number' ? row['balanceCents'] : 0;
  const money = centsToMoney(balance);
  return {
    account,
    name: typeof row['name'] === 'string' ? row['name'] : account,
    class: typeof row['class'] === 'string' ? row['class'] : 'A',
    unadjusted: money,
    aje: '0.00',
    rje: '0.00',
    tje: '0.00',
    adjusted: money,
    tax: money,
  };
}

function sixColumnFromStructured(rows: readonly unknown[]): Record<string, unknown> {
  return {
    asOf: null,
    unadjustedBalanced: true,
    adjustedBalanced: true,
    taxBalanced: true,
    rows: rows.map((row, i) => structuredRowToSixColumn(row, i)),
  };
}

function normalizeSixColumnBlock(obj: Record<string, unknown>): Record<string, unknown> {
  const existing = obj['sixColumnTrialBalance'];
  if (existing !== undefined) {
    const tb = requireRecord(existing, 'Tax handoff is missing sixColumnTrialBalance');
    if (!Array.isArray(tb['rows'])) fail('INVALID_INPUT', 'Tax handoff sixColumnTrialBalance.rows must be an array');
    return { ...tb, rows: tb['rows'].map((row, i) => normalizeSixColumnRow(row, i)) };
  }
  const structured = obj['trialBalance'];
  if (!Array.isArray(structured) || structured.length === 0) {
    fail('INVALID_INPUT', `Tax handoff is missing sixColumnTrialBalance and structured trialBalance rows. ${ACTIONABLE_HINT}`);
  }
  return sixColumnFromStructured(structured);
}

/** Return a shallow copy with schemaVersion and trial-balance rows normalized for import. */
export function normalizeTaxHandoffV1(payload: unknown): Record<string, unknown> {
  const obj = requireRecord(payload, 'Tax handoff payload must be a JSON object');
  return {
    ...obj,
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    sixColumnTrialBalance: normalizeSixColumnBlock(obj),
  };
}

/** Actionable error text for unrecognized Accounting JSON. */
export function unrecognizedHandoffMessage(payload: unknown): string {
  const obj = requireRecord(payload, 'Tax handoff payload must be a JSON object');
  const keys = Object.keys(obj).slice(0, 12).join(', ') || '(none)';
  return `Unrecognized tax handoff JSON (keys: ${keys}). ${ACTIONABLE_HINT}`;
}

/** Options accepted by the legacy TaxSummaryJson importer. */
export interface LegacyTaxSummaryImportOptions {
  readonly filingStatus?: FilingStatus;
  readonly filingMode?: FilingMode;
  readonly taxpayer?: TaxpayerIdentity;
  readonly principalBusinessCode?: string;
  readonly isSstb?: boolean;
  readonly w2s?: readonly W2Input[];
}

/** Schedule C tie-out summary derived from legacy TaxSummaryJson rollups. */
export interface LegacyScheduleCSummary {
  readonly businessName: string;
  readonly grossReceiptsCents: Cents;
  readonly returnsAndAllowancesCents: Cents;
  readonly costOfGoodsSoldCents: Cents;
  readonly operatingExpensesCents: Cents;
  readonly netProfitCents: Cents;
  readonly mappedLineCount: number;
}

function defaultTaxpayer(entityName: string): TaxpayerIdentity {
  const parts = entityName.split(/\s+/);
  return {
    firstName: parts[0] ?? 'Taxpayer',
    lastName: parts.length > 1 ? parts.slice(1).join(' ') : 'Owner',
    ssn: '123-45-6789',
    dob: '1980-01-01',
    streetAddress: '100 Harbor Blvd',
    city: 'Lake Charles',
    state: 'LA',
    zip: '70601',
  };
}

function parseCentsField(raw: unknown, label: string): Cents {
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) return raw;
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) return Number(raw.trim());
  fail('INVALID_INPUT', `Legacy tax summary ${label} must be integer cents`);
}

function verifyTaxSummarySeal(obj: Record<string, unknown>): string {
  const integrity = requireRecord(obj['integrity'], 'Legacy tax summary is missing integrity seal block');
  const expected = integrity['sha256'];
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected)) {
    fail('INVALID_INPUT', 'Legacy tax summary integrity.sha256 must be a 64-char lowercase hex digest');
  }
  const body = Object.fromEntries(Object.entries(obj).filter(([key]) => key !== 'integrity'));
  const actual = createHash('sha256').update(canonicalizeRfc8785(body), 'utf8').digest('hex');
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    fail('INVALID_INPUT', 'Legacy tax summary SHA-256 seal verification failed: payload has been tampered with');
  }
  return actual;
}

function rollupNetCents(rollup: Record<string, unknown>): Cents {
  return parseCentsField(rollup['netBalanceCents'], 'rollups.netBalanceCents');
}

function accumulateRollup(acc: { revenue: number; expenses: number }, raw: unknown): void {
  const rollup = requireRecord(raw, 'Legacy tax summary rollup must be an object');
  const cls = rollup['accountClass'];
  const net = rollupNetCents(rollup);
  if (cls === 'R') acc.revenue += net < 0 ? -net : net;
  if (cls === 'X') acc.expenses += net > 0 ? net : -net;
}

function summaryFromRollups(entityName: string, rollups: readonly unknown[]): LegacyScheduleCSummary {
  const acc = { revenue: 0, expenses: 0 };
  for (const row of rollups) accumulateRollup(acc, row);
  return {
    businessName: entityName,
    grossReceiptsCents: acc.revenue,
    returnsAndAllowancesCents: 0,
    costOfGoodsSoldCents: 0,
    operatingExpensesCents: acc.expenses,
    netProfitCents: acc.revenue - acc.expenses,
    mappedLineCount: rollups.length,
  };
}

function scheduleCFromSummary(summary: LegacyScheduleCSummary, options: LegacyTaxSummaryImportOptions): ScheduleCInput {
  return {
    businessName: summary.businessName,
    principalBusinessCode: options.principalBusinessCode ?? '541990',
    grossReceiptsCents: summary.grossReceiptsCents,
    operatingExpensesCents: Math.max(0, summary.operatingExpensesCents),
    ...(options.isSstb !== undefined ? { isSstb: options.isSstb } : {}),
  };
}

/** Map a verified legacy TaxSummaryJson document into Form 1040 + Schedule C input. */
export function importLegacyTaxSummary(
  payload: unknown,
  options: LegacyTaxSummaryImportOptions,
): {
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly booksHeadHash: string;
  readonly verifiedSealSha256: string;
  readonly scheduleCSummary: LegacyScheduleCSummary;
  readonly form1040Input: Form1040Input;
} {
  const obj = requireRecord(payload, 'Legacy tax summary must be a JSON object');
  const verifiedSealSha256 = verifyTaxSummarySeal(obj);
  if (obj['balanced'] !== true) fail('INVALID_INPUT', 'Legacy tax summary trial balance is not balanced');
  const entityName = readLegacyEntityName(obj);
  const taxYear = readLegacyTaxYear(obj);
  const rollups = obj['rollups'];
  if (!Array.isArray(rollups)) fail('INVALID_INPUT', 'Legacy tax summary rollups must be an array');
  const scheduleCSummary = summaryFromRollups(entityName, rollups);
  return {
    taxYear,
    entityName,
    booksHeadHash: '',
    verifiedSealSha256,
    scheduleCSummary,
    form1040Input: buildLegacyForm1040(taxYear, entityName, scheduleCSummary, options),
  };
}

function readLegacyEntityName(obj: Record<string, unknown>): string {
  const entity = requireRecord(obj['entity'], 'Legacy tax summary is missing entity metadata');
  const entityName = entity['name'];
  if (typeof entityName !== 'string' || entityName.trim() === '') {
    fail('INVALID_INPUT', 'Legacy tax summary entity.name must be a non-empty string');
  }
  return entityName.trim();
}

function readLegacyTaxYear(obj: Record<string, unknown>): TaxYear {
  const taxYearRaw = obj['taxYear'];
  if (typeof taxYearRaw !== 'number' || !Number.isSafeInteger(taxYearRaw)) {
    fail('INVALID_INPUT', 'Legacy tax summary taxYear must be an integer');
  }
  return getFederalTaxPack(taxYearRaw).meta.taxYear;
}

function buildLegacyForm1040(
  taxYear: TaxYear,
  entityName: string,
  scheduleCSummary: LegacyScheduleCSummary,
  options: LegacyTaxSummaryImportOptions,
): Form1040Input {
  const filingStatus: FilingStatus = options.filingStatus ?? 'single';
  return {
    taxYear,
    filingStatus,
    filingMode: options.filingMode ?? 'diy',
    taxpayer: options.taxpayer ?? defaultTaxpayer(entityName),
    ...(options.w2s !== undefined ? { w2s: options.w2s } : {}),
    scheduleC: [scheduleCFromSummary(scheduleCSummary, options)],
  };
}
