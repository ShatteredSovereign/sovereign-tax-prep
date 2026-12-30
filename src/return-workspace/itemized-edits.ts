/** Annual Schedule A entries shared by the dollar workpaper and the local save route. */
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { sumCents } from '../core/money.ts';
import type { ScheduleAInput } from '../federal/types.ts';
import type { ReturnWorkspace } from './types.ts';

const FIRST_NONITEMIZER_YEAR = 2026;

/** Only amounts that can be attributed to individual lines are editable here. */
export const ITEMIZED_FIELDS = [
  ['medicalExpenses', '1 · Eligible unreimbursed medical and dental expenses ($)'],
  ['incomeOrSalesTax', '5a · State and local income tax paid, including withholding ($)'],
  ['realEstateTax', '5b · Personal real estate tax ($)'],
  ['personalPropertyTax', '5c · Personal property tax based on value ($)'],
  ['deductible1098Interest', '8a · Deductible Form 1098 mortgage interest and points ($)'],
  ['eligibleCashGifts', '11 · Eligible cash gifts after contribution limits, through 2025 ($)'],
] as const;

type Field = typeof ITEMIZED_FIELDS[number][0];
type Entries = Partial<Record<`${Field}Cents`, number>>;

function sourceDollars(raw: unknown, label: string): number | undefined {
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Save the complete Schedule A workpaper.');
  const value = raw.trim();
  if (value === '') return undefined;
  if (!/\d/.test(value)) fail('INVALID_INPUT', 'Enter a dollar amount or leave the field blank.');
  const cents = parseDollarAmountToCents(value, label);
  if (cents < 0) fail('INVALID_INPUT', 'Schedule A expenses cannot be negative.');
  return cents;
}

function parseItemized(body: Partial<Record<Field, unknown>>): Entries {
  const entries: Entries = {};
  for (const [key, label] of ITEMIZED_FIELDS) {
    const cents = sourceDollars(body[key], label);
    if (cents !== undefined) entries[`${key}Cents`] = cents;
  }
  sumCents(Object.values(entries));
  return entries;
}

function hasAggregates(input: ScheduleAInput | undefined): boolean {
  return input?.stateAndLocalTaxesCents !== undefined || input?.mortgageInterestCents !== undefined
    || input?.charitableContributionsCents !== undefined;
}

/** Replace just this return year's itemization. Blank means no source entry. Zero is an explicit amount. */
export function saveItemized(ws: ReturnWorkspace, body: Partial<Record<Field, unknown>>): ReturnWorkspace {
  if (ws.form !== '1040') fail('INVALID_INPUT', 'Schedule A requires an individual return.');
  if (hasAggregates(ws.individual.scheduleA)) fail('INVALID_INPUT', 'Review imported aggregate deductions before replacing them.');
  const scheduleA = parseItemized(body);
  if (ws.taxYear >= FIRST_NONITEMIZER_YEAR && scheduleA.eligibleCashGiftsCents !== undefined) {
    fail('INVALID_INPUT', 'Review 2026 gifts separately, including the potential Form 1040 line 12f deduction.');
  }
  const individual = { ...ws.individual };
  if (Object.keys(scheduleA).length === 0) delete individual.scheduleA;
  else individual.scheduleA = scheduleA;
  return {
    ...ws, individual,
    audit: [...ws.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Schedule A' }],
  };
}
