/**
 * Deterministic federal & Louisiana statutory filing-deadline calendar.
 * Weekend rollover plus the District of Columbia Emancipation Day rule (IRC section 7503):
 * April 16 is a DC legal holiday; if it falls on Saturday it is observed Friday April 15,
 * which pushes an April 15 federal due date to the next business day.
 * Dates are plain ISO calendar dates (YYYY-MM-DD) computed in UTC, never local time.
 */
import { fail } from '../core/errors.ts';

/** Return types tracked by the busy-season deadline board. */
export type DeadlineReturnType = '1040' | '1041' | '1065' | '1120' | '1120S' | 'IT-540' | 'IT-540B';

/** Jurisdiction that sets the statutory deadline. */
export type DeadlineJurisdiction = 'federal' | 'louisiana';

/** Statutory and adjusted deadlines for one return type and tax year. */
export interface StatutoryDeadline {
  readonly returnType: DeadlineReturnType;
  readonly taxYear: number;
  readonly jurisdiction: DeadlineJurisdiction;
  readonly statutoryOriginalDueDate: string;
  readonly originalDueDate: string;
  readonly statutoryExtendedDueDate: string;
  readonly extendedDueDate: string;
  readonly extensionForm: '4868' | '7004' | 'R-2868';
  readonly adjustments: readonly string[];
}

interface DeadlineRule {
  readonly jurisdiction: DeadlineJurisdiction;
  readonly original: readonly [number, number];
  readonly extended: readonly [number, number];
  readonly extensionForm: '4868' | '7004' | 'R-2868';
}

const MARCH_15: DeadlineRule = { jurisdiction: 'federal', original: [3, 15], extended: [9, 15], extensionForm: '7004' };
const APRIL_15: DeadlineRule = { jurisdiction: 'federal', original: [4, 15], extended: [10, 15], extensionForm: '7004' };
const LA_MAY_15: DeadlineRule = { jurisdiction: 'louisiana', original: [5, 15], extended: [11, 15], extensionForm: 'R-2868' };

const RULES: ReadonlyMap<DeadlineReturnType, DeadlineRule> = new Map<DeadlineReturnType, DeadlineRule>([
  ['1065', MARCH_15],
  ['1120S', MARCH_15],
  ['1040', { ...APRIL_15, extensionForm: '4868' }],
  ['1041', APRIL_15],
  ['1120', APRIL_15],
  ['IT-540', LA_MAY_15],
  ['IT-540B', LA_MAY_15],
]);

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_TAX_YEAR = 2000;
const MAX_TAX_YEAR = 2100;

/** All supported deadline return types. */
export const DEADLINE_RETURN_TYPES: readonly DeadlineReturnType[] = [...RULES.keys()];

/** Validate a tax year is an integer within the supported range. */
export function assertTaxYear(taxYear: number): number {
  if (!Number.isInteger(taxYear) || taxYear < MIN_TAX_YEAR || taxYear > MAX_TAX_YEAR) {
    fail('INVALID_INPUT', `taxYear must be an integer from ${MIN_TAX_YEAR} to ${MAX_TAX_YEAR}; received ${String(taxYear)}`);
  }
  return taxYear;
}

/** Parse a strict ISO calendar date (YYYY-MM-DD) to UTC epoch ms; rejects impossible dates. */
export function parseIsoDate(value: string, label = 'date'): number {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    fail('INVALID_INPUT', `${label} must be an ISO calendar date (YYYY-MM-DD); received ${value}`);
  }
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    fail('INVALID_INPUT', `${label} is not a real calendar date: ${value}`);
  }
  return ms;
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseIsoDate(to, 'to') - parseIsoDate(from, 'from')) / DAY_MS);
}

function isoOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function dayOfWeek(ms: number): number {
  return new Date(ms).getUTCDay();
}

/** Observed date of DC Emancipation Day (April 16) for a calendar year. */
export function observedEmancipationDay(year: number): string {
  const ms = Date.UTC(year, 3, 16);
  const dow = dayOfWeek(ms);
  if (dow === 6) return isoOf(ms - DAY_MS);
  if (dow === 0) return isoOf(ms + DAY_MS);
  return isoOf(ms);
}

function holidayReason(ms: number): string | null {
  const iso = isoOf(ms);
  const year = new Date(ms).getUTCFullYear();
  if (iso === observedEmancipationDay(year)) return `DC Emancipation Day observed ${iso}`;
  return null;
}

/** Roll a statutory date forward past Saturdays, Sundays, and DC Emancipation Day. */
export function adjustForWeekendsAndHolidays(iso: string): { readonly date: string; readonly reasons: readonly string[] } {
  let ms = parseIsoDate(iso);
  const reasons: string[] = [];
  for (let guard = 0; guard < 10; guard += 1) {
    const dow = dayOfWeek(ms);
    if (dow === 6 || dow === 0) {
      reasons.push(`${isoOf(ms)} falls on a ${dow === 6 ? 'Saturday' : 'Sunday'}`);
      ms += DAY_MS;
      continue;
    }
    const holiday = holidayReason(ms);
    if (holiday === null) return { date: isoOf(ms), reasons };
    reasons.push(holiday);
    ms += DAY_MS;
  }
  return fail('INVALID_INPUT', `Deadline adjustment did not converge for ${iso}`);
}

function adjusted(year: number, md: readonly [number, number]): { date: string; statutory: string; reasons: readonly string[] } {
  const statutory = isoOf(Date.UTC(year, md[0] - 1, md[1]));
  const rolled = adjustForWeekendsAndHolidays(statutory);
  return { date: rolled.date, statutory, reasons: rolled.reasons };
}

/** Compute statutory and adjusted original/extended deadlines for a return type and tax year. */
export function statutoryDeadline(returnType: DeadlineReturnType, taxYear: number): StatutoryDeadline {
  const rule = RULES.get(returnType);
  if (!rule) fail('INVALID_INPUT', `Unsupported return type: ${returnType}`);
  assertTaxYear(taxYear);
  const filingYear = taxYear + 1;
  const original = adjusted(filingYear, rule.original);
  const extended = adjusted(filingYear, rule.extended);
  return {
    returnType,
    taxYear,
    jurisdiction: rule.jurisdiction,
    statutoryOriginalDueDate: original.statutory,
    originalDueDate: original.date,
    statutoryExtendedDueDate: extended.statutory,
    extendedDueDate: extended.date,
    extensionForm: rule.extensionForm,
    adjustments: [...original.reasons, ...extended.reasons],
  };
}
