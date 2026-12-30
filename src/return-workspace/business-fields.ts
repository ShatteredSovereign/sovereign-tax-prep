/** One dollar entry definition for writing and repainting business workpapers. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sumCents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { nonnegative } from '../federal/separate-items.ts';
import { partnerDebtEdits, type DebtInput } from './partner-liabilities.ts';
import type { BusinessReturnPapers, ReturnWorkspace } from './types.ts';

export { saveOfficers } from './officer-edits.ts';

type Field = readonly [id: string, key: keyof BusinessReturnPapers, label: string, form?: '1065' | '1120-S'];

export const INCOME_FIELDS = [
  ['gross', 'grossReceiptsCents', 'Gross receipts'],
  ['returns', 'returnsAndAllowancesCents', 'Returns and allowances'],
  ['cogs', 'costOfGoodsSoldCents', 'Cost of goods sold'],
  ['passthrough', 'otherPartnershipIncomeCents', 'Partnership, estate or trust income (loss)', '1065'],
  ['farm', 'farmProfitCents', 'Net farm profit (loss)', '1065'],
  ['income', 'businessOtherIncomeCents', 'Other business income (loss)'],
  ['off', 'officerCompensationCents', 'Officer compensation (blank uses Form 1125-E line 4)', '1120-S'],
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
  ['nd', 'nondeductibleExpensesCents', 'Nondeductible expenses excluding OAA expenses'],
  ['dist', 'distributionsCents', 'Distributions if owner amounts are blank'],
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

export const BOOK_FIELDS = [
  ['book', 'bookIncomeCents', 'Net income (loss) per books'],
  ['tax-income', 'taxOnlyIncomeCents', 'Taxable income absent from books'],
  ['book-dep', 'bookOnlyDepreciationCents', 'Book expenses only · depreciation'],
  ['book-travel', 'bookOnlyTravelCents', 'Book expenses only · travel, meals and entertainment'],
  ['book-gifts', 'bookOnlyGiftsCents', 'Book expenses only · excess business gifts'],
  ['book-expenses', 'bookOnlyExpensesCents', 'Other book expenses absent from Schedule K'],
  ['book-exempt', 'bookExemptInterestCents', 'Book income only · tax-exempt interest'],
  ['book-income', 'bookOnlyIncomeCents', 'Other book income absent from Schedule K'],
  ['tax-dep', 'taxOnlyDepreciationCents', 'Tax deductions only · depreciation'],
  ['tax-deductions', 'taxOnlyDeductionsCents', 'Other Schedule K deductions absent from books'],
] as const satisfies readonly Field[];

export const M2_FIELDS = [
  ['aaa', 'beginningAaaCents', 'Beginning AAA'],
  ['pti', 'beginningPtiCents', 'Beginning previously taxed income (pre-1983)'],
  ['aep', 'accumulatedEarningsAndProfitsCents', 'Beginning AE&P'],
  ['oaa', 'beginningOaaCents', 'Beginning other adjustments account (OAA)'],
  ['aaa-plus', 'otherAdditionsCents', 'Additional AAA increases outside Schedule K'],
  ['aaa-minus', 'otherReductionsCents', 'Additional AAA reductions outside Schedule K'],
  ['oaa-expenses', 'taxExemptExpensesCents', 'Expenses related to exempt income, excluded from AAA'],
] as const;

type AmountId = (typeof INCOME_FIELDS | typeof SEPARATE_FIELDS | typeof BOOK_FIELDS | typeof M2_FIELDS)[number][0];
type AmountInput = DebtInput & Partial<Record<AmountId | 'bookReviewed' | 'taxBasis' | 'bookDetails' | 'equityChange' | 'equityReason', unknown>>;

function amountEntered(raw: unknown, label: string): boolean {
  const value = typeof raw === 'string' ? sanitizeText(raw) : raw;
  if (value === '-' || value === '$') fail('INVALID_INPUT', 'Enter ' + label + ' or leave it blank.');
  return value != null && value !== '';
}

function explicitAmounts(body: AmountInput, form: ReturnWorkspace['form']) {
  return {
    ...(form === '1120-S' && Object.hasOwn(body, 'off') ? { officerCompensationEntered: amountEntered(body.off, 'officer compensation') } : {}),
    ...(Object.hasOwn(body, 'dep') ? { depreciationOverride: amountEntered(body.dep, 'a depreciation amount') } : {}),
    ...(Object.hasOwn(body, 'book') ? { bookIncomeEntered: amountEntered(body.book, 'income or loss per books') } : {}),
  };
}

function retainedEarningsEdits(ws: ReturnWorkspace, body: AmountInput) {
  if (ws.form !== '1120-S' || !Object.hasOwn(body, 'equityChange')) return {};
  const label = 'direct retained earnings adjustment';
  const amount = amountEntered(body.equityChange, label) ? parseDollarAmountToCents(body.equityChange, label) : 0;
  const reason = typeof body.equityReason === 'string' ? sanitizeText(body.equityReason) : '';
  if (amount !== 0 && !reason) fail('INVALID_INPUT', 'Explain the direct retained earnings adjustment and identify the book entry.');
  return { retainedEarningsAdjustmentCents: amount, retainedEarningsExplanation: reason };
}

const UNSIGNED = new Set(['off', 'dist', 'nd', 'dep', 'elsewhere', '179', 'rent-cost', 'charity', 'noncash', 'investment', '59e', 'deductions', 'foreign']);

function businessAmount(id: string, value: unknown, label: string): number {
  const amount = parseDollarAmountToCents(value, label);
  return UNSIGNED.has(id) ? nonnegative(amount, label) : amount;
}

function m2Amounts(ws: ReturnWorkspace, body: AmountInput) {
  if (ws.form !== '1120-S') return ws.business.scheduleM2;
  const schedule = { ...ws.business.scheduleM2 };
  for (const [id, key, label] of M2_FIELDS) {
    if (!Object.hasOwn(body, id)) continue;
    const cents = parseDollarAmountToCents(body[id], label);
    schedule[key] = id === 'aaa' || id === 'oaa' ? cents : nonnegative(cents, label);
  }
  return schedule;
}

function bookAmount(id: string, value: unknown, label: string): number {
  if (!amountEntered(value, label)) return 0;
  const cents = parseDollarAmountToCents(value, label);
  return id === 'book' ? cents : nonnegative(cents, label);
}

function bookEdits(body: AmountInput) {
  const changes = new Map<string, number>();
  for (const [id, key, label] of BOOK_FIELDS) {
    if (Object.hasOwn(body, id)) changes.set(key, bookAmount(id, body[id], label));
  }
  return {
    ...Object.fromEntries(changes),
    ...(Object.hasOwn(body, 'bookReviewed') ? { bookAdjustmentsReviewed: body.bookReviewed === true } : {}),
    ...(Object.hasOwn(body, 'taxBasis') ? { taxBasisBalanceSheet: body.taxBasis === true } : {}),
    ...(typeof body.bookDetails === 'string' ? { bookAdjustmentDetails: sanitizeText(body.bookDetails) } : {}),
  };
}

/** Excess gifts share M-1 line 3b (1120-S) or 4b (1065) with travel and meals. */
export function bookTravelAndGifts(papers: BusinessReturnPapers): number {
  return sumCents([papers.bookOnlyTravelCents ?? 0, papers.bookOnlyGiftsCents ?? 0]);
}

/** A malformed field fails the entire save. No partial updates or unrelated 1040 edits. */
export function saveBusinessAmounts(ws: ReturnWorkspace, body: AmountInput): ReturnWorkspace {
  const changes = new Map<string, number>();
  for (const [id, key, label, form] of [...INCOME_FIELDS, ...SEPARATE_FIELDS]) {
    if (form && ws.form !== form) continue;
    if (Object.hasOwn(body, id)) changes.set(key, businessAmount(id, body[id], label));
  }
  const scheduleM2 = m2Amounts(ws, body);
  const business = {
    ...ws.business, ...Object.fromEntries(changes), ...bookEdits(body), ...explicitAmounts(body, ws.form),
    ...retainedEarningsEdits(ws, body), ...partnerDebtEdits(ws, body), scheduleM2,
  };
  if (business.bookOnlyGiftsCents && bookTravelAndGifts(business) > business.nondeductibleExpensesCents) {
    fail('INVALID_INPUT', 'Travel, meals, entertainment and excess business gifts exceed total nondeductible expenses. Include gifts once in the total and once in the M-1 gift field.');
  }
  return {
    ...ws, business,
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
