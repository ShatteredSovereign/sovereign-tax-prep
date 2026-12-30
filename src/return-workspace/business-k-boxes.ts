/** Schedule K and selected owner's K-1 and basis workpaper. */
import { sumCents } from '../core/money.ts';
import type { BusinessIncomeInput, BusinessReturnResult, SeparateItems } from '../federal/business-types.ts';
import { dividendShares } from '../federal/form-7203.ts';
import { netRental } from '../federal/separate-items.ts';
import { FORM_1120S_K1_LINES, FORM_1120S_K_LINES } from '../ui/irs-form-lines.ts';
import { FORM_1065_ITEM_L_LINES, FORM_1065_K1_LINES, FORM_1065_K_LINES } from '../ui/irs-form-lines-more.ts';
import { PARTNER_BASIS_LINES } from '../ui/irs-form-lines-invest.ts';
import type { GovernmentFormBox } from '../workpapers/types.ts';
import { form7203Boxes, shareholderBasisRow } from './form-7203-boxes.ts';
import { catalogBoxes, type AmountMap } from './full-form-box-core.ts';

function n(value: number | undefined): number {
  return value ?? 0;
}

/** Guaranteed service and capital payments flow to page 1 and Schedule K together. */
export function guaranteedPayments(result: BusinessReturnResult): number {
  return sumCents(result.k1s.map(k1 => k1.guaranteedPaymentsCents));
}

// Insurance belongs to the partner named on K-1 code M. Adding it to the
// generic deduction before allocation would split it across all partners.
function otherDeductions(input: BusinessIncomeInput, result: BusinessReturnResult): number {
  const shared = n(input.separateOtherDeductionsCents);
  if (result.form !== '1065') return shared;
  return sumCents([shared, ...result.k1s.map(k1 => n(k1.partnerMedicalCents))]);
}

function commonK(items: SeparateItems, partnership: boolean): Map<string, number> {
  return new Map<string, number>([
    ['2', n(items.rentalRealEstateCents)],
    [partnership ? '7' : '6', n(items.royaltiesCents)],
    [partnership ? '8' : '7', n(items.shortTermGainCents)],
    [partnership ? '9a' : '8a', n(items.longTermGainCents)],
    [partnership ? '10' : '9', n(items.section1231Cents)],
    [partnership ? '11' : '10', n(items.separateOtherIncomeCents)],
    [partnership ? '12' : '11', n(items.section179DeductionCents)],
  ]);
}

function partnerTotals(map: Map<string, number>, input: BusinessIncomeInput, result: BusinessReturnResult) {
  if (!result.k1s.length) return;
  const capital = sumCents(result.k1s.map(k => n(k.guaranteedCapitalCents)));
  const total = guaranteedPayments(result);
  map.set('4a', total - capital);
  map.set('4b', capital);
  map.set('4c', total);
  map.set('14a', sumCents(result.k1s.map(k => k.selfEmploymentEarningsCents)));
  const deemed = result.k1s.map(k => k.deemedDistributionCents);
  if (deemed.every(value => value !== undefined)) map.set('19a', sumCents([n(input.distributionsCents), ...deemed]));
  map.set('19b', sumCents(result.k1s.map(k => n(k.taxCapital?.propertyDistributedCents))));
}

function scheduleK(input: BusinessIncomeInput, result: BusinessReturnResult): AmountMap {
  const partnership = result.form === '1065';
  const map = commonK(input, partnership);
  map.set('1', result.ordinaryBusinessIncomeCents);
  map.set('3a', n(input.otherRentalIncomeCents));
  map.set('3b', n(input.otherRentalExpensesCents));
  map.set('3c', netRental(input));
  map.set(partnership ? '5' : '4', n(input.separatelyStatedInterestCents));
  map.set(partnership ? '6a' : '5a', n(input.separatelyStatedDividendsCents));
  const prefix = partnership ? '13' : '12';
  map.set(prefix + 'a', n(input.charitableCashCents));
  map.set(prefix + 'b', n(input.charitableNoncashCents));
  map.set(prefix + 'c', n(input.investmentInterestCents));
  map.set(prefix + 'd', n(input.section59eCents));
  map.set(prefix + 'e', otherDeductions(input, result));
  const code = partnership ? '18' : '16';
  map.set(code + 'a', n(input.separatelyStatedTaxExemptInterestCents));
  map.set(code + 'b', n(input.otherTaxExemptCents));
  map.set(code + 'c', n(input.nondeductibleExpensesCents));
  if (partnership) {
    partnerTotals(map, input, result);
    map.set('21', n(input.foreignTaxesCents));
  } else if (result.scheduleM2) {
    map.set('16c', n(input.nondeductibleExpensesCents) + result.scheduleM2.taxExemptExpensesCents);
    map.set('16d', n(input.distributionsCents) - result.scheduleM2.dividendDistributionsCents);
    // Schedule K reports gross repayments. Only Form 7203 nets open-account movements.
    map.set('16e', result.k1s.reduce((sum, row) => sum + n(row.shareholderLoanRepaymentsCents), 0));
    map.set('16f', n(input.foreignTaxesCents));
    map.set('17c', result.scheduleM2.dividendDistributionsCents);
    if (result.analysisIncomeCents !== undefined) map.set('18', result.analysisIncomeCents);
  }
  return map;
}

