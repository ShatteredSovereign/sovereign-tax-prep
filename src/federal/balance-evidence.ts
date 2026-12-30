/** Distinguish a documented Schedule L zero from a blank or a historical default. */
import type { BusinessIncomeInput, ScheduleLColumnInput } from './business-types.ts';
import { ASSETS, BALANCE_SHEET, EQUITY, LIABILITIES } from './schedule-l-lines.ts';

const FINANCING = [...LIABILITIES, ...EQUITY];

/** A dense all-zero save from the old editor cannot establish an intentional zero. */
export function legacyBlank(column: ScheduleLColumnInput, partnership: boolean): boolean {
  if (column.totalAssetsCents !== 0 || column.totalLiabilitiesAndEquityCents !== 0) return false;
  const index = partnership ? 1 : 0;
  return BALANCE_SHEET.every(line => !line[index] || column[line[2]] === 0);
}

/** A numeric total is meaningful only for a side the preparer supplied. */
export function documentedTotals(input: BusinessIncomeInput, partnership: boolean, period: 'beginning' | 'ending') {
  const column = period === 'beginning' ? input.scheduleLBeginning : input.scheduleLEnding;
  return balanceEvidence(column, partnership);
}

function hasFinancingTotals(column: ScheduleLColumnInput) {
  return [column.totalLiabilitiesAndEquityCents, column.totalLiabilitiesCents, column.totalEquityCents]
    .some(value => value !== undefined);
}

/** Older saves filled every detail and cached both totals. Require evidence before an all-zero column can agree. */
export function balanceEvidence(column: ScheduleLColumnInput | undefined, partnership: boolean) {
  if (!column || legacyBlank(column, partnership)) return { assets: false, financing: false };
  const index = partnership ? 1 : 0;
  const entered = (line: typeof ASSETS[number]) => Boolean(line[index]) && column[line[2]] !== undefined;
  const assets = column.totalAssetsCents !== undefined || ASSETS.some(entered);
  const financing = hasFinancingTotals(column) || FINANCING.some(entered);
  return { assets, financing };
}
