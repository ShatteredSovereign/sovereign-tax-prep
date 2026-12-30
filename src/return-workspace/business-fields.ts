/** One dollar entry definition for writing and repainting business workpapers. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { BusinessReturnPapers, ReturnWorkspace } from './types.ts';

type Field = readonly [id: string, key: keyof BusinessReturnPapers, label: string, form?: '1065' | '1120-S'];

export const INCOME_FIELDS = [
  ['gross', 'grossReceiptsCents', 'Gross receipts'],
  ['returns', 'returnsAndAllowancesCents', 'Returns and allowances'],
  ['cogs', 'costOfGoodsSoldCents', 'Cost of goods sold'],
  ['passthrough', 'otherPartnershipIncomeCents', 'Partnership, estate or trust income (loss)', '1065'],
  ['farm', 'farmProfitCents', 'Net farm profit (loss)', '1065'],
  ['income', 'businessOtherIncomeCents', 'Other business income (loss)'],
  ['off', 'officerCompensationCents', 'Officer compensation', '1120-S'],
  ['wages', 'salariesAndWagesCents', 'Salaries and wages'],
  ['repairs', 'repairsCents', 'Repairs and maintenance'],
  ['bad', 'badDebtsCents', 'Bad debts'],
  ['rent', 'rentExpenseCents', 'Rent'],
  ['tax', 'taxesAndLicensesCents', 'Taxes and licenses'],
  ['int', 'interestExpenseCents', 'Interest expense'],
  ['dep', 'depreciationForm4562Cents', 'Net depreciation override (blank uses Form 4562)'],
  ['elsewhere', 'depreciationElsewhereCents', 'Additional depreciation claimed elsewhere', '1065'],
  ['depletion', 'depletionCents', 'Depletion'],
  ['adv', 'advertisingCents', 'Advertising'],
  ['pension', 'pensionCents', 'Pension and profit-sharing'],
  ['benefits', 'employeeBenefitsCents', 'Employee benefit programs'],
  ['energy', 'energyBuildingsCents', 'Energy efficient building deduction'],
  ['meals', 'mealsCents', 'Deductible meals'],
  ['other', 'otherDeductionsCents', 'Other deductions'],
  ['nd', 'nondeductibleExpensesCents', 'Nondeductible expenses'],
  ['dist', 'distributionsCents', 'Distributions if owner amounts are blank'],
  ['book', 'bookIncomeCents', 'Net income (loss) per books'],
] as const satisfies readonly Field[];

export const SEPARATE_FIELDS = [
  ['real', 'rentalRealEstateCents', 'Net rental real estate income (loss)'],
  ['rent-income', 'otherRentalIncomeCents', 'Other gross rental income'],
  ['rent-cost', 'otherRentalExpensesCents', 'Other rental expenses'],
  ['sint', 'separatelyStatedInterestCents', 'Separately stated interest'],
  ['sdiv', 'separatelyStatedDividendsCents', 'Separately stated dividends'],
  ['royalty', 'royaltiesCents', 'Royalties'],
  ['st', 'shortTermGainCents', 'Net short-term capital gain (loss)'],
  ['lt', 'longTermGainCents', 'Net long-term capital gain (loss)'],
  ['1231', 'section1231Cents', 'Section 1231 gain (loss) outside asset register'],
  ['separate', 'separateOtherIncomeCents', 'Other separately stated income (loss)'],
  ['exempt-int', 'separatelyStatedTaxExemptInterestCents', 'Tax-exempt interest'],
  ['exempt', 'otherTaxExemptCents', 'Other tax-exempt income'],
  ['179', 'section179DeductionCents', 'Section 179 outside asset register'],
  ['charity', 'charitableCashCents', 'Cash charitable contributions'],
  ['noncash', 'charitableNoncashCents', 'Noncash contributions at adjusted basis'],
  ['investment', 'investmentInterestCents', 'Investment interest expense'],
  ['59e', 'section59eCents', 'Section 59(e)(2) expenditures'],
  ['deductions', 'separateOtherDeductionsCents', 'Other separately stated deductions'],
  ['foreign', 'foreignTaxesCents', 'Foreign taxes paid or accrued'],
] as const satisfies readonly Field[];

type AmountInput = Partial<Record<(typeof INCOME_FIELDS | typeof SEPARATE_FIELDS)[number][0] | 'aaa' | 'aep', unknown>>;

function depreciationEdit(body: AmountInput) {
  if (!Object.hasOwn(body, 'dep')) return {};
  const value = typeof body.dep === 'string' ? sanitizeText(body.dep) : body.dep;
  if (value === '-' || value === '$') fail('INVALID_INPUT', 'Enter a depreciation amount or leave it blank.');
  return { depreciationOverride: value != null && value !== '' };
}

/** A malformed field fails the entire save. No partial updates or unrelated 1040 edits. */
export function saveBusinessAmounts(ws: ReturnWorkspace, body: AmountInput): ReturnWorkspace {
  const changes = new Map<string, number>();
  for (const [id, key, label, form] of [...INCOME_FIELDS, ...SEPARATE_FIELDS]) {
    if (form && ws.form !== form) continue;
    if (Object.hasOwn(body, id)) changes.set(key, parseDollarAmountToCents(body[id], label));
  }
  const scheduleM2 = { ...ws.business.scheduleM2 };
  if (Object.hasOwn(body, 'aaa')) scheduleM2.beginningAaaCents = parseDollarAmountToCents(body['aaa'], 'Beginning AAA');
  if (Object.hasOwn(body, 'aep')) scheduleM2.accumulatedEarningsAndProfitsCents = parseDollarAmountToCents(body['aep'], 'Beginning earnings and profits');
  return {
    ...ws, business: { ...ws.business, ...Object.fromEntries(changes), ...depreciationEdit(body), scheduleM2 },
    audit: [...ws.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Business amounts' }],
  };
}

/** Switch the visible K-1 and owner basis schedules together. */
export function selectOwner(ws: ReturnWorkspace, body: { readonly index?: unknown }): ReturnWorkspace {
  const index = Number(body['index']);
  if (!Number.isSafeInteger(index) || index < 0 || index >= ws.business.owners.length) {
    fail('INVALID_INPUT', 'Choose an owner on this return.');
  }
  return { ...ws, business: { ...ws.business, selectedOwner: index } };
}
