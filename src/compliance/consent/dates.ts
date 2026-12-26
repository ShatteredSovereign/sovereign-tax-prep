/**
 * Calendar-date helpers for consent duration (Treas. Reg. section 301.7216-3(b)(5): one year from signature
 * when no duration is specified). Expiry is inclusive: a consent is valid through its expiresOn date.
 */

/** Add one calendar year to a YYYY-MM-DD date; Feb 29 rolls to Feb 28 in a non-leap year. */
export function addOneYear(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const year = (y ?? 0) + 1;
  const month = m ?? 1;
  let day = d ?? 1;
  if (month === FEBRUARY && day === LEAP_DAY && !isLeap(year)) day = LEAP_DAY - 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const GREGORIAN_CYCLE_YEARS = 400;
const CENTURY_YEARS = 100;
const LEAP_CYCLE_YEARS = 4;
const FEBRUARY = 2;
const LEAP_DAY = 29;

function isLeap(year: number): boolean {
  return (year % LEAP_CYCLE_YEARS === 0 && year % CENTURY_YEARS !== 0) || year % GREGORIAN_CYCLE_YEARS === 0;
}

/** Add days to a YYYY-MM-DD date (UTC arithmetic). */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Extract the calendar date from an ISO timestamp. The date portion is used as written, so callers
 * pass a timestamp carrying the firm's local UTC offset (e.g. 2027-01-10T23:30:00-06:00).
 */
export function calendarDateOf(now: unknown): string | undefined {
  if (typeof now !== 'string') return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})(?:$|T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$)/.exec(now);
  return m?.[1];
}
