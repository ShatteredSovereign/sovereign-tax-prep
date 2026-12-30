/**
 * Balance-sheet, book-to-tax and capital schedules for pass-through businesses.
 * The M-1 is built from the preparer's book entries, independently of taxable income.
 */
import { formatUsd, sumCents } from '../core/money.ts';
import type { BusinessReturnResult, ScheduleM2Result } from '../federal/business-types.ts';
import { netGuaranteedPayments, partnerCapitalTotals } from '../federal/partner-capital.ts';
import { FORM_1120S_L_LINES, FORM_1120S_M1_LINES, M2_ACCOUNT_LINES } from '../ui/irs-form-lines.ts';
import { FORM_1065_L_LINES, FORM_1065_M1_LINES, FORM_1065_M2_LINES } from '../ui/irs-form-lines-more.ts';
import type { GovernmentFormBox } from '../workpapers/types.ts';
import { bookTravelAndGifts } from './business-fields.ts';
import { catalogBoxes } from './full-form-box-core.ts';
import { scheduleLBoxes } from './full-form-l-boxes.ts';
export { documentedTotals } from './full-form-l-boxes.ts';
import type { BusinessReturnPapers, InternalCheck } from './types.ts';

function amount(value: number | undefined) {
  return value ?? 0;
}

function bookAdjustmentTotals(p: BusinessReturnPapers) {
  const travel = bookTravelAndGifts(p);
  const expenses = sumCents([
    amount(p.bookOnlyDepreciationCents), travel, amount(p.bookOnlyExpensesCents),
  ]);
  const income = sumCents([amount(p.bookExemptInterestCents), amount(p.bookOnlyIncomeCents)]);
  const deductions = sumCents([amount(p.taxOnlyDepreciationCents), amount(p.taxOnlyDeductionsCents)]);
  return { travel, expenses, income, deductions };
}

/** M-1 starts from the books so omitted differences remain visible. */
function bookAmounts(p: BusinessReturnPapers, result: BusinessReturnResult): Map<string, number> {
  const map = new Map<string, number>();
  const partnership = result.form === '1065';
  const guaranteed = netGuaranteedPayments(result.k1s);
  if (p.bookIncomeEntered || p.bookIncomeCents !== 0) map.set('1', p.bookIncomeCents);
  if (partnership) map.set('3', guaranteed);
  if (!p.bookAdjustmentsReviewed) return map;
  const { travel, expenses, income, deductions } = bookAdjustmentTotals(p);
  const taxIncome = amount(p.taxOnlyIncomeCents);
  const [expenseLine, subtotal, incomeLine, deductionLine, reductions, net] = partnership
    ? ['4', '5', '6', '7', '8', '9'] as const
    : ['3', '4', '5', '6', '7', '8'] as const;
  map.set('2', taxIncome);
  map.set(expenseLine, expenses);
  map.set(expenseLine + 'a', amount(p.bookOnlyDepreciationCents));
  map.set(expenseLine + 'b', travel);
  map.set(incomeLine, income);
  map.set(incomeLine + 'a', amount(p.bookExemptInterestCents));
  map.set(deductionLine, deductions);
  map.set(deductionLine + 'a', amount(p.taxOnlyDepreciationCents));
  const excluded = sumCents([income, deductions]);
  map.set(reductions, excluded);
  if (!map.has('1')) return map;
  const additions = sumCents([p.bookIncomeCents, taxIncome, guaranteed, expenses]);
  map.set(subtotal, additions);
  map.set(net, sumCents([additions, -excluded]));
  return map;
}

function shareholderAccounts(m2: ScheduleM2Result | null) {
  if (!m2) return new Map<string, number>();
  const aep = m2.accumulatedEarningsAndProfitsCents;
  const oaa = m2.beginningOaaCents + m2.taxExemptIncomeCents - m2.taxExemptExpensesCents;
  return new Map<string, number>([
    ['1', m2.beginningAaaCents], ['2', m2.ordinaryIncomeCents],
    ['3', m2.separatelyStatedIncomeCents + m2.otherAdditionsCents], ['4', m2.ordinaryLossCents],
    ['5', m2.separatelyStatedLossCents + m2.nondeductibleExpensesCents + m2.otherReductionsCents],
    ['6', m2.aaaBeforeDistributionsCents], ['7', m2.distributionsFromAaaCents], ['8', m2.endingAaaCents],
    ['1b', m2.beginningPtiCents], ['6b', m2.beginningPtiCents], ['7b', m2.distributionsFromPtiCents], ['8b', m2.endingPtiCents],
    ['1c', aep], ['6c', aep], ['7c', m2.dividendDistributionsCents], ['8c', aep - m2.dividendDistributionsCents],
    ['1d', m2.beginningOaaCents], ['3d', m2.taxExemptIncomeCents], ['5d', m2.taxExemptExpensesCents],
    ['6d', oaa], ['7d', oaa - m2.endingOaaCents], ['8d', m2.endingOaaCents],
  ]);
}

