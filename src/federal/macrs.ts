/**
 * GDS MACRS depreciation from IRS Publication 946 Appendix A percentages.
 * Half-year, mid-quarter, and mid-month conventions. Year-indexed bonus rates
 * stay in this module so later tax years can be added without UI changes.
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, type Cents } from '../core/money.ts';

export type MacrsConvention = 'half-year' | 'mid-quarter' | 'mid-month';
export type MacrsLife = 3 | 5 | 7 | 10 | 15 | 20 | 27.5 | 39;


/** IRS Publication 946 rates in basis points. */
const BPS_223 = 223;
const BPS_295 = 295;
const BPS_328 = 328;
const BPS_375 = 375;
const BPS_446 = 446;
const BPS_447 = 447;
const BPS_452 = 452;
const BPS_489 = 489;
const BPS_500 = 500;
const BPS_528 = 528;
const BPS_571 = 571;
const BPS_576 = 576;
const BPS_590 = 590;
const BPS_591 = 591;
const BPS_617 = 617;
const BPS_623 = 623;
const BPS_655 = 655;
const BPS_656 = 656;
const BPS_667 = 667;
const BPS_693 = 693;
const BPS_722 = 722;
const BPS_737 = 737;
const BPS_741 = 741;
const BPS_770 = 770;
const BPS_855 = 855;
const BPS_892 = 892;
const BPS_893 = 893;
const BPS_922 = 922;
const BPS_950 = 950;
const BPS_958 = 958;
const BPS_1000 = 1000;
const BPS_1094 = 1094;
const BPS_1152 = 1152;
const BPS_1249 = 1249;
const BPS_1368 = 1368;
const BPS_1429 = 1429;
const BPS_1440 = 1440;
const BPS_1481 = 1481;
const BPS_1749 = 1749;
const BPS_1800 = 1800;
const BPS_1920 = 1920;
const BPS_2000 = 2000;
const BPS_2280 = 2280;
const BPS_2449 = 2449;
const BPS_3200 = 3200;
const BPS_3333 = 3333;
const BPS_3800 = 3800;
const BPS_4445 = 4445;
/** Half-year MACRS rates in basis points, from IRS Publication 946. */
const HALF_YEAR_BPS: ReadonlyMap<MacrsLife, readonly number[]> = new Map([
  [3, [BPS_3333, BPS_4445, BPS_1481, BPS_741]],
  [5, [BPS_2000, BPS_3200, BPS_1920, BPS_1152, BPS_1152, BPS_576]],
  [7, [BPS_1429, BPS_2449, BPS_1749, BPS_1249, BPS_893, BPS_892, BPS_893, BPS_446]],
  [10, [BPS_1000, BPS_1800, BPS_1440, BPS_1152, BPS_922, BPS_737, BPS_655, BPS_655, BPS_656, BPS_655, BPS_328]],
  [15, [BPS_500, BPS_950, BPS_855, BPS_770, BPS_693, BPS_623, BPS_590, BPS_590, BPS_591, BPS_590, BPS_591, BPS_590, BPS_591, BPS_590, BPS_591, BPS_295]],
  [20, [BPS_375, BPS_722, BPS_667, BPS_617, BPS_571, BPS_528, BPS_489, BPS_452, BPS_447, BPS_447, BPS_446, BPS_446, BPS_446, BPS_446, BPS_446, BPS_446, BPS_446, BPS_446, BPS_446, BPS_446, BPS_223]],
]);

/** Mid-quarter fourth-quarter 5-year rates in basis points. */
const MQ_Q4_5YR_BPS = [BPS_500, BPS_3800, BPS_2280, BPS_1368, BPS_1094, BPS_958] as const;

const BONUS_FULL_BPS = 10_000;
const BONUS_2023_BPS = 8_000;
const BONUS_2024_BPS = 6_000;
const BONUS_EARLY_2025_BPS = 4_000;
const YEAR_2022 = 2022;
const YEAR_2023 = 2023;
const YEAR_2024 = 2024;
const YEAR_2025 = 2025;

/** Bonus depreciation rate in basis points. 2025+ restored 100% under P.L. 119-21 for property acquired after 2025-01-19. */
export function bonusRateBps(taxYear: number, placedInService: string, electOut: boolean): number {
  if (electOut) return 0;
  if (taxYear <= YEAR_2022) return BONUS_FULL_BPS;
  if (taxYear === YEAR_2023) return BONUS_2023_BPS;
  if (taxYear === YEAR_2024) return BONUS_2024_BPS;
  if (taxYear === YEAR_2025 && placedInService < '2025-01-20') return BONUS_EARLY_2025_BPS;
  if (taxYear >= YEAR_2025) return BONUS_FULL_BPS;
  return 0;
}

