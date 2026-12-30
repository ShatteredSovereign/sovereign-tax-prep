/**
 * Calendar-year GDS MACRS for ordinary equipment and residential and commercial
 * real property. Callers supply business-use basis and an allowed §179 election.
 * See https://www.irs.gov/publications/p946, chapters 2–4 and Appendix A.
 */
import { fail } from '../core/errors.ts';
import { assertCalendarDate } from '../core/identity.ts';
import { assertCents, type Cents } from '../core/money.ts';
import { macrsRates, RATE_SCALE, type MacrsLife } from './macrs-tables.ts';

interface BasisInput {
  readonly placedInService: string;
  readonly costCents: Cents;
  readonly recoveryYears: MacrsLife;
  readonly section179Cents?: Cents;
  readonly dateSold?: string;
}

interface AssetInput extends BasisInput {
  readonly taxYear: number;
  readonly section179Cents: Cents;
  readonly electOutOfBonus: boolean;
  readonly electReducedBonus2025?: boolean;
  readonly acquisitionDate?: string;
  /** Includes original §179, bonus, and regular depreciation through the prior year. */
  readonly priorAccumulatedCents?: Cents;
  /** The convention established in the year placed in service. */
  readonly midQuarter: boolean;
}

interface Depreciation {
  readonly section179Cents: Cents;
  readonly bonusCents: Cents;
  readonly macrsCents: Cents;
  readonly totalCents: Cents;
}

const NO_DEDUCTION: Depreciation = Object.freeze({
  section179Cents: 0, bonusCents: 0, macrsCents: 0, totalCents: 0,
});
const BONUS_START = '2017-09-28';
const RESTORATION = '2025-01-20';
const TRANSITION_YEAR = 2025;
const FIRST_PHASE_DOWN_YEAR = 2023;
const FOUR_DIGIT_YEAR_LIMIT = 9999;
const FULL_BPS = 10_000;
const TRANSITION_BPS = 4000;
const PHASE_DOWN: ReadonlyMap<number, number> = new Map([
  [2023, 8000], [2024, 6000], [TRANSITION_YEAR, TRANSITION_BPS], [2026, 2000],
]);
const HALF_MONTHS = 24;
const FOURTH_QUARTER_START = 10;
const RESIDENTIAL = 27.5;
const COMMERCIAL = 39;

function monthOf(iso: string): number {
  return Number(iso.slice(5, 7));
}

function yearOf(iso: string): number {
  return Number(iso.slice(0, 4));
}

function validateYear(year: number): void {
  if (!Number.isInteger(year) || year < 1 || year > FOUR_DIGIT_YEAR_LIMIT) fail('INVALID_INPUT', 'Enter a valid tax year.');
}

function validateAcquisition(placed: string, acquired: string): void {
  assertCalendarDate(acquired, 'acquisitionDate');
  if (acquired > placed) fail('INVALID_INPUT', 'Acquisition cannot follow the date placed in service.');
}

/**
 * Ordinary qualifying equipment only. A separate acquisition date preserves
 * pre-restoration contracts. See https://www.irs.gov/irb/2026-13_IRB.
 */
export function bonusRateBps(
  taxYear: number, placedInService: string, electOut: boolean, acquisitionDate = placedInService,
): number {
  validateYear(taxYear);
  assertCalendarDate(placedInService, 'placedInService');
  validateAcquisition(placedInService, acquisitionDate);
  if (electOut || taxYear !== yearOf(placedInService)) return 0;
  if (acquisitionDate < BONUS_START) fail('INVALID_INPUT', 'Review pre-September 28, 2017 bonus depreciation separately.');
  if (acquisitionDate >= RESTORATION || taxYear < FIRST_PHASE_DOWN_YEAR) return FULL_BPS;
  return PHASE_DOWN.get(taxYear) ?? 0;
}

/** Distinguish mid-month real property from the supported equipment classes. */
export function isRealProperty(life: MacrsLife): boolean {
  return life === RESIDENTIAL || life === COMMERCIAL;
}

/** After the rate boundary, the service date alone cannot establish bonus eligibility. */
export function needsBonusAcquisition(asset: Pick<AssetInput, 'recoveryYears' | 'placedInService' | 'electOutOfBonus' | 'costCents' | 'section179Cents'>): boolean {
  return !asset.electOutOfBonus && !isRealProperty(asset.recoveryYears)
    && asset.placedInService >= RESTORATION && asset.costCents > asset.section179Cents;
}

function validateAsset(asset: BasisInput): void {
  assertCalendarDate(asset.placedInService, 'placedInService');
  if (asset.dateSold !== undefined) {
    assertCalendarDate(asset.dateSold, 'dateSold');
    if (asset.dateSold < asset.placedInService) fail('INVALID_INPUT', 'Sale cannot precede placement in service.');
  }
  const cost = assertCents(asset.costCents, 'costCents');
  const section179 = assertCents(asset.section179Cents ?? 0, 'section179Cents');
  if (cost < 0 || section179 < 0 || section179 > cost) {
    fail('INVALID_INPUT', 'Cost and Section 179 must be nonnegative and Section 179 cannot exceed cost.');
  }
}

function sameYearSale(asset: BasisInput): boolean {
  return asset.dateSold !== undefined && yearOf(asset.dateSold) === yearOf(asset.placedInService);
}

/**
 * Strictly more than 40% of qualifying basis in the last quarter. Basis here
 * is after §179 and before bonus. BigInt preserves the threshold to the cent
 * even across a register whose total exceeds the safe integer range.
 */
