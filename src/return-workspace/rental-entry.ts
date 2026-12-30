/** Parse ordinary dollar inputs for one rental property without losing unentered values. */
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { sumCents } from '../core/money.ts';
import { assertSafeJsonObject, sanitizeText } from '../core/sanitizer.ts';
import { rentalShare, validateRentalUse } from '../federal/rental-assets.ts';
import {
  MAX_RENTAL_ITEMS, RENTAL_SPLIT_YEAR, RENTAL_TYPES, rentalExpenseLines, type RentalExpenseItem, type RentalPaper, type RentalQuestions,
} from '../federal/rental-paper.ts';
import type { ScheduleEPropertyInput } from '../federal/types.ts';
import { allocateRentalCash } from './rental-expenses.ts';
import { rentalAmounts } from './rental-itemization.ts';

const MAX_TEXT = 200;

/** Dollar values are converted only at this boundary. */
export interface PropertyInput {
  readonly originalAddress?: unknown;
  readonly rentalId?: unknown;
  readonly stayCount?: unknown;
  readonly participationEvidence?: unknown;
  readonly participationReviewed?: unknown;
  readonly propertyAddress: string;
  readonly rents: unknown;
  readonly expenses: unknown;
  readonly mortgageInterest?: unknown;
  readonly taxesInsurance?: unknown;
  readonly depreciation?: unknown;
  readonly passive: boolean;
  readonly activeParticipation?: boolean;
  readonly rentalDays?: unknown;
  readonly personalDays?: unknown;
  readonly directExpenses?: unknown;
  readonly draws?: unknown;
  readonly rentalPaper?: unknown;
}

function dayCount(value: unknown) {
  if (value === undefined || (typeof value === 'string' && !value.trim())) return undefined;
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value);
  fail('INVALID_INPUT', 'Enter days and stays as whole numbers.');
}

/** Net owner transfers may be signed. A missing entry is never evidence of zero. */
export function rentalDollars(value: unknown, label: string) {
  if (value === undefined || (typeof value === 'string' && !value.trim())) return undefined;
  if (value === null || (typeof value === 'string' && !/\d/.test(value))) fail('INVALID_INPUT', 'Enter ' + label + ', zero, or leave it blank.');
  return parseDollarAmountToCents(value, label);
}

function amount(value: unknown, label: string) {
  const cents = rentalDollars(typeof value === 'number' ? String(value) : value, label);
  if (cents !== undefined && cents < 0) fail('INVALID_INPUT', 'Use a nonnegative amount for ' + label + '.');
  return cents;
}

function text(value: unknown) {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.length > MAX_TEXT || sanitizeText(value) !== value.trim()) {
    fail('INVALID_INPUT', 'Check the length and characters of the rental entry.');
  }
  return value.trim() || undefined;
}

function choice(input: unknown) {
  if (input === undefined || input === '') return undefined;
  if (input === 'yes') return true;
  if (input === 'no') return false;
  fail('INVALID_INPUT', 'Choose yes, no, or leave the question unanswered.');
}

/** Filing information is conditional on having reportable payments. */
export function rentalQuestions(required: unknown, filed: unknown): RentalQuestions {
  const required1099 = choice(required);
  const filed1099 = choice(filed);
  if (required1099 !== true && filed1099 !== undefined) fail('INVALID_INPUT', 'Answer B only when A is yes.');
  return { required1099, filed1099 };
}

function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_INPUT', 'Check the rental details.');
  return { ...value };
}

function propertyInfo(raw: Record<string, unknown>) {
  const propertyType = text(raw['propertyType']);
  if (propertyType && !RENTAL_TYPES.some(([code]) => code === propertyType)) {
    fail('INVALID_INPUT', 'Choose a rental property type. Royalties require separate reporting.');
  }
  const typeDescription = text(raw['typeDescription']);
  if ((propertyType === '8') !== !!typeDescription) fail('INVALID_INPUT', 'Enter a property description only for type 8.');
  return { propertyType, typeDescription, qjv: choice(raw['qjv']) };
}

function validateLocation(year: number, state?: string, zip?: string) {
  if (year !== RENTAL_SPLIT_YEAR) fail('INVALID_INPUT', 'Use the full address for this year.');
  if (state && !/^[A-Z]{2}$/.test(state)) fail('INVALID_INPUT', 'Enter a two-letter state.');
  if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) fail('INVALID_INPUT', 'Enter a ZIP code or ZIP+4.');
}

