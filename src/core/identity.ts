/**
 * Deterministic taxpayer identity checks: SSN, calendar dates, and US state codes.
 * Zero I/O. Used by Form 1040 compute, MeF generation, and CLI validation.
 */
import { fail } from './errors.ts';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SSN_DIGITS = /^[0-9]{9}$/;
const ATS_TEST_AREA = '400';

/** 50 states + DC. Territories are rejected as invalid resident state codes. */
export const US_STATE_CODES: ReadonlySet<string> = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL',
  'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH',
  'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI',
  'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI',
  'WY',
]);

const FILING_STATUSES: ReadonlySet<string> = new Set(['single', 'mfj', 'mfs', 'hoh', 'qss']);

/** Strip non-digits. Non-strings yield an empty string instead of throwing. */
export function digitsOnly(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[^0-9]/g, '');
}

function isInvalidSsnArea(area: string): boolean {
  return area === '000' || area === '666' || area.startsWith('9');
}

/**
 * IRS Pub 1436 ATS test SSNs use "00" as the 4th and 5th digits.
 * Area 400 is the range used by this Software Developer package's ATS fixtures.
 */
export function isAtsTestSsnDigits(digits: string): boolean {
  return SSN_DIGITS.test(digits) && digits.slice(0, 3) === ATS_TEST_AREA && digits.slice(3, 5) === '00' && digits.slice(5) !== '0000';
}

function isProductionSsnDigits(digits: string): boolean {
  if (!SSN_DIGITS.test(digits)) return false;
  const area = digits.slice(0, 3);
  const group = digits.slice(3, 5);
  const serial = digits.slice(5);
  if (isInvalidSsnArea(area) || group === '00' || serial === '0000') return false;
  return true;
}

/** True for a 9-digit production SSN or an IRS ATS test SSN (400-00-xxxx). */
export function isValidSsn(ssn: unknown): boolean {
  const digits = digitsOnly(ssn);
  return isProductionSsnDigits(digits) || isAtsTestSsnDigits(digits);
}

/** True for a real Gregorian calendar date written as YYYY-MM-DD. */
export function isCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const m = ISO_DATE.exec(value);
  if (m === null) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/** True for a 2-letter US state or DC postal code. */
export function isUsStateCode(value: unknown): boolean {
  return typeof value === 'string' && US_STATE_CODES.has(value.trim().toUpperCase());
}

/** True for a Form 1040 filing status token. */
export function isFilingStatus(value: unknown): boolean {
  return typeof value === 'string' && FILING_STATUSES.has(value);
}

/** Fail closed when an SSN is missing, malformed, or statutorily invalid. */
export function assertValidSsn(ssn: unknown, field: string): void {
  if (ssn === undefined || ssn === null || ssn === '') {
    fail('INVALID_INPUT', `${field} is required`);
  }
  if (typeof ssn !== 'string') {
    fail('INVALID_INPUT', `${field} must be a 9-digit SSN string`);
  }
  if (!isValidSsn(ssn)) {
    fail('INVALID_INPUT', `${field} must be a valid 9-digit SSN (rejected all-zero, area 000/666/900-999, group 00, or serial 0000)`);
  }
}

function describeUnknown(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  return typeof value;
}

/** Fail closed when a date is missing or not a real calendar day. */
export function assertCalendarDate(value: unknown, field: string): void {
  if (value === undefined || value === null || value === '') {
    fail('INVALID_INPUT', `${field} is required`);
  }
  if (!isCalendarDate(value)) {
    fail('INVALID_INPUT', `${field} must be a real calendar date (YYYY-MM-DD); received ${describeUnknown(value)}`);
  }
}

/** Fail closed when a state code is missing or not a US state/DC abbreviation. */
export function assertUsStateCode(value: unknown, field: string): void {
  if (value === undefined || value === null || value === '') {
    fail('INVALID_INPUT', `${field} is required`);
  }
  if (!isUsStateCode(value)) {
    fail('INVALID_INPUT', `${field} must be a 2-letter US state or DC code; received ${describeUnknown(value)}`);
  }
}

/** Fail closed when filing status is missing or not a Form 1040 status. */
export function assertFilingStatus(value: unknown, field = 'filingStatus'): void {
  if (!isFilingStatus(value)) {
    fail('INVALID_INPUT', `${field} must be one of single, mfj, mfs, hoh, qss; received ${describeUnknown(value)}`);
  }
}
