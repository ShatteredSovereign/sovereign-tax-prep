/** Match depreciation to its property before applying passive loss limitations. */
import { fail } from '../core/errors.ts';
import { sumCents } from '../core/money.ts';
import type { Form1040Input, ScheduleEPropertyInput } from './types.ts';

type Usage = Pick<ScheduleEPropertyInput, 'rentalDays' | 'personalDays'>;
const MAX_CALENDAR_DAYS = 366;
const COMMON_YEAR_DAYS = 365;
const LEAP_DAY = 29;
const PERSONAL_DAY_THRESHOLD = 14;

function validateDayCounts(rented: number, personal: number, year?: number): void {
  const leap = year === undefined || new Date(Date.UTC(year, 1, LEAP_DAY)).getUTCMonth() === 1;
  if (![rented, personal].every((n) => Number.isSafeInteger(n) && n >= 0) || rented + personal > (leap ? MAX_CALENDAR_DAYS : COMMON_YEAR_DAYS)) {
    fail('INVALID_INPUT', 'Check the rental and personal day counts.');
  }
}

/** Stay evidence is informational. The preparer still chooses this year's classification. */
export function validateRentalUse(usage: Usage & { stayCount?: number }, year: number): void {
  const rented = usage.rentalDays ?? 0;
  validateDayCounts(rented, usage.personalDays ?? 0, year);
  const stays = usage.stayCount;
  if (stays === undefined) return;
  const minimum = rented ? 1 : 0;
  if (!Number.isSafeInteger(stays) || stays < minimum || stays > rented) {
    fail('INVALID_INPUT', 'Enter the number of stays within the days rented, or leave it blank.');
  }
}

/** Legacy records have no key. Give their immutable position a key before an address edit. */
export function rentalKey(property: ScheduleEPropertyInput, index: number): string {
  return property.rentalId ?? 'legacy-rental-' + String(index + 1);
}

/** Prorate a shared expense to rental days, rounding once to the nearest cent. */
export function rentalShare(amount: number, usage: Usage): number {
  const rented = usage.rentalDays ?? 0;
  const personal = usage.personalDays ?? 0;
  validateDayCounts(rented, personal);
  if (!personal) return amount;
  if (rented === 0) fail('INVALID_INPUT', 'Enter days rented at fair value.');
  if (personal > Math.max(PERSONAL_DAY_THRESHOLD, rented / 10)) {
    fail('INVALID_INPUT', 'Personal use exceeds the dwelling threshold. The separate vacation home limitation worksheet is not yet supported.');
  }
  const days = BigInt(rented + personal);
  return Number((BigInt(amount) * BigInt(rented) + days / 2n) / days);
}

function rentalDepreciation(input: Form1040Input) {
  const byProperty = new Map<string, number>();
  for (const asset of input.fixedAssets ?? []) {
    if (asset.activity !== 'schedule-e' || !asset.propertyId) continue;
    byProperty.set(asset.propertyId, sumCents([byProperty.get(asset.propertyId) ?? 0,
      asset.section179Cents, asset.bonusDepreciationCents, asset.macrsDepreciationCents]));
  }
  return byProperty;
}

/** Schedule E already subtracts the register total. Only the per-activity analysis needs this allocation. */
export function rentalsForPassiveLoss(input: Form1040Input) {
  const byProperty = rentalDepreciation(input);
  const keys = new Set<string>();
  const addresses = new Set<string>();
  return (input.scheduleEProperties ?? []).map((p, i) => {
    validateRentalUse(p, input.taxYear);
    const rentalId = rentalKey(p, i);
    if (!rentalId.trim() || keys.has(rentalId) || !p.propertyAddress.trim() || addresses.has(p.propertyAddress)) {
      fail('INVALID_INPUT', 'Review missing or duplicate property links on Schedule E.');
    }
    keys.add(rentalId);
    addresses.add(p.propertyAddress);
    return { ...p, rentalId, expensesCents: sumCents([p.expensesCents, byProperty.get(p.propertyAddress) ?? 0]) };
  });
}
