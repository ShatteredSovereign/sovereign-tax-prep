/**
 * Form 1065 partner tax-basis capital and Schedule M-2.
 * See item L and Schedule M-2 in https://www.irs.gov/instructions/i1065.
 */
import { sumCents } from '../core/money.ts';
import type { BusinessIncomeInput, BusinessReturnResult, GeneratedK1, OwnerShareInput, TaxCapitalAccount } from './business-types.ts';
import { partnerLiabilityChange } from './partner-basis.ts';
import { negativeItems, nonnegative, positiveItems } from './separate-items.ts';

/** Schedule K includes partner medical in both 4c and 13e. Only their net
 * contribution to the income analysis belongs on M-1 and reverses on M-2. */
export function netGuaranteedPayments(k1s: readonly GeneratedK1[]): number {
  return sumCents(k1s.map(k1 => k1.guaranteedPaymentsCents - (k1.partnerMedicalCents ?? 0)));
}

/** Tax return side of Schedule M-1, independent of book balances and adjustments. */
export function returnIncome(input: BusinessIncomeInput, ordinary: number, k1s: readonly GeneratedK1[]): number {
  return sumCents([
    ordinary, input.separatelyStatedInterestCents ?? 0, input.separatelyStatedDividendsCents ?? 0,
    positiveItems(input), -negativeItems(input), netGuaranteedPayments(k1s),
  ]);
}

function partnerIncome(k1: GeneratedK1): number {
  // Guaranteed payment income is excluded from item L. Debt shares and suspended
  // losses affect outside basis separately, without limiting current capital losses.
  return sumCents([
    k1.ordinaryBusinessIncomeCents, k1.interestIncomeCents, k1.dividendsCents,
    positiveItems(k1), -negativeItems(k1), k1.taxExemptInterestCents, k1.otherTaxExemptCents ?? 0,
    -(k1.nondeductibleExpensesCents ?? 0),
  ]);
}

function taxCapital(owner: OwnerShareInput, k1: GeneratedK1): TaxCapitalAccount {
  const beginningCents = owner.beginningTaxCapitalCents;
  const cashContributedCents = nonnegative(owner.capitalContributionsCents, 'Cash contributions');
  const propertyContributedCents = nonnegative(owner.propertyContributionCents, 'Property contributions');
  const propertyDistributedCents = nonnegative(owner.propertyDistributionCents, 'Property distributions');
  const increaseCents = nonnegative(owner.capitalIncreaseCents, 'Capital increases');
  const decreaseCents = nonnegative(owner.capitalDecreaseCents, 'Capital decreases');
  const netIncomeCents = partnerIncome(k1);
  const endingCents = beginningCents === undefined ? undefined : sumCents([
    beginningCents, cashContributedCents, propertyContributedCents, netIncomeCents,
    increaseCents, -decreaseCents, -k1.distributionsCents, -propertyDistributedCents,
  ]);
  return {
    beginningCents, cashContributedCents, propertyContributedCents, netIncomeCents,
    increaseCents, decreaseCents, propertyDistributedCents, endingCents,
  };
}

/** Attach each partner's own capital and distribution data, preserving the cash amount. */
export function partnerK1(owner: OwnerShareInput, k1: GeneratedK1): GeneratedK1 {
  return {
    ...k1, taxCapital: taxCapital(owner, k1),
    guaranteedCapitalCents: owner.guaranteedCapitalCents,
    partnerMedicalCents: owner.partnerMedicalCents,
    deemedDistributionCents: owner.debtSharesPending ? undefined : Math.max(0, -partnerLiabilityChange(owner)),
    serviceDistributions: owner.serviceDistributions,
  };
}

function capitalSum(k1s: readonly GeneratedK1[], key: keyof TaxCapitalAccount): number {
  return sumCents(k1s.map(k1 => k1.taxCapital?.[key] ?? 0));
}

function otherIncreases(k1s: readonly GeneratedK1[]): number {
  return sumCents(k1s.map(k1 => sumCents([
    k1.taxExemptInterestCents, k1.otherTaxExemptCents ?? 0, k1.taxCapital?.increaseCents ?? 0,
  ])));
}

function otherDecreases(k1s: readonly GeneratedK1[]): number {
  const decreases = k1s.map(k1 => sumCents([k1.nondeductibleExpensesCents ?? 0, k1.taxCapital?.decreaseCents ?? 0]));
  return sumCents([netGuaranteedPayments(k1s), ...decreases]);
}

/** Reverse the guaranteed payment income included in line 3 once on line 7. */
export function partnerCapitalTotals(result: BusinessReturnResult): Map<string, number> {
  const { k1s, analysisIncomeCents } = result;
  const map = new Map<string, number>();
  if (analysisIncomeCents === undefined) return map;
  map.set('3', analysisIncomeCents);
  if (k1s.length === 0 || k1s.some(k1 => !k1.taxCapital)) return map;
  const cash = capitalSum(k1s, 'cashContributedCents');
  const property = capitalSum(k1s, 'propertyContributedCents');
  const increases = otherIncreases(k1s);
  const draws = sumCents(k1s.map(k1 => k1.distributionsCents));
  const withdrawals = capitalSum(k1s, 'propertyDistributedCents');
  const decreases = otherDecreases(k1s);
  const reductions = sumCents([draws, withdrawals, decreases]);
  map.set('2a', cash);
  map.set('2b', property);
  map.set('4', increases);
  map.set('6a', draws);
  map.set('6b', withdrawals);
  map.set('7', decreases);
  map.set('8', reductions);
  if (k1s.some(k1 => k1.taxCapital?.beginningCents === undefined)) return map;
  const opening = capitalSum(k1s, 'beginningCents');
  const additions = sumCents([opening, cash, property, analysisIncomeCents, increases]);
  map.set('1', opening);
  map.set('5', additions);
  map.set('9', sumCents([additions, -reductions]));
  return map;
}
