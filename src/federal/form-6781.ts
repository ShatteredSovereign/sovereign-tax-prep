/**
 * Form 6781 — Section 1256 Contracts and Straddles.
 * Net §1256 gain or loss is split 40% short-term / 60% long-term into Schedule D.
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, sumCents, type Cents } from '../core/money.ts';
import type { Form6781Input } from './types.ts';

const SHORT_TERM_1256_BPS = 4_000;

function accountAmount(row: NonNullable<Form6781Input['accounts']>[number]): Cents {
  if (!row.description.trim()) fail('INVALID_INPUT', 'Identify each Form 6781 account or transaction.');
  return assertCents(row.gainLossCents, 'Form 6781 line 1');
}

/** IRS Form 6781, Part I, lines 1–7. No box D carryback election is applied. */
export function section1256Totals(
  accounts: NonNullable<Form6781Input['accounts']>,
  adjustment?: Form6781Input['adjustment'],
) {
  if (!accounts.length) fail('INVALID_INPUT', 'Enter an account or transaction for Form 6781.');
  const signed = accounts.map(accountAmount);
  if (adjustment && !adjustment.explanation.trim()) fail('INVALID_INPUT', 'Explain the Form 1099-B adjustment.');
  const lossCents = sumCents(signed.filter(amount => amount < 0));
  const gainCents = sumCents(signed.filter(amount => amount > 0));
  const line3 = sumCents([gainCents, lossCents]);
  const line4 = adjustment?.amountCents ?? 0;
  const line5 = sumCents([line3, line4]);
  return { lossCents, gainCents, line3, line4, line5, line7: line5 };
}

/** Type `Form6781Result`. */
export interface Form6781Result {
  readonly section1256GainLossCents: Cents;
  readonly shortTermCents: Cents;
  readonly longTermCents: Cents;
}

/** Split a §1256 net amount 40% short-term and 60% long-term with exact-cent remainder on the long-term side. */
export function splitSection1256GainLoss(gainLossCents: Cents): Form6781Result {
  const total = assertCents(gainLossCents, 'section1256GainLossCents');
  const shortTermCents = applyRateBps(Math.abs(total), SHORT_TERM_1256_BPS) * (total < 0 ? -1 : 1);
  return {
    section1256GainLossCents: total,
    shortTermCents,
    longTermCents: total - shortTermCents,
  };
}

/** Compute Form 6781 when §1256 contracts are present. */
export function computeForm6781(input: Form6781Input | undefined): Form6781Result | null {
  if (input === undefined) return null;
  if (input.accounts) {
    const { line7 } = section1256Totals(input.accounts, input.adjustment);
    if (line7 !== input.section1256GainLossCents) fail('INVALID_INPUT', 'Form 6781 entries disagree with the saved net amount.');
  } else if (input.adjustment) {
    fail('INVALID_INPUT', 'Use account detail for a Form 1099-B adjustment.');
  }
  return splitSection1256GainLoss(input.section1256GainLossCents);
}
