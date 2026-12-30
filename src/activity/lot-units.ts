/** Fixed point lot quantities. No floating-point round trips during splits or transfers. */
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';

const SCALE = 100_000_000n;

function scaled(raw: string): bigint {
  const match = /^(\d{1,16})(?:\.(\d{1,8}))?$/.exec(raw);
  if (!match) fail('INVALID_INPUT', 'Enter a decimal quantity or price with up to eight decimal places.');
  return BigInt(match[1] ?? '') * SCALE + BigInt((match[2] ?? '').padEnd(8, '0'));
}

/** Exchange exports may use a negative quantity for a disposition. */
export function units(raw: string): bigint {
  const value = scaled(raw.replace(/^[-+]/, ''));
  if (value === 0n) fail('INVALID_INPUT', 'A lot needs a nonzero quantity.');
  return value;
}

/** Always return decimal notation, including for one satoshi. */
export function quantityText(value: bigint): string {
  const fraction = String(value % SCALE).padStart(8, '0').replace(/0+$/, '');
  return String(value / SCALE) + (fraction ? '.' + fraction : '');
}

function roundedCents(value: bigint, divisor: bigint): Cents {
  const rounding = value < 0n ? -(divisor / 2n) : divisor / 2n;
  return assertCents(Number((value + rounding) / divisor), 'lot amount');
}

/** Round to nearest cent, half up. The remaining lot retains the exact residual. */
export function allocate(amount: Cents, take: bigint, total: bigint): Cents {
  return roundedCents(BigInt(assertCents(amount, 'lot amount')) * take, total);
}

/** Value a receipt at the documented unit price. Missing quotes stay unknown. */
export function marketValue(quantity: string, price: string): Cents | undefined {
  if (!price) return undefined;
  const quote = scaled(price);
  if (quote === 0n) return undefined;
  return roundedCents(units(quantity) * quote * 100n, SCALE * SCALE);
}
