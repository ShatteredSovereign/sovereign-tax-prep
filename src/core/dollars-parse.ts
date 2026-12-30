/**
 * Parse ordinary dollar amounts typed by a preparer into integer cents (FM-023, FM-029).
 * Accepts optional $, thousands commas, and a leading minus. Rejects NaN, Infinity, and extra decimals.
 */
import { fail } from './errors.ts';
import { assertCents, type Cents } from './money.ts';
import { sanitizeText } from './sanitizer.ts';

const MAX_AMOUNT_CHARACTERS = 64;

const DOLLAR_RE = /^-?\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/;

function splitDollars(clean: string): { readonly negative: boolean; readonly whole: string; readonly frac: string } {
  const negative = clean.startsWith('-');
  const unsigned = (negative ? clean.slice(1) : clean).replaceAll('$', '').replaceAll(',', '');
  const dot = unsigned.indexOf('.');
  if (dot < 0) return { negative, whole: unsigned, frac: '00' };
  const fracRaw = unsigned.slice(dot + 1);
  const frac = fracRaw.length === 1 ? `${fracRaw}0` : fracRaw;
  return { negative, whole: unsigned.slice(0, dot), frac };
}

function parseDollarNumber(raw: number, label: string): Cents {
  if (!Number.isFinite(raw)) fail('INVALID_INPUT', `${label} must be a finite dollar amount.`);
  return assertCents(Math.round(raw * 100), label);
}

function parseDollarString(raw: string, label: string): Cents {
  // Joining digits across invisible controls can silently change a pasted amount.
  if (raw.length > MAX_AMOUNT_CHARACTERS || sanitizeText(raw) !== raw.trim()) {
    fail('INVALID_INPUT', label + ' contains hidden characters or is too long.');
  }
  const clean = raw.trim();
  if (['', '-', '$'].includes(clean)) return 0;
  if (!DOLLAR_RE.test(clean)) fail('INVALID_INPUT', `${label} is not a dollar amount: ${raw}`);
  const parts = splitDollars(clean);
  const cents = Number(parts.whole) * 100 + Number(parts.frac);
  if (!Number.isSafeInteger(cents)) fail('INVALID_INPUT', `${label} is outside the safe cent range.`);
  return parts.negative ? -cents : cents;
}

/** Parse a dollar string or finite number into signed integer cents. Empty input is $0.00. */
export function parseDollarAmountToCents(raw: unknown, label = 'amount'): Cents {
  if (raw === undefined || raw === null || raw === '') return 0;
  if (typeof raw === 'number') return parseDollarNumber(raw, label);
  if (typeof raw !== 'string') fail('INVALID_INPUT', `${label} must be a dollar amount.`);
  return parseDollarString(raw, label);
}

/** Format integer cents as a plain dollar string with two decimals (no $). */
export function formatCentsAsDollars(cents: Cents): string {
  const value = assertCents(cents, 'cents');
  const negative = value < 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${String(whole)}.${frac}`;
}