function partnerAmounts(result: BusinessReturnResult, index: number): AmountMap {
  const map = new Map<string, number>();
  const owner = result.k1s[index];
  const row = result.partnerBasis.find(item => item.ownerName === owner?.ownerName && item.ownerTin === owner.ownerTin);
  if (row === undefined) return map;
  map.set('1', row.beginningOutsideBasisCents);
  map.set('2', row.capitalContributionsCents);
  map.set('3', row.liabilityShareIncreaseCents);
  map.set('4', row.incomeIncreasesCents);
  map.set('5', row.distributionsCents);
  map.set('6', row.nondeductibleExpensesCents);
  map.set('7', row.allowableLossCents);
  map.set('8', row.liabilityShareDecreaseCents);
  map.set('9', row.endingOutsideBasisCents);
  map.set('10', row.suspendedLossCarryforwardCents);
  map.set('11', row.suspendedNondeductibleCents);
  map.set('12', row.excessDistributionGainCents);
  return map;
}

function codedItems(map: Map<string, number>, k1: BusinessReturnResult['k1s'][number], partnership: boolean): void {
  const basis = partnership ? '18' : '16';
  map.set(basis + 'A', k1.taxExemptInterestCents);
  map.set(basis + 'B', n(k1.otherTaxExemptCents));
  map.set(basis + 'C', n(k1.nondeductibleExpensesCents));
  const deductions = partnership ? '13' : '12';
  map.set(deductions + '-cash', n(k1.charitableCashCents));
  map.set(deductions + '-property', n(k1.charitableNoncashCents));
  map.set(deductions + 'H', n(k1.investmentInterestCents));
  map.set(deductions + 'J', n(k1.section59eCents));
  map.set(deductions + '-other', n(k1.separateOtherDeductionsCents));
}

type K1 = BusinessReturnResult['k1s'][number];
const SEPARATE_DISTRIBUTION_CODES = 2025;

function partnerDistributions(map: Map<string, number>, k1: K1, year: number): void {
  const property = n(k1.taxCapital?.propertyDistributedCents);
  const deemed = k1.deemedDistributionCents;
  if (year < SEPARATE_DISTRIBUTION_CODES) {
    if (deemed !== undefined) map.set('19A', k1.distributionsCents + deemed);
    map.set('19C', property);
    return;
  }
  map.set('19A', 0);
  map.set('19C', 0);
  if (deemed !== undefined) map.set('19D', deemed);
  map.set('19F', 0);
  map.set('19G', 0);
  map.set(k1.serviceDistributions ? '19F' : '19A', k1.distributionsCents);
  map.set(k1.serviceDistributions ? '19G' : '19C', property);
}

function itemL(map: Map<string, number>, k1: K1): void {
  const account = k1.taxCapital;
  if (!account) return;
  if (account.beginningCents !== undefined) map.set('L-begin', account.beginningCents);
  map.set('L-contributed', account.cashContributedCents + account.propertyContributedCents);
  map.set('L-income', account.netIncomeCents);
  map.set('L-other', account.increaseCents - account.decreaseCents);
  map.set('L-withdrawn', k1.distributionsCents + account.propertyDistributedCents);
  if (account.endingCents !== undefined) map.set('L-end', account.endingCents);
}

function k1Amounts(result: BusinessReturnResult, index: number): AmountMap {
  const k1 = result.k1s[index];
  if (!k1) return new Map();
  const partnership = result.form === '1065';
  const map = commonK(k1, partnership);
  codedItems(map, k1, partnership);
  map.set('1', k1.ordinaryBusinessIncomeCents);
  map.set('3', netRental(k1));
  map.set(partnership ? '5' : '4', k1.interestIncomeCents);
  map.set(partnership ? '6a' : '5a', k1.dividendsCents);
  if (partnership) {
    map.set('4a', k1.guaranteedPaymentsCents - n(k1.guaranteedCapitalCents));
    map.set('4b', n(k1.guaranteedCapitalCents));
    map.set('4c', k1.guaranteedPaymentsCents);
    map.set('13M', n(k1.partnerMedicalCents));
    map.set('14', k1.selfEmploymentEarningsCents);
    partnerDistributions(map, k1, result.taxYear);
    itemL(map, k1);
    map.set('21', n(k1.foreignTaxesCents));
  } else if (result.scheduleM2) {
    const dividends = dividendShares(result.k1s, result.scheduleM2.dividendDistributionsCents);
    const basis = shareholderBasisRow(result, index);
    if (basis) {
      map.set('I-begin', basis.beginningLoanBalanceCents);
      map.set('I-end', basis.endingLoanBalanceCents);
    }
    map.set('16D', k1.distributionsCents - n(dividends[index]));
    map.set('16E', n(k1.shareholderLoanRepaymentsCents));
    map.set('16F', n(k1.foreignTaxesCents));
  }
  return map;
}

/** Render the aggregate Schedule K for the return's entity type. */
export function scheduleKBoxes(input: BusinessIncomeInput, result: BusinessReturnResult): GovernmentFormBox[] {
  const amounts = scheduleK(input, result);
  return result.form === '1065'
    ? catalogBoxes('f1065K', FORM_1065_K_LINES, amounts)
    : catalogBoxes('f1120sK', FORM_1120S_K_LINES, amounts);
}

/** Match the selected K-1 and its supporting basis calculation. */
export function ownerBoxes(result: BusinessReturnResult, index: number): GovernmentFormBox[] {
  const amounts = k1Amounts(result, index);
  if (result.form === '1065') {
    return [
      ...catalogBoxes('f1065K1', FORM_1065_ITEM_L_LINES, amounts),
      ...catalogBoxes('f1065K1', FORM_1065_K1_LINES, amounts),
      ...catalogBoxes('partnerBasis', PARTNER_BASIS_LINES, partnerAmounts(result, index)),
    ];
  }
  return [...catalogBoxes('f1120sK1', FORM_1120S_K1_LINES, amounts), ...form7203Boxes(result, index)];
}
