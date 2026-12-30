/**
 * GDS MACRS depreciation from IRS Publication 946 Appendix A percentages.
 * Half-year, mid-quarter, and mid-month conventions. Year-indexed bonus rates
 * stay in this module so later tax years can be added without UI changes.
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, type Cents } from '../core/money.ts';

export type MacrsConvention = 'half-year' | 'mid-quarter' | 'mid-month';
export type MacrsLife = 3 | 5 | 7 | 10 | 15 | 20 | 27.5 | 39;

const HALF_YEAR_BPS: ReadonlyMap<MacrsLife, readonly number[]> = new Map([
  [3, [3333, 4445, 1481, 741]],
  [5, [2000, 3200, 1920, 1152, 1152, 576]],
  [7, [1429, 2449, 1749, 1249, 893, 892, 893, 446]],
  [10, [1000, 1800, 1440, 1152, 922, 737, 655, 655, 656, 655, 328]],
  [15, [500, 950, 855, 770, 693, 623, 590, 590, 591, 590, 591, 590, 591, 590, 591, 295]],
  [20, [375, 722, 667, 617, 571, 528, 489, 452, 447, 447, 446, 446, 446, 446, 446, 446, 446, 446, 446, 446, 223]],
]);

const MQ_Q4_5YR_BPS = [500, 3800, 2280, 1368, 1094, 958] as const;

/** Bonus depreciation rate in basis points. 2025+ restored 100% under P.L. 119-21 for property acquired after 2025-01-19. */
export function bonusRateBps(taxYear: number, placedInService: string, electOut: boolean): number {
  if (electOut) return 0;
  if (taxYear <= 2022) return 10_000;
  if (taxYear === 2023) return 8_000;
  if (taxYear === 2024) return 6_000;
  if (taxYear === 2025 && placedInService < '2025-01-20') return 4_000;
  if (taxYear >= 2025) return 10_000;
  return 0;
}

function monthOf(iso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) fail('INVALID_INPUT', `placedInService must be YYYY-MM-DD; received ${iso}`);
  return Number(iso.slice(5, 7));
}

function yearOf(iso: string): number {
  return Number(iso.slice(0, 4));
}

/** True when more than 40% of personal-property basis is placed in service in Q4. */
export function midQuarterApplies(assets: readonly { readonly placedInService: string; readonly costCents: Cents; readonly recoveryYears: MacrsLife }[], taxYear: number): boolean {
  let total = 0;
  let q4 = 0;
  for (const asset of assets) {
    if (asset.recoveryYears === 27.5 || asset.recoveryYears === 39) continue;
    if (yearOf(asset.placedInService) !== taxYear) continue;
    total += assertCents(asset.costCents, 'costCents');
    if (monthOf(asset.placedInService) >= 10) q4 += asset.costCents;
  }
  if (total <= 0) return false;
  return q4 * 10_000 > total * 4_000;
}

function realPropertyBps(life: 27.5 | 39, month: number, recoveryYear: number): number {
  if (recoveryYear < 1) return 0;
  const firstYear = life === 27.5
    ? Math.round(((12 - month + 0.5) / 12) * (10_000 / 27.5))
    : Math.round(((12 - month + 0.5) / 12) * (10_000 / 39));
  if (recoveryYear === 1) return firstYear;
  const annual = life === 27.5 ? Math.round(10_000 / 27.5) : Math.round(10_000 / 39);
  const remainingAfterFirst = 10_000 - firstYear;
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
  const real = input.recoveryYears === 27.5 || input.recoveryYears === 39;
  const convention: MacrsConvention = real ? 'mid-month' : input.midQuarter && placedYear === input.taxYear ? 'mid-quarter' : 'half-year';
  const bps = real
    ? realPropertyBps(input.recoveryYears, monthOf(input.placedInService), recoveryYear)
    : personalBps(input.recoveryYears, recoveryYear, convention);
  const macrs = applyRateBps(basis, bps);
  return { section179Cents: section179, bonusCents: bonus, macrsCents: macrs, totalCents: section179 + bonus + macrs };
}
