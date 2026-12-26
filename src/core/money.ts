/**
 * Deterministic integer-cent money math (FM-023, FM-029).
 * Every monetary value is an integer number of US cents.
 */
import { fail } from './errors.ts';

const HALF_DOLLAR_CENTS = 50;
const BASIS_POINTS_DIVISOR = 10_000;

/** Signed integer US cents. */
export type Cents = number;

/** Type `RateBracket`. */
export interface RateBracket {
  readonly upToCents: Cents | null;
  readonly rateBps: number; // basis points: 1000 = 10%, 10000 = 100%
}

/** Validate that a value is a finite safe integer number of cents. */
export function assertCents(value: number, label = 'amount'): Cents {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
    fail('INVALID_INPUT', `${label} must be a finite safe integer (cents); received ${String(value)}`);
  }
  return value;
}

/** Convert whole US dollars to integer cents. */
export function dollars(wholeDollars: number): Cents {
  if (!Number.isFinite(wholeDollars) || !Number.isSafeInteger(wholeDollars)) {
    fail('INVALID_INPUT', `wholeDollars must be a finite safe integer; received ${String(wholeDollars)}`);
  }
  const cents = wholeDollars * 100;
  return assertCents(cents, 'dollars');
}

/** Round integer cents to nearest whole dollar (IRS half-up rule) returning whole dollars. */
export function toWholeDollars(cents: Cents): number {
  assertCents(cents, 'cents');
  const sign = cents < 0 ? -1 : 1;
  const abs = Math.abs(cents);
  return sign * Math.floor((abs + HALF_DOLLAR_CENTS) / 100);
}

/** Round integer cents to nearest whole dollar expressed in cents. */
export function roundToDollarCents(cents: Cents): Cents {
  return toWholeDollars(cents) * 100;
}

/** Multiply cents by a rate in basis points (e.g., 1200 = 12%, 185 = 1.85%). */
export function applyRateBps(amountCents: Cents, rateBps: number): Cents {
  assertCents(amountCents, 'amountCents');
  if (!Number.isFinite(rateBps) || rateBps < 0) {
    fail('INVALID_INPUT', `rateBps must be a finite non-negative number; received ${String(rateBps)}`);
  }
  return Math.round((amountCents * rateBps) / BASIS_POINTS_DIVISOR);
}

/** Sum an array of integer cent values with overflow safety. */
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const v of values) {
    total = assertCents(total + assertCents(v, 'item'), 'sum');
  }
  return total;
}

/** Clamp a cent value at zero minimum. */
export function clampMinZero(cents: Cents): Cents {
  assertCents(cents, 'cents');
  return cents < 0 ? 0 : cents;
}

/** Compute progressive tax across sorted brackets (in basis points). */
export function computeBracketTax(taxableCents: Cents, brackets: readonly RateBracket[]): Cents {
  const base = clampMinZero(taxableCents);
  if (base === 0) return 0;
  let tax = 0;
  let floor = 0;
  for (const b of brackets) {
    const ceiling = b.upToCents === null ? base : Math.min(base, b.upToCents);
    if (ceiling > floor) {
      tax += applyRateBps(ceiling - floor, b.rateBps);
      floor = ceiling;
    }
    if (floor >= base) break;
  }
  return assertCents(tax, 'bracketTax');
}

/** Format integer cents as human-readable USD string (e.g. "$1,234.56" or "-$50.00"). */
export function formatUsd(cents: Cents): string {
  assertCents(cents, 'cents');
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const formatted = whole.toLocaleString('en-US');
  return `${neg ? '-' : ''}$${formatted}.${frac}`;
}
