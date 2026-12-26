/**
 * Shared input validation for compliance document generation (fail closed on malformed input).
 */
import { fail } from '../../core/errors.ts';
import { assertSafeJsonObject } from '../../core/sanitizer.ts';
import { assertVisibleText } from './canonical.ts';
import type { FirmProfile, OutputFormat } from './types.ts';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FORMATS: ReadonlySet<string> = new Set(['markdown', 'html', 'text', 'pdf']);
const MAX_TEXT_LENGTH = 4000;

/** Maximum characters for a person's or organization's display name, email, or description field. */
export const MAX_NAME_LENGTH = 300;
/** Maximum characters for an identifier, title, or short label. */
export const MAX_ID_LENGTH = 200;
/** Maximum characters for an ISO timestamp. */
export const MAX_TIMESTAMP_LENGTH = 64;
/** Maximum characters for a calendar date string. */
export const MAX_DATE_LENGTH = 32;
/** Maximum bytes of displayed consent text stored beside a ledger record. */
export const MAX_DISPLAYED_TEXT_LENGTH = 1_048_576;
const MIN_TAX_YEAR = 1990;
const MAX_TAX_YEAR = 2200;

/** Reject prototype-pollution keys anywhere in an untrusted input object (FM-014). */
export function assertSafeComplianceInput(input: unknown): void {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    fail('INVALID_INPUT', 'Compliance input must be a JSON object');
  }
  assertSafeJsonObject(input);
}

/** Validate an output format string. */
export function assertFormat(format: unknown): OutputFormat {
  if (typeof format !== 'string' || !FORMATS.has(format)) {
    fail('INVALID_INPUT', 'format must be one of markdown, html, text, pdf');
  }
  return format as OutputFormat;
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Require a valid YYYY-MM-DD date. */
export function requireIsoDate(value: unknown, label: string): string {
  if (!isIsoDate(value)) fail('INVALID_INPUT', `${label} must be a valid date in YYYY-MM-DD form`);
  return value;
}

/** Require a non-blank string free of hidden characters. */
export function requireText(value: unknown, label: string, maxLength = MAX_TEXT_LENGTH): string {
  if (typeof value !== 'string' || value.trim().length === 0) fail('INVALID_INPUT', `${label} is required`);
  if (value.length > maxLength) fail('INVALID_INPUT', `${label} exceeds ${maxLength} characters`);
  return assertVisibleText(value, label).trim();
}

/** Optional text: undefined when absent, otherwise validated like required text. */
export function optionalText(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return requireText(value, label);
}

/** Require a plausible tax/notice year (finite integer, FM-029). */
export function requireYear(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_TAX_YEAR || value > MAX_TAX_YEAR) {
    fail('INVALID_INPUT', `${label} must be an integer year between 1990 and 2200`);
  }
  return value;
}

/** Require a finite non-negative integer within bounds (FM-029). */
export function requireBoundedInt(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    fail('INVALID_INPUT', `${label} must be an integer between ${min} and ${max}`);
  }
  return value;
}

/** Validate the firm profile fields used in documents. */
export function validateFirm(firm: unknown): FirmProfile {
  if (firm === null || typeof firm !== 'object') fail('INVALID_INPUT', 'firm profile is required');
  const f = firm as Record<string, unknown>;
  requireText(f['firmId'], 'firm.firmId', MAX_ID_LENGTH);
  requireText(f['firmName'], 'firm.firmName', MAX_NAME_LENGTH);
  requireText(f['firmEmail'], 'firm.firmEmail', MAX_NAME_LENGTH);
  optionalText(f['firmAddress'], 'firm.firmAddress');
  optionalText(f['firmPhone'], 'firm.firmPhone');
  if (typeof f['sharesBeyondExceptions'] !== 'boolean') {
    fail('INVALID_INPUT', 'firm.sharesBeyondExceptions must be a boolean');
  }
  return firm as FirmProfile;
}

/** Format an ISO date as a long US date, e.g. "April 15, 2027" (deterministic, UTC). */
export function formatLongDate(iso: string): string {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const [y, m, d] = iso.split('-').map(Number);
  return `${months[(m ?? 1) - 1] ?? ''} ${String(d ?? 1)}, ${String(y ?? 0)}`;
}
