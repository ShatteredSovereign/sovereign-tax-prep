/**
 * Sealed sovereign.tax-handoff.v1 Importer for sovereign-tax-prep.
 *
 * Verifies the RFC 8785 canonical SHA-256 integrity seal emitted by
 * sovereign-accounting (fail-closed on any tampering, FM-001, FM-014, FM-023),
 * parses exact integer-cent trial balance rows, maps Schedule C income, COGS,
 * returns/allowances, and operating expenses, and produces a ready-to-compute
 * Form 1040 + State return input with zero manual re-keying.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type {
  FilingMode,
  Form1040Input,
  Form1040Result,
  ScheduleCInput,
  TaxpayerIdentity,
  W2Input,
} from '../federal/types.ts';
import { getStatePlugin } from '../states/catalog.ts';
import type { StateIndividualResult } from '../states/types.ts';
import { getFederalTaxPack, type TaxYear } from '../tax-packs/registry.ts';
import type { FilingStatus } from '../tax-packs/types.ts';

/** Expected schema version identifier for sovereign-accounting tax handoff packets. */
export const TAX_HANDOFF_SCHEMA_VERSION = 'sovereign.tax-handoff.v1' as const;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const MONEY_STR_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;
const MAX_CANON_DEPTH = 64;

/** Serialized 6-column trial balance row inside sovereign.tax-handoff.v1. */
export interface TaxHandoffTrialBalanceRow {
  readonly account: string;
  readonly name: string;
  readonly class: string;
  readonly unadjusted: string;
  readonly aje: string;
  readonly rje: string;
  readonly tje: string;
  readonly adjusted: string;
  readonly tax: string;
}

/** Account-to-tax-line mapping carried in sovereign.tax-handoff.v1. */
export interface TaxHandoffLineMapping {
  readonly account: string;
  readonly taxLine: string;
}

/** Minimal validated shape of a sealed sovereign.tax-handoff.v1 contract. */
export interface SealedTaxHandoffContract {
  readonly schemaVersion: typeof TAX_HANDOFF_SCHEMA_VERSION;
  readonly tier: string;
  readonly entity: { readonly name: string; readonly ein?: string };
  readonly taxYear: number;
  readonly generatedAt: string;
  readonly booksHeadHash: string;
  readonly sixColumnTrialBalance: {
    readonly asOf: string | null;
    readonly unadjustedBalanced: boolean;
    readonly adjustedBalanced: boolean;
    readonly taxBalanced: boolean;
    readonly rows: readonly TaxHandoffTrialBalanceRow[];
  };
  readonly taxLineMappings: readonly TaxHandoffLineMapping[];
  readonly integrity: {
    readonly algorithm: 'rfc8785-sha256';
    readonly payloadSha256: string;
  };
}

/** Options for converting a verified tax handoff into a Form 1040 input. */
export interface TaxHandoffImportOptions {
  readonly filingStatus?: FilingStatus;
  readonly filingMode?: FilingMode;
  readonly taxpayer?: TaxpayerIdentity;
  readonly principalBusinessCode?: string;
  readonly isSstb?: boolean;
  readonly stateCode?: string;
  readonly w2s?: readonly W2Input[];
  readonly stateWithheldCents?: Cents;
}

/** Schedule C tie-out summary derived from the 6-column tax trial balance. */
export interface TaxHandoffScheduleCSummary {
  readonly businessName: string;
  readonly grossReceiptsCents: Cents;
  readonly returnsAndAllowancesCents: Cents;
  readonly costOfGoodsSoldCents: Cents;
  readonly operatingExpensesCents: Cents;
  readonly netProfitCents: Cents;
  readonly mappedLineCount: number;
}

/** Verified tax handoff mapped into sovereign-tax-prep Form 1040 input structures. */
export interface ImportedTaxHandoff {
  readonly schemaVersion: typeof TAX_HANDOFF_SCHEMA_VERSION;
  readonly verifiedSealSha256: string;
  readonly booksHeadHash: string;
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly scheduleCSummary: TaxHandoffScheduleCSummary;
  readonly form1040Input: Form1040Input;
}

