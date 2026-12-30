/** Schedule K and selected owner's K-1 and basis workpaper. */
import type { BusinessIncomeInput, BusinessReturnResult, SeparateItems } from '../federal/business-types.ts';
import { dividendShares } from '../federal/form-7203.ts';
import { netRental, negativeItems, positiveItems } from '../federal/separate-items.ts';
import { FORM_1120S_K1_LINES, FORM_1120S_K_LINES } from '../ui/irs-form-lines.ts';
import { FORM_1065_K1_LINES, FORM_1065_K_LINES } from '../ui/irs-form-lines-more.ts';
import { PARTNER_BASIS_LINES } from '../ui/irs-form-lines-invest.ts';
import type { GovernmentFormBox } from '../workpapers/types.ts';
import { form7203Boxes } from './form-7203-boxes.ts';
import { catalogBoxes, type AmountMap } from './full-form-box-core.ts';

function n(value: number | undefined): number {
  return value ?? 0;
}

/** Guaranteed service payments flow to page 1 and Schedule K together. */
export function guaranteedPayments(result: BusinessReturnResult): number {
  return result.k1s.reduce((sum, k1) => sum + k1.guaranteedPaymentsCents, 0);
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
  map.set(prefix + 'e', n(input.separateOtherDeductionsCents));
  const code = partnership ? '18' : '16';
  map.set(code + 'a', n(input.separatelyStatedTaxExemptInterestCents));
  map.set(code + 'b', n(input.otherTaxExemptCents));
  map.set(code + 'c', n(input.nondeductibleExpensesCents));
  if (partnership) {
    map.set('4a', guaranteedPayments(result));
    map.set('4c', guaranteedPayments(result));
    map.set('14a', result.k1s.reduce((sum, k) => sum + k.selfEmploymentEarningsCents, 0));
    map.set('19a', n(input.distributionsCents));
    map.set('21', n(input.foreignTaxesCents));
  } else if (result.scheduleM2) {
    map.set('16d', n(input.distributionsCents) - result.scheduleM2.dividendDistributionsCents);
    map.set('16e', result.form7203.reduce((sum, row) => sum + row.repaymentsCents, 0));
    map.set('16f', n(input.foreignTaxesCents));
    map.set('17c', result.scheduleM2.dividendDistributionsCents);
    map.set('18', result.ordinaryBusinessIncomeCents + n(input.separatelyStatedInterestCents) +
      n(input.separatelyStatedDividendsCents) + positiveItems(input) - negativeItems(input));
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
  return map;
}

function k1Amounts(result: BusinessReturnResult, index: number): AmountMap {
  const k1 = result.k1s[index];
  if (!k1) return new Map();
  const partnership = result.form === '1065';
  const map = commonK(k1, partnership);
  map.set('1', k1.ordinaryBusinessIncomeCents);
  map.set('3', netRental(k1));
  map.set(partnership ? '5' : '4', k1.interestIncomeCents);
  map.set(partnership ? '6a' : '5a', k1.dividendsCents);
  if (partnership) {
    map.set('4a', k1.guaranteedPaymentsCents);
    map.set('4c', k1.guaranteedPaymentsCents);
    map.set('14', k1.selfEmploymentEarningsCents);
    map.set('19', k1.distributionsCents);
    map.set('21', n(k1.foreignTaxesCents));
  } else if (result.scheduleM2) {
    const dividends = dividendShares(result.k1s, result.scheduleM2.dividendDistributionsCents);
    map.set('16', k1.distributionsCents - n(dividends[index]));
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
      ...catalogBoxes('f1065K1', FORM_1065_K1_LINES, amounts),
      ...catalogBoxes('partnerBasis', PARTNER_BASIS_LINES, partnerAmounts(result, index)),
    ];
  }
  return [...catalogBoxes('f1120sK1', FORM_1120S_K1_LINES, amounts), ...form7203Boxes(result, index)];
}
