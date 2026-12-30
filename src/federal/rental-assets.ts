/** Match depreciation to its property before applying passive loss limitations. */
import { fail } from '../core/errors.ts';
import { sumCents } from '../core/money.ts';
import type { Form1040Input, ScheduleEPropertyInput } from './types.ts';

type Usage = Pick<ScheduleEPropertyInput, 'rentalDays' | 'personalDays'>;
const MAX_CALENDAR_DAYS = 366;
const PERSONAL_DAY_THRESHOLD = 14;

function validateDayCounts(rented: number, personal: number): void {
  if (![rented, personal].every((n) => Number.isSafeInteger(n) && n >= 0) || rented + personal > MAX_CALENDAR_DAYS) {
    fail('INVALID_INPUT', 'Check the rental and personal day counts.');
  }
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

/** Schedule E already subtracts the register total. Only the per-activity analysis needs this allocation. */
export function rentalsForPassiveLoss(input: Form1040Input): ScheduleEPropertyInput[] {
  const byProperty = new Map<string, number>();
  for (const asset of input.fixedAssets ?? []) {
    if (asset.activity !== 'schedule-e' || !asset.propertyId) continue;
    byProperty.set(asset.propertyId, sumCents([byProperty.get(asset.propertyId) ?? 0,
      asset.section179Cents, asset.bonusDepreciationCents, asset.macrsDepreciationCents]));
  }
  return (input.scheduleEProperties ?? []).map((p) => ({
    ...p, expensesCents: sumCents([p.expensesCents, byProperty.get(p.propertyAddress) ?? 0]),
  }));
}