/** Combined Federal Form 1040 + State return computed from a sealed tax handoff. */
export interface TaxHandoffReturnBundle {
  readonly handoff: ImportedTaxHandoff;
  readonly federal: Form1040Result;
  readonly state: StateIndividualResult | null;
}

function canonicalizePrimitive(value: unknown): string | null {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) fail('INVALID_INPUT', `Non-integer number in sealed handoff: ${String(value)}`);
    return Object.is(value, -0) ? '0' : String(value);
  }
  return null;
}

function canonicalizeRfc8785(value: unknown, depth = 0): string {
  if (depth > MAX_CANON_DEPTH) fail('INVALID_INPUT', 'Tax handoff JSON exceeds maximum nesting depth');
  const prim = canonicalizePrimitive(value);
  if (prim !== null) return prim;
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalizeRfc8785(item, depth + 1)).join(',') + ']';
  }
  if (typeof value === 'object' && value !== null) {
    const rec = value as Record<string, unknown>;
    const parts = Object.keys(rec)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + canonicalizeRfc8785(rec[k], depth + 1));
    return '{' + parts.join(',') + '}';
  }
  fail('INVALID_INPUT', `Unsupported value type in tax handoff: ${typeof value}`);
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function parseMoneyStringToCents(raw: string, label: string): Cents {
  const cleaned = raw.trim().replaceAll(',', '');
  const m = MONEY_STR_RE.exec(cleaned);
  if (m === null) fail('INVALID_INPUT', `Invalid decimal money string for ${label}: "${raw}"`);
  const sign = m[1] === '-' ? -1 : 1;
  const whole = Number(m[2]);
  const frac = Number((m[3] ?? '').padEnd(2, '0'));
  const cents = sign * (whole * 100 + frac);
  assertCents(cents, label);
  return cents;
}

function requireRecord(value: unknown, msg: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_INPUT', msg);
  return value as Record<string, unknown>;
}

function extractExpectedDigest(obj: Record<string, unknown>): string {
  const intRec = requireRecord(obj['integrity'], 'Tax handoff packet is missing integrity seal block');
  if (intRec['algorithm'] !== 'rfc8785-sha256') {
    fail('INVALID_INPUT', `Unsupported integrity algorithm: ${JSON.stringify(intRec['algorithm'])}`);
  }
  const expectedHex = intRec['payloadSha256'];
  if (typeof expectedHex !== 'string' || !SHA256_HEX_RE.test(expectedHex)) {
    fail('INVALID_INPUT', 'Tax handoff integrity.payloadSha256 must be a 64-char lowercase hex SHA-256 digest');
  }
  return expectedHex;
}

function verifySealStrict(obj: Record<string, unknown>): string {
  const expectedHex = extractExpectedDigest(obj);
  const body: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (key !== 'integrity') body[key] = obj[key];
  }
  const actualHex = sha256Hex(canonicalizeRfc8785(body));
  const a = Buffer.from(actualHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    fail('INVALID_INPUT', 'Tax handoff SHA-256 seal verification failed: payload has been tampered with');
  }
  return actualHex;
}

function decodeHandoffObject(payload: unknown): Record<string, unknown> {
  let parsed: unknown = payload;
  if (typeof payload === 'string') {
    try {
      parsed = JSON.parse(payload);
    } catch (err) {
      fail('INVALID_INPUT', `Malformed tax handoff JSON: ${(err as Error).message}`);
    }
  }
  assertSafeJsonObject(parsed);
  return parsed as Record<string, unknown>;
}

/**
 * Verifies the RFC 8785 SHA-256 seal of a `sovereign.tax-handoff.v1` packet
 * without throwing on seal mismatch (returns boolean).
 */
export function verifyTaxHandoffSeal(payload: unknown): boolean {
  try {
    const obj = decodeHandoffObject(payload);
    if (obj['schemaVersion'] !== TAX_HANDOFF_SCHEMA_VERSION) return false;
    verifySealStrict(obj);
    return true;
  } catch {
    // intentional-fallback: boolean predicate returns false for any invalid or tampered handoff
    return false;
  }
}

