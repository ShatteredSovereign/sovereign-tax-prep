/**
 * Schedule F — Profit or Loss From Farming.
 * Integer-cent net farm profit feeds Form 1040 Schedule 1.
 */
import { assertCents, type Cents } from '../core/money.ts';

/** Schedule F input. */
export interface ScheduleFInput {
  readonly farmName: string;
  readonly principalProduct: string;
  readonly grossFarmIncomeCents: Cents;
  readonly totalFarmExpensesCents: Cents;
}

/** Schedule F result. */
export interface ScheduleFResult {
  readonly farmName: string;
  readonly principalProduct: string;
  readonly grossFarmIncomeCents: Cents;
  readonly totalFarmExpensesCents: Cents;
  readonly netFarmProfitCents: Cents;
}

/** Compute Schedule F line 34 net farm profit or (loss). */
export function computeScheduleF(input: ScheduleFInput | undefined): ScheduleFResult {
  if (input === undefined) {
    return {
      farmName: '',
      principalProduct: '',
      grossFarmIncomeCents: 0,
      totalFarmExpensesCents: 0,
      netFarmProfitCents: 0,
    };
  }
  const grossFarmIncomeCents = assertCents(input.grossFarmIncomeCents, 'grossFarmIncomeCents');
  const totalFarmExpensesCents = assertCents(input.totalFarmExpensesCents, 'totalFarmExpensesCents');
  return {
    farmName: input.farmName,
    principalProduct: input.principalProduct,
    grossFarmIncomeCents,
    totalFarmExpensesCents,
    netFarmProfitCents: assertCents(grossFarmIncomeCents - totalFarmExpensesCents, 'netFarmProfitCents'),
  };
}
