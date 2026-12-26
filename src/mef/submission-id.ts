/**
 * IRS Pub 5830 §1.9.1 / Pub 4164 20-character MeF SubmissionId generator & persisted daily sequence.
 * Format: EFIN (6 digits) + ProcessingYear (4 digits) + JulianDay (3 digits 001..366) + Sequence (7 uppercase base-36).
 * Note: ProcessingYear is the calendar year of filing (e.g. 2027 for TY 2026 returns), NEVER the tax year.
 */
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import { assertContainedPath, ensureSafeDir, readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';

const EFIN_RE = /^[0-9]{6}$/;
const SUBMISSION_ID_RE = /^([0-9]{6})([0-9]{4})([0-9]{3})([A-Z0-9]{7})$/;
const MAX_DAILY_SEQUENCE = 36 ** 7 - 1;
const MIN_PROCESSING_YEAR = 2024;
const MAX_PROCESSING_YEAR = 2099;
const MS_PER_DAY = 86_400_000;
const DAYS_COMMON_YEAR = 365;
const DAYS_LEAP_YEAR = 366;
const BASE36_RADIX = 36;
const LEAP_MOD_4 = 4;
const LEAP_MOD_100 = 100;
const LEAP_MOD_400 = 400;

/** Parsed components of a 20-character MeF SubmissionId. */
export interface ParsedSubmissionId {
  readonly submissionId: string;
  readonly efin: string;
  readonly processingYear: number;
  readonly julianDay: number;
  readonly sequence: string;
}

/** Input for deterministic SubmissionId formatting. */
export interface FormatSubmissionIdInput {
  readonly efin: string;
  readonly processingYear: number;
  readonly julianDay: number;
  readonly sequenceNumber: number;
}

/** Check whether a calendar year is a Gregorian leap year. */
export function isLeapYear(year: number): boolean {
  return (year % LEAP_MOD_4 === 0 && year % LEAP_MOD_100 !== 0) || year % LEAP_MOD_400 === 0;
}

/** Compute the 1-based Julian day (1..366) for a UTC/calendar date string (YYYY-MM-DD) or Date. */
export function computeJulianDay(dateInput: string | Date): { year: number; julianDay: number } {
  const { year, month, day } = parseCalendarDate(dateInput);
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  const julianDay = Math.floor((current - start) / MS_PER_DAY) + 1;
  return { year, julianDay };
}

function parseCalendarDate(dateInput: string | Date): { year: number; month: number; day: number } {
  if (dateInput instanceof Date) {
    if (Number.isNaN(dateInput.getTime())) fail('INVALID_INPUT', 'Invalid Date for SubmissionId Julian day.');
    return { year: dateInput.getUTCFullYear(), month: dateInput.getUTCMonth() + 1, day: dateInput.getUTCDate() };
  }
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})/.exec(dateInput.trim());
  if (!match) fail('INVALID_INPUT', `Invalid calendar date "${dateInput}" (expected YYYY-MM-DD).`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() + 1 !== month || probe.getUTCDate() !== day) {
    fail('INVALID_INPUT', `Non-existent calendar date "${dateInput}".`);
  }
  return { year, month, day };
}

function assertIntegerInRange(value: number, min: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail('INVALID_INPUT', `${label} must be an integer between ${min} and ${max}.`);
  }
}

/** Deterministically format a 20-character MeF SubmissionId. */
export function formatSubmissionId(input: FormatSubmissionIdInput): string {
  if (!EFIN_RE.test(input.efin)) {
    fail('INVALID_INPUT', `EFIN must be 6 digits, got "${input.efin}".`);
  }
  assertIntegerInRange(input.processingYear, MIN_PROCESSING_YEAR, MAX_PROCESSING_YEAR, 'Processing year');
  const maxDay = isLeapYear(input.processingYear) ? DAYS_LEAP_YEAR : DAYS_COMMON_YEAR;
  assertIntegerInRange(input.julianDay, 1, maxDay, `Julian day for ${input.processingYear}`);
  assertIntegerInRange(input.sequenceNumber, 1, MAX_DAILY_SEQUENCE, 'Sequence number');
  const dayStr = String(input.julianDay).padStart(3, '0');
  const seqStr = input.sequenceNumber.toString(BASE36_RADIX).toUpperCase().padStart(7, '0');
  return `${input.efin}${input.processingYear}${dayStr}${seqStr}`;
}

/** Parse and validate a 20-character MeF SubmissionId. Returns null if invalid. */
export function parseSubmissionId(submissionId: string): ParsedSubmissionId | null {
  const m = SUBMISSION_ID_RE.exec(submissionId);
  if (!m) return null;
  const efin = m[1] ?? '';
  const processingYear = Number(m[2]);
  const julianDay = Number(m[3]);
  const sequence = m[4] ?? '';
  const maxDay = isLeapYear(processingYear) ? DAYS_LEAP_YEAR : DAYS_COMMON_YEAR;
  if (julianDay < 1 || julianDay > maxDay) return null;
  return { submissionId, efin, processingYear, julianDay, sequence };
}

function extractCountersObject(raw: unknown, ledgerPath: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || !('counters' in raw)) {
    fail('INVALID_INPUT', `Corrupt SubmissionId sequence ledger at ${ledgerPath}.`);
  }
  const counters = (raw as { counters?: unknown }).counters;
  if (typeof counters !== 'object' || counters === null) {
    fail('INVALID_INPUT', `Corrupt counters map in ${ledgerPath}.`);
  }
  return counters as Record<string, unknown>;
}

function loadSequenceLedger(ledgerPath: string): Map<string, number> {
  const raw = readJsonFileOrNull(ledgerPath);
  const map = new Map<string, number>();
  if (raw === null) return map;
  const counters = extractCountersObject(raw, ledgerPath);
  for (const [k, v] of Object.entries(counters)) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0) map.set(k, v);
  }
  return map;
}

/**
 * Allocate the next unique 20-char SubmissionId for an EFIN and filing date,
 * persisting the per-EFIN daily counter atomically on disk (FM-006, FM-031).
 */
export function allocateSubmissionId(options: {
  readonly stateDir: string;
  readonly efin: string;
  readonly filingDate: string | Date;
}): string {
  const safeRoot = ensureSafeDir(options.stateDir);
  const ledgerPath = assertContainedPath(safeRoot, join(safeRoot, 'submission-id-seq.json'));
  const { year, julianDay } = computeJulianDay(options.filingDate);
  const key = `${options.efin}:${year}:${String(julianDay).padStart(3, '0')}`;
  const counters = loadSequenceLedger(ledgerPath);
  const next = (counters.get(key) ?? 0) + 1;
  const submissionId = formatSubmissionId({ efin: options.efin, processingYear: year, julianDay, sequenceNumber: next });
  counters.set(key, next);
  const serialized: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const [k, v] of counters.entries()) serialized[k] = v;
  writeJsonAtomic(ledgerPath, { schemaVersion: 1, counters: serialized });
  return submissionId;
}
