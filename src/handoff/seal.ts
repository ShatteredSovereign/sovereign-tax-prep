/**
 * RFC 8785 canonicalization & constant-time SHA-256 seal verification for
 * sovereign.tax-handoff.v1 packets (FM-001, FM-014, FM-023).
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';

/** Expected schema version identifier for sovereign-accounting tax handoff packets. */
export const TAX_HANDOFF_SCHEMA_VERSION = 'sovereign.tax-handoff.v1' as const;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const MONEY_STR_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;
const MAX_CANON_DEPTH = 64;

function canonicalizeNumber(value: number): string {
  if (!Number.isSafeInteger(value)) {
    fail('INVALID_INPUT', `Non-integer number in sealed handoff: ${String(value)}`);
  }
  return Object.is(value, -0) ? '0' : String(value);
}

function canonicalizePrimitive(value: unknown): string | null {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return canonicalizeNumber(value);
  return null;
}

/** Serialize a validated JSON value into RFC 8785 canonical text. */
export function canonicalizeRfc8785(value: unknown, depth = 0): string {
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

/** Parse a decimal money string (e.g. "-125000.00") into exact integer cents. */
export function parseMoneyStringToCents(raw: string, label: string): Cents {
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

/** Assert value is a non-null plain JSON object. */
export function requireRecord(value: unknown, msg: string): Record<string, unknown> {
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

/** Verify the RFC 8785 SHA-256 seal in constant time; throws on any mismatch. */
export function verifySealStrict(input: unknown): string {
  const obj = requireRecord(input, 'Tax handoff payload must be a JSON object');
  const expectedHex = extractExpectedDigest(obj);
  const body = Object.fromEntries(Object.entries(obj).filter(([key]) => key !== 'integrity'));
  const actualHex = sha256Hex(canonicalizeRfc8785(body));
  const a = Buffer.from(actualHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    fail('INVALID_INPUT', 'Tax handoff SHA-256 seal verification failed: payload has been tampered with');
  }
  return actualHex;
}

/** Decode a JSON string or unknown object and reject prototype-pollution keys. */
export function decodeHandoffObject(payload: unknown): Record<string, unknown> {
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
    const version = obj['schemaVersion'] ?? obj['schema'];
    const legacyV1 = version === undefined && (obj['sixColumnTrialBalance'] !== undefined || Array.isArray(obj['trialBalance']));
    if (version !== TAX_HANDOFF_SCHEMA_VERSION && !legacyV1) return false;
    verifySealStrict(obj);
    return true;
  } catch {
    // intentional-fallback: boolean predicate returns false for any invalid or tampered handoff
    return false;
  }
}
