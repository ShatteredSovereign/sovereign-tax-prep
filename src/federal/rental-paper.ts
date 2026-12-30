/** Annual Schedule E Part I evidence. Absence means unknown, including on an inherited property. */
import type { Cents } from '../core/money.ts';

/** Questions A and B appear once per return, regardless of the number of properties. */
export interface RentalQuestions {
  readonly required1099?: boolean;
  readonly filed1099?: boolean;
}

/** The split 2026 fields supplement the full property address used by the asset register. */
export interface RentalAddress {
  readonly street?: string;
  readonly unit?: string;
  readonly city?: string;
  readonly state?: string;
  readonly zip?: string;
}

/** Cash line 19 can have several descriptions. Direct amounts already exclude personal use. */
export interface RentalExpenseItem {
  readonly line: string;
  readonly label?: string;
  readonly sharedCents?: Cents;
  readonly directCents?: Cents;
}

/** Optional independent control totals. Omitted totals are derived from the annual items. */
export interface RentalTotals {
  readonly mortgageInterestCents?: Cents;
  readonly taxesInsuranceCents?: Cents;
  readonly sharedCents?: Cents;
  readonly directCents?: Cents;
}

/** Keep the annual review tied to its edition, gross amounts and days of use. */
export interface RentalPaper {
  readonly year: number;
  readonly address?: RentalAddress;
  readonly propertyType?: string;
  readonly typeDescription?: string;
  readonly qjv?: boolean;
  readonly reviewed: boolean;
  readonly rentalDays?: number;
  readonly personalDays?: number;
  readonly rentsCents?: Cents;
  readonly totals: RentalTotals;
  readonly items: readonly RentalExpenseItem[];
}

// IRS Schedule E Part I. Royalties require a separate income and depletion source.
export const RENTAL_TYPES = [
  ['1', 'Single-family residence'], ['2', 'Multifamily residence'], ['3', 'Vacation or short-term rental'],
  ['4', 'Commercial'], ['5', 'Land'], ['7', 'Self-rental'], ['8', 'Other'],
] as const;

export const RENTAL_SPLIT_YEAR = 2026;
export const MAX_RENTAL_ITEMS = 200;

/** Line 18 comes only from depreciation. The 2026 vehicle line accepts the business share once. */
export function rentalExpenseLines(year: number): readonly (readonly [string, string])[] {
  const interest = year === RENTAL_SPLIT_YEAR
    ? [['13a', 'Vehicle loan interest'], ['13b', 'Other interest']] as const
    : [['13', 'Other interest']] as const;
  return [
    ['5', 'Advertising'], ['6', 'Auto and travel'], ['7', 'Cleaning and maintenance'],
    ['8', 'Commissions'], ['9', 'Insurance'], ['10', 'Legal and professional fees'],
    ['11', 'Management fees'], ['12', 'Mortgage interest paid to banks, etc.'], ...interest,
    ['14', 'Repairs'], ['15', 'Supplies'], ['16', 'Taxes'], ['17', 'Utilities'], ['19', 'Other'],
  ];
}
