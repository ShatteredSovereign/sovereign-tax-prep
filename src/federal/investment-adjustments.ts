/** User-editable dollar fields on the individual investment tax worksheet. */
import { fail } from '../core/errors.ts';
import { assertCents } from '../core/money.ts';

/** Input labels for additions to the computed Form 8960 lines. */
export const NIIT_ENTRIES = [
  ['3', 'Investment annuities already in income'],
  ['4b', 'Additional business activity adjustment'],
  ['5b', 'Adjustment for dispositions outside this tax'],
  ['5c', 'Partnership or S corporation sale adjustment'],
  ['6', 'Foreign corporation adjustments'],
  ['7', 'Other investment income adjustments'],
  ['9a', 'Deductible investment interest'],
  ['9b', 'Allocable state and local taxes'],
  ['9c', 'Other deductible investment expenses'],
  ['10', 'Additional modifications to deductions'],
  ['13', 'Net adjustment to AGI for this tax'],
] as const;

export type InvestmentAdjustments = Partial<Record<typeof NIIT_ENTRIES[number][0], number>>;

/** Expenses and annuities accept positive dollars or zero. Adjustments can have either sign. */
export function positiveEntry(key: string) {
  return key === '3' || key.startsWith('9');
}

function adjustment(values: InvestmentAdjustments, key: typeof NIIT_ENTRIES[number][0]) {
  const raw = values[key];
  if (raw === undefined) return 0;
  const cents = assertCents(raw, 'Form 8960 line ' + key);
  if (positiveEntry(key) && cents < 0) fail('INVALID_INPUT', 'Enter a positive amount or zero for Form 8960 line ' + key + '.');
  return cents;
}

/** Validate saved workpapers and direct return inputs before computing the tax. */
export function investmentEntries(values: unknown) {
  const result = {} as Required<InvestmentAdjustments>;
  if (values === null || typeof values !== 'object' || Array.isArray(values)) fail('INVALID_INPUT', 'Check Form 8960 entries.');
  for (const key of Object.keys(values)) {
    if (!NIIT_ENTRIES.some(([id]) => id === key)) fail('INVALID_INPUT', 'Unknown Form 8960 line.');
  }
  for (const [line] of NIIT_ENTRIES) result[line] = adjustment(values, line);
  return result;
}