function validateTrialBalanceField(obj: Record<string, unknown>): void {
  const tbRec = requireRecord(obj['sixColumnTrialBalance'], 'Tax handoff is missing sixColumnTrialBalance');
  if (tbRec['taxBalanced'] !== true || tbRec['adjustedBalanced'] !== true) {
    fail('INVALID_INPUT', 'Tax handoff trial balance is not balanced across adjusted and tax columns');
  }
  if (!Array.isArray(tbRec['rows'])) {
    fail('INVALID_INPUT', 'Tax handoff sixColumnTrialBalance.rows must be an array');
  }
}

function validateEntityAndYear(obj: Record<string, unknown>): void {
  const entRec = requireRecord(obj['entity'], 'Tax handoff is missing entity metadata');
  const entityName = entRec['name'];
  if (typeof entityName !== 'string' || entityName.trim().length === 0) {
    fail('INVALID_INPUT', 'Tax handoff entity.name must be a non-empty string');
  }
  const taxYear = obj['taxYear'];
  if (typeof taxYear !== 'number' || !Number.isSafeInteger(taxYear)) {
    fail('INVALID_INPUT', 'Tax handoff taxYear must be an integer');
  }
  getFederalTaxPack(taxYear);
}

function validateHandoffStructure(obj: Record<string, unknown>): SealedTaxHandoffContract {
  const sv = obj['schemaVersion'];
  if (sv !== TAX_HANDOFF_SCHEMA_VERSION) {
    const got = typeof sv === 'string' ? sv : 'missing';
    fail('INVALID_INPUT', `Unsupported tax handoff schemaVersion: expected "${TAX_HANDOFF_SCHEMA_VERSION}", got "${got}"`);
  }
  verifySealStrict(obj);
  validateTrialBalanceField(obj);
  validateEntityAndYear(obj);
  return obj as unknown as SealedTaxHandoffContract;
}

function buildMappingLookup(mappings: readonly TaxHandoffLineMapping[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const m of mappings) {
    map.set(m.account, m.taxLine);
  }
  return map;
}

function isCogsAccount(row: TaxHandoffTrialBalanceRow, taxLine: string | undefined): boolean {
  if (taxLine !== undefined && /cogs|cost of goods|schedule c line 4\b/i.test(taxLine)) return true;
  return row.account.startsWith('5') && /cost of goods|cogs/i.test(row.name);
}

function isReturnsAccount(row: TaxHandoffTrialBalanceRow, taxLine: string | undefined): boolean {
  if (taxLine !== undefined && /returns|allowances|schedule c line 2\b/i.test(taxLine)) return true;
  return /returns|allowances|discounts/i.test(row.name);
}

interface ScheduleCAccumulator {
  grossReceiptsCents: number;
  returnsAndAllowancesCents: number;
  costOfGoodsSoldCents: number;
  operatingExpensesCents: number;
  mappedLineCount: number;
}

function accumulateExpenseRow(
  acc: ScheduleCAccumulator,
  row: TaxHandoffTrialBalanceRow,
  taxLine: string | undefined,
  taxCents: Cents,
): void {
  if (isReturnsAccount(row, taxLine) && taxCents > 0) {
    acc.returnsAndAllowancesCents += taxCents;
  } else if (isCogsAccount(row, taxLine)) {
    acc.costOfGoodsSoldCents += taxCents;
  } else {
    acc.operatingExpensesCents += taxCents;
  }
}

function accumulateRow(
  acc: ScheduleCAccumulator,
  row: TaxHandoffTrialBalanceRow,
  taxLine: string | undefined,
): void {
  const taxCents = parseMoneyStringToCents(row.tax, `row.${row.account}.tax`);
  if (taxLine !== undefined) acc.mappedLineCount += 1;
  if (row.class === 'R') {
    if (taxCents < 0) acc.grossReceiptsCents += -taxCents;
    else if (taxCents > 0) acc.returnsAndAllowancesCents += taxCents;
    return;
  }
  if (row.class === 'X') accumulateExpenseRow(acc, row, taxLine, taxCents);
}