function monthOf(iso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) fail('INVALID_INPUT', `placedInService must be YYYY-MM-DD; received ${iso}`);
  return Number(iso.slice(5, 7));
}

function yearOf(iso: string): number {
  return Number(iso.slice(0, 4));
}

const RESIDENTIAL_LIFE = 27.5;
const COMMERCIAL_LIFE = 39;
const FULL_BPS = 10_000;
const MID_QUARTER_Q4_BPS = 4_000;
const HALF_MONTH = 0.5;

function personalPropertyInYear(asset: { readonly placedInService: string; readonly recoveryYears: MacrsLife }, taxYear: number): boolean {
  if (asset.recoveryYears === RESIDENTIAL_LIFE || asset.recoveryYears === COMMERCIAL_LIFE) return false;
  return yearOf(asset.placedInService) === taxYear;
}

/** True when more than 40% of personal-property basis is placed in service in Q4. */
export function midQuarterApplies(assets: readonly { readonly placedInService: string; readonly costCents: Cents; readonly recoveryYears: MacrsLife }[], taxYear: number): boolean {
  let total = 0;
  let q4 = 0;
  for (const asset of assets) {
    if (!personalPropertyInYear(asset, taxYear)) continue;
    total += assertCents(asset.costCents, 'costCents');
    if (monthOf(asset.placedInService) >= 10) q4 += asset.costCents;
  }
  if (total <= 0) return false;
  return q4 * FULL_BPS > total * MID_QUARTER_Q4_BPS;
}

function realPropertyBps(life: 27.5 | 39, month: number, recoveryYear: number): number {
  if (recoveryYear < 1) return 0;
  const firstYear = life === RESIDENTIAL_LIFE
    ? Math.round(((12 - month + HALF_MONTH) / 12) * (FULL_BPS / RESIDENTIAL_LIFE))
    : Math.round(((12 - month + HALF_MONTH) / 12) * (FULL_BPS / COMMERCIAL_LIFE));
  if (recoveryYear === 1) return firstYear;
  const annual = life === RESIDENTIAL_LIFE ? Math.round(FULL_BPS / RESIDENTIAL_LIFE) : Math.round(FULL_BPS / COMMERCIAL_LIFE);
  const remainingAfterFirst = FULL_BPS - firstYear;
  const fullYears = Math.floor(remainingAfterFirst / annual);
  if (recoveryYear <= 1 + fullYears) return annual;
  return Math.max(0, remainingAfterFirst - fullYears * annual);
}

function personalBps(life: MacrsLife, recoveryYear: number, convention: MacrsConvention): number {
  if (convention === 'mid-quarter' && life === 5) return MQ_Q4_5YR_BPS[recoveryYear - 1] ?? 0;
  const table = HALF_YEAR_BPS.get(life);
  if (!table) fail('INVALID_INPUT', `Unsupported MACRS life ${String(life)}`);
  return table[recoveryYear - 1] ?? 0;
}

/** Current-year MACRS depreciation for one asset after optional §179 and bonus. */
export function currentYearMacrsCents(input: {
  readonly taxYear: number;
  readonly placedInService: string;
  readonly costCents: Cents;
  readonly recoveryYears: MacrsLife;
  readonly section179Cents: Cents;
  readonly electOutOfBonus: boolean;
  readonly midQuarter: boolean;
}): { readonly section179Cents: Cents; readonly bonusCents: Cents; readonly macrsCents: Cents; readonly totalCents: Cents } {
  const cost = assertCents(input.costCents, 'costCents');
  const section179 = clampMinZero(assertCents(input.section179Cents, 'section179Cents'));
  if (section179 > cost) fail('INVALID_INPUT', 'Section 179 cannot exceed asset cost.');
  const after179 = cost - section179;
  const bonus = applyRateBps(after179, bonusRateBps(input.taxYear, input.placedInService, input.electOutOfBonus));
  const basis = after179 - bonus;
  const placedYear = yearOf(input.placedInService);
  const recoveryYear = input.taxYear - placedYear + 1;
  const real = input.recoveryYears === RESIDENTIAL_LIFE || input.recoveryYears === COMMERCIAL_LIFE;
  const convention: MacrsConvention = real ? 'mid-month' : input.midQuarter && placedYear === input.taxYear ? 'mid-quarter' : 'half-year';
  const bps = real
    ? realPropertyBps(input.recoveryYears, monthOf(input.placedInService), recoveryYear)
    : personalBps(input.recoveryYears, recoveryYear, convention);
  const macrs = applyRateBps(basis, bps);
  return { section179Cents: section179, bonusCents: bonus, macrsCents: macrs, totalCents: section179 + bonus + macrs };
}