export function midQuarterApplies(assets: readonly BasisInput[], taxYear: number): boolean {
  validateYear(taxYear);
  let total = 0n;
  let q4 = 0n;
  for (const asset of assets) {
    validateAsset(asset);
    if (yearOf(asset.placedInService) !== taxYear || sameYearSale(asset) || isRealProperty(asset.recoveryYears)) continue;
    const basis = BigInt(asset.costCents - (asset.section179Cents ?? 0));
    total += basis;
    if (monthOf(asset.placedInService) >= FOURTH_QUARTER_START) q4 += basis;
  }
  return q4 * 5n > total * 2n;
}

/** Round once to cents, half up, after any part-year adjustment. */
function prorate(cents: Cents, numerator: number, denominator: number): Cents {
  const divisor = BigInt(denominator);
  return Number((BigInt(cents) * BigInt(numerator) + divisor / 2n) / divisor);
}

function placementBonus(asset: AssetInput, placedYear: number): Cents {
  if (isRealProperty(asset.recoveryYears)) return 0;
  const rate = bonusRateBps(placedYear, asset.placedInService, asset.electOutOfBonus, asset.acquisitionDate);
  if (asset.electReducedBonus2025 && (placedYear !== TRANSITION_YEAR || rate !== FULL_BPS)) {
    fail('INVALID_INPUT', 'The 40% election requires eligible 2025 property receiving the restored 100% rate.');
  }
  return prorate(asset.costCents - asset.section179Cents, asset.electReducedBonus2025 ? TRANSITION_BPS : rate, FULL_BPS);
}

function midpoint(asset: AssetInput, month: number): number {
  if (isRealProperty(asset.recoveryYears)) return month * 2 - 1;
  if (asset.midQuarter) return Math.floor((month - 1) / 3) * 6 + 3;
  return HALF_MONTHS / 2;
}

/** 27½-year property reaches its final month six months after its placement anniversary. */
function finalPeriod(asset: AssetInput): number {
  const month = monthOf(asset.placedInService);
  const lastMonth = asset.recoveryYears === RESIDENTIAL ? (month + 5) % 12 + 1 : month;
  return midpoint(asset, lastMonth);
}

function salePeriod(asset: AssetInput): number {
  if (asset.dateSold === undefined || yearOf(asset.dateSold) !== asset.taxYear) return HALF_MONTHS;
  return midpoint(asset, monthOf(asset.dateSold));
}

function validatePrior(asset: AssetInput, placedYear: number): void {
  const prior = assertCents(asset.priorAccumulatedCents ?? 0, 'priorAccumulatedCents');
  if (prior < 0 || prior > asset.costCents || (prior > 0 && asset.taxYear <= placedYear)) {
    fail('INVALID_INPUT', 'Check accumulated depreciation against cost and the date placed in service.');
  }
}

function validateElections(asset: AssetInput): void {
  assertCents(asset.section179Cents, 'section179Cents');
  if (typeof asset.electOutOfBonus !== 'boolean' || typeof asset.midQuarter !== 'boolean' ||
      (asset.electReducedBonus2025 !== undefined && typeof asset.electReducedBonus2025 !== 'boolean')) {
    fail('INVALID_INPUT', 'Check the bonus election and MACRS convention.');
  }
  if (asset.acquisitionDate !== undefined) validateAcquisition(asset.placedInService, asset.acquisitionDate);
}

/** Prior allowed or allowable depreciation caps the deduction. A missing
 * carry-in must never create a catch-up deduction in the last year. */
function remainingBasis(basis: Cents, carriedBalance: Cents, rates: readonly number[], index: number): Cents {
  let remaining = basis;
  for (const rate of rates.slice(0, index)) {
    remaining = Math.max(0, remaining - prorate(basis, rate, RATE_SCALE));
  }
  return Math.min(remaining, carriedBalance);
}

function regularDepreciation(asset: AssetInput, basis: Cents, rates: readonly number[], index: number): Cents {
  const rate = rates[index];
  if (rate === undefined || basis === 0) return 0;
  const balance = asset.costCents - (asset.priorAccumulatedCents ?? 0);
  const remaining = remainingBasis(basis, balance, rates, index);
  const period = salePeriod(asset);
  if (index === rates.length - 1) {
    const last = finalPeriod(asset);
    return prorate(remaining, Math.min(period, last), last);
  }
  return Math.min(remaining, prorate(basis, rate * period, RATE_SCALE * HALF_MONTHS));
}

/** Compute only this year's deduction, keeping the placement-year basis adjustments. */
export function currentYearMacrsCents(input: AssetInput): Depreciation {
  validateYear(input.taxYear);
  validateAsset(input);
  validateElections(input);
  const placedYear = yearOf(input.placedInService);
  const index = input.taxYear - placedYear;
  validatePrior(input, placedYear);
  const rates = macrsRates(input.recoveryYears, monthOf(input.placedInService), input.midQuarter);
  if (index < 0 || index >= rates.length || sameYearSale(input)) return NO_DEDUCTION;
  if (input.dateSold !== undefined && yearOf(input.dateSold) < input.taxYear) return NO_DEDUCTION;

  const bonus = placementBonus(input, placedYear);
  const basis = input.costCents - input.section179Cents - bonus;
  const macrsCents = regularDepreciation(input, basis, rates, index);
  const section179Cents = index === 0 ? input.section179Cents : 0;
  const bonusCents = index === 0 ? bonus : 0;
  return { section179Cents, bonusCents, macrsCents, totalCents: section179Cents + bonusCents + macrsCents };
}