function addressFields(value: unknown, year: number) {
  if (value === undefined) return undefined;
  const raw = fields(value);
  const street = text(raw['street']);
  const unit = text(raw['unit']);
  const city = text(raw['city']);
  const state = text(raw['state'])?.toUpperCase();
  const zip = text(raw['zip']);
  if (![street, unit, city, state, zip].some(Boolean)) return undefined;
  validateLocation(year, state, zip);
  return { street, unit, city, state, zip };
}

function expenseRow(raw: Record<string, unknown>, line: string): RentalExpenseItem | undefined {
  const label = text(raw['label']);
  const sharedCents = amount(raw['shared'], 'shared expenses on line ' + line);
  const directCents = amount(raw['direct'], 'rental-only expenses on line ' + line);
  const missing = sharedCents === undefined && directCents === undefined;
  if (!label && missing) return undefined;
  if (line === '13a' && sharedCents !== undefined) fail('INVALID_INPUT', 'Enter only the deductible rental share of vehicle loan interest.');
  if ((line === '19') !== !!label) fail('INVALID_INPUT', 'Describe each expense on line 19 only.');
  if (missing) fail('INVALID_INPUT', 'Enter an amount for the line 19 item.');
  return { line, label, sharedCents, directCents };
}

function uniqueLine(value: unknown, allowed: Set<string>) {
  const line = text(value);
  if (!line || !allowed.has(line)) fail('INVALID_INPUT', 'Duplicate or unavailable expense line for this tax year.');
  if (line !== '19') allowed.delete(line);
  return line;
}

function expenseItems(value: unknown, year: number) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_RENTAL_ITEMS) fail('INVALID_INPUT', 'Check the number of rental items.');
  const rank = new Map<string, number>(rentalExpenseLines(year).map(([line], i) => [line, i]));
  const allowed = new Set(rank.keys());
  const items: RentalExpenseItem[] = [];
  for (const entry of value) {
    const raw = fields(entry);
    const row = expenseRow(raw, uniqueLine(raw['line'], allowed));
    if (row) items.push(row);
  }
  // Keep the same cumulative rounding order on entry, reload and resave.
  return items.sort((a, b) => (rank.get(a.line) ?? 0) - (rank.get(b.line) ?? 0));
}

function annualDetails(value: unknown, year: number) {
  if (value === undefined) return { year, reviewed: false, items: [] };
  assertSafeJsonObject(value);
  const raw = fields(value);
  if (raw['year'] !== year) fail('INVALID_INPUT', 'Reopen this property in the selected tax year.');
  return {
    year, ...propertyInfo(raw), address: addressFields(raw['address'], year),
    reviewed: raw['reviewed'] === true, items: expenseItems(raw['items'], year),
  };
}

function sourcePaper(input: PropertyInput, year: number): RentalPaper {
  return {
    ...annualDetails(input.rentalPaper, year),
    rentsCents: amount(input.rents, 'rents'), rentalDays: dayCount(input.rentalDays), personalDays: dayCount(input.personalDays),
    totals: {
      sharedCents: amount(input.expenses, 'shared expenses'),
      mortgageInterestCents: amount(input.mortgageInterest, 'mortgage interest'),
      taxesInsuranceCents: amount(input.taxesInsurance, 'taxes and insurance'),
      directCents: amount(input.directExpenses, 'rental-only expenses'),
    },
  };
}

/** Keep annual evidence separate from the derived inputs consumed by tax and cash flow. */
export function propertyAmounts(input: PropertyInput, year: number): ScheduleEPropertyInput {
  const rentalPaper = sourcePaper(input, year);
  const { rentalDays, personalDays, rentsCents } = rentalPaper;
  const usage = { rentalDays, personalDays, stayCount: dayCount(input.stayCount) };
  validateRentalUse(usage, year);
  const draws = rentalDollars(input.draws, 'owner draws and personal charges');
  const manualDepreciationCents = amount(input.depreciation, 'depreciation');
  const cashExpenses = { ...rentalAmounts(rentalPaper), drawsCents: draws ?? 0, drawsEntered: draws !== undefined };
  const cash = allocateRentalCash(cashExpenses, usage);
  return {
    propertyAddress: sanitizeText(input.propertyAddress),
    rentsReceivedCents: rentsCents ?? 0,
    expensesCents: sumCents([cash.deductibleCents, rentalShare(manualDepreciationCents ?? 0, usage)]),
    ...usage, manualDepreciationCents, cashExpenses, rentalPaper,
    participationEvidence: typeof input.participationEvidence === 'string' ? sanitizeText(input.participationEvidence) || undefined : undefined,
    passiveActivity: input.passive,
    activeParticipation: input.passive && (input.activeParticipation ?? true),
  };
}