/** Render the same values used by the internal checks and per-line workpapers. */
export function balanceSchedules(p: BusinessReturnPapers, result: BusinessReturnResult): GovernmentFormBox[] {
  const balances = { beginning: p.scheduleLBeginning, ending: p.scheduleLEnding };
  const amounts = bookAmounts(p, result);
  if (result.form === '1065') {
    return [
      ...scheduleLBoxes('f1065L', FORM_1065_L_LINES, balances, true),
      ...catalogBoxes('f1065M1', FORM_1065_M1_LINES, amounts),
      ...catalogBoxes('f1065M2', FORM_1065_M2_LINES, partnerCapitalTotals(result)),
    ];
  }
  return [
    ...scheduleLBoxes('f1120sL', FORM_1120S_L_LINES, balances, false),
    ...catalogBoxes('f1120sM1', FORM_1120S_M1_LINES, amounts),
    ...catalogBoxes('f1120sM2', M2_ACCOUNT_LINES, shareholderAccounts(result.scheduleM2)),
  ];
}

function review(checkId: string, label: string, detail: string): InternalCheck {
  return { checkId, label, detail, applies: true, passed: false, leftCents: null, rightCents: null, differenceCents: null };
}

function compare(base: InternalCheck, leftCents: number | undefined, rightCents: number | undefined): InternalCheck {
  if (leftCents === undefined || rightCents === undefined) return base;
  const differenceCents = leftCents - rightCents;
  return {
    ...base, passed: differenceCents === 0, leftCents, rightCents, differenceCents,
    detail: formatUsd(leftCents) + ' compared with ' + formatUsd(rightCents) + '. Difference ' + formatUsd(differenceCents) + '.',
  };
}

function bookCheck(p: BusinessReturnPapers, result: BusinessReturnResult): InternalCheck {
  const partner = result.form === '1065';
  const label = partner ? 'M-1 line 9 and Analysis of Net Income line 1' : 'M-1 line 8 and Schedule K line 18';
  const base = review('m1-books', label, 'Enter income per books and review the book-to-tax adjustments on Business income and deductions.');
  return compare(base, bookAmounts(p, result).get(partner ? '9' : '8'), result.analysisIncomeCents);
}

function capitalChecks(p: BusinessReturnPapers, result: BusinessReturnResult): InternalCheck[] {
  const amounts = partnerCapitalTotals(result);
  const base = review('m2-capital', 'M-2 line 9 and total K-1 ending tax capital', 'Enter each partner’s beginning capital from K-1 Item L.');
  if (!amounts.has('9')) return [base];
  const total = sumCents(result.k1s.map(k1 => amount(k1.taxCapital?.endingCents)));
  const checks = [compare(base, amounts.get('9'), total)];
  if (p.taxBasisBalanceSheet) {
    const help = 'Enter partners’ capital on the tax-basis balance sheet.';
    checks.push(compare(review('capital-start', 'Beginning M-2 and Schedule L line 21', help), amounts.get('1'), p.scheduleLBeginning?.partnersCapitalCents));
    checks.push(compare(review('capital-end', 'Ending M-2 and Schedule L line 21', help), amounts.get('9'), p.scheduleLEnding?.partnersCapitalCents));
  }
  return checks;
}

const DRAFT_SALE_YEAR = 2026;

function ordinarySaleLine(result: BusinessReturnResult) {
  return result.taxYear === DRAFT_SALE_YEAR ? '19' : '17';
}

/** Compare the distributed K-1 earnings to the worksheet before any ownership
 * rounding. Rental adjustments and limited partner allocations need separate review. */
function earningsCheck(p: BusinessReturnPapers, result: BusinessReturnResult, sale?: number): InternalCheck {
  const label = 'Internal check · Schedule K line 14a and K-1 self-employment earnings';
  const pending = review('partner-earnings', label, 'Complete the partner allocations and Form 4797 amounts.');
  if (!p.owners.length || p.owners.length !== result.k1s.length || sale === undefined) return pending;
  if (p.owners.some(owner => owner.generalPartner === false)) {
    return { ...pending, detail: 'Review each limited partner’s service payments separately.' };
  }
  if (p.rentalRealEstateCents || p.otherRentalIncomeCents || p.otherRentalExpensesCents) {
    return { ...pending, detail: 'Review rental activities on the self-employment worksheet.' };
  }
  const payments = sumCents(p.owners.flatMap(owner => [amount(owner.guaranteedPaymentsCents), amount(owner.guaranteedCapitalCents)]));
  const reported = sumCents(result.k1s.map(k1 => k1.selfEmploymentEarningsCents));
  const ordinary = result.ordinaryBusinessIncomeCents;
  const check = compare(pending, reported, sumCents([ordinary, -sale, payments]));
  const saleLine = ordinarySaleLine(result);
  const math = 'General partners assumed. Ordinary income ' + formatUsd(ordinary) + ' less Form 4797 line ' + saleLine + ' (' +
    formatUsd(sale) + ') plus guaranteed payments ' + formatUsd(payments) + '.';
  return { ...check, detail: math + ' ' + check.detail };
}

/** A missing book amount or partner opening remains a review item, never a balancing entry. */
export function reconciliationChecks(p: BusinessReturnPapers, result: BusinessReturnResult, ordinaryDispositionCents?: number): InternalCheck[] {
  const checks = [bookCheck(p, result)];
  if (result.form === '1065') checks.push(earningsCheck(p, result, ordinaryDispositionCents), ...capitalChecks(p, result));
  if (result.scheduleM2?.beginningPtiCents && result.k1s.length > 1) {
    checks.push(review('pti-owners', 'Previously taxed income', 'Confirm each shareholder’s individual pre-1983 rights before relying on the default distribution allocation.'));
  }
  return checks;
}