function buildScheduleCSummary(contract: SealedTaxHandoffContract): TaxHandoffScheduleCSummary {
  const mappingLookup = buildMappingLookup(Array.isArray(contract.taxLineMappings) ? contract.taxLineMappings : []);
  const acc: ScheduleCAccumulator = {
    grossReceiptsCents: 0,
    returnsAndAllowancesCents: 0,
    costOfGoodsSoldCents: 0,
    operatingExpensesCents: 0,
    mappedLineCount: 0,
  };
  for (const row of contract.sixColumnTrialBalance.rows) {
    accumulateRow(acc, row, mappingLookup.get(row.account));
  }
  const netProfitCents =
    acc.grossReceiptsCents - acc.returnsAndAllowancesCents - acc.costOfGoodsSoldCents - acc.operatingExpensesCents;
  return {
    businessName: contract.entity.name.trim(),
    ...acc,
    netProfitCents,
  };
}

function defaultTaxpayerForEntity(entityName: string): TaxpayerIdentity {
  const parts = entityName.trim().split(/\s+/);
  const firstName = parts[0] ?? 'Taxpayer';
  const lastName = parts.length > 1 ? parts.slice(1).join(' ') : 'Owner';
  return {
    firstName,
    lastName,
    ssn: '000-00-0000',
    dob: '1980-01-01',
    streetAddress: '100 Harbor Blvd',
    city: 'Lake Charles',
    state: 'LA',
    zip: '70601',
  };
}

function buildScheduleCInput(
  summary: TaxHandoffScheduleCSummary,
  options: TaxHandoffImportOptions,
): ScheduleCInput {
  return {
    businessName: summary.businessName,
    principalBusinessCode: options.principalBusinessCode ?? '541990',
    grossReceiptsCents: summary.grossReceiptsCents,
    ...(summary.returnsAndAllowancesCents > 0 ? { returnsAndAllowancesCents: summary.returnsAndAllowancesCents } : {}),
    ...(summary.costOfGoodsSoldCents > 0 ? { costOfGoodsSoldCents: summary.costOfGoodsSoldCents } : {}),
    operatingExpensesCents: Math.max(0, summary.operatingExpensesCents),
    ...(options.isSstb !== undefined ? { isSstb: options.isSstb } : {}),
  };
}

/**
 * Verifies a sealed `sovereign.tax-handoff.v1` JSON packet and maps its
 * trial balance & entity metadata into a Form 1040 + Schedule C input.
 */
export function importTaxHandoff(
  payload: unknown,
  options: TaxHandoffImportOptions = {},
): ImportedTaxHandoff {
  const contract = validateHandoffStructure(decodeHandoffObject(payload));
  const taxYear = contract.taxYear as TaxYear;
  const scheduleCSummary = buildScheduleCSummary(contract);
  const form1040Input: Form1040Input = {
    taxYear,
    filingStatus: options.filingStatus ?? 'single',
    filingMode: options.filingMode ?? 'diy',
    taxpayer: options.taxpayer ?? defaultTaxpayerForEntity(contract.entity.name),
    ...(options.w2s !== undefined ? { w2s: options.w2s } : {}),
    scheduleC: [buildScheduleCInput(scheduleCSummary, options)],
  };
  return {
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    verifiedSealSha256: contract.integrity.payloadSha256,
    booksHeadHash: typeof contract.booksHeadHash === 'string' ? contract.booksHeadHash : '',
    taxYear,
    entityName: contract.entity.name.trim(),
    scheduleCSummary,
    form1040Input,
  };
}

/**
 * End-to-end helper: verifies a sealed `sovereign.tax-handoff.v1` packet and
 * immediately computes Federal Form 1040 + optional State return (default LA IT-540).
 */
export function computeReturnFromTaxHandoff(
  payload: unknown,
  options: TaxHandoffImportOptions = {},
): TaxHandoffReturnBundle {
  const handoff = importTaxHandoff(payload, options);
  const federal = computeForm1040(handoff.form1040Input);
  const stateCode = options.stateCode?.trim().toUpperCase();
  const state = stateCode
    ? getStatePlugin(stateCode).computeIndividual({
        taxYear: handoff.taxYear,
        filingStatus: handoff.form1040Input.filingStatus,
        federal,
        ...(options.stateWithheldCents !== undefined ? { stateWithheldCents: options.stateWithheldCents } : {}),
      })
    : null;
  return { handoff, federal, state };
}
