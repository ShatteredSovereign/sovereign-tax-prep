/**
 * Federal Business Return Core Calculators & Workpapers:
 * - Form 1120-S (S Corporation + Shareholder Schedule K-1 allocations)
 * - Form 1065 (Partnership + Partner Schedule K-1 allocations)
 * - Form 1120 (C Corporation 21% flat tax + Schedule M-1 reconciliation)
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import type { TaxYear } from '../tax-packs/types.ts';

const FULL_OWNERSHIP_BPS = 10_000;

/** Type `OwnerShareInput`. */
export interface OwnerShareInput {
  readonly name: string;
  readonly tin: string;
  readonly ownershipBps: number; // 10000 = 100.00%
  readonly guaranteedPaymentsCents?: Cents;
  readonly generalPartner?: boolean;
}

/** Type `BusinessIncomeInput`. */
export interface BusinessIncomeInput {
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly ein: string;
  readonly grossReceiptsCents: Cents;
  readonly returnsAndAllowancesCents?: Cents;
  readonly costOfGoodsSoldCents?: Cents;
  readonly officerCompensationCents?: Cents;
  readonly salariesAndWagesCents?: Cents;
  readonly rentExpenseCents?: Cents;
  readonly depreciationForm4562Cents?: Cents;
  readonly otherDeductionsCents?: Cents;
  readonly separatelyStatedInterestCents?: Cents;
  readonly separatelyStatedDividendsCents?: Cents;
  readonly distributionsCents?: Cents;
  readonly owners?: readonly OwnerShareInput[];
  readonly bookIncomeCents?: Cents;
  readonly nondeductibleExpensesCents?: Cents;
  readonly estimatedPaymentsCents?: Cents;
}

/** Type `GeneratedK1`. */
export interface GeneratedK1 {
  readonly ownerName: string;
  readonly ownerTin: string;
  readonly ownershipBps: number;
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly interestIncomeCents: Cents;
  readonly dividendsCents: Cents;
  readonly guaranteedPaymentsCents: Cents;
  readonly selfEmploymentEarningsCents: Cents;
  readonly distributionsCents: Cents;
}

/** Type `BusinessReturnResult`. */
export interface BusinessReturnResult {
  readonly form: '1120-S' | '1065' | '1120';
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly ein: string;
  readonly grossProfitCents: Cents;
  readonly totalDeductionsCents: Cents;
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly corporateTaxCents: Cents;
  readonly balanceDueCents: Cents;
  readonly refundCents: Cents;
  readonly scheduleM1BookToTaxDiffCents: Cents;
  readonly k1s: readonly GeneratedK1[];
}

function validateOwnershipBps(owners: readonly OwnerShareInput[]): void {
  if (owners.length === 0) return;
  const total = sumCents(owners.map((o) => o.ownershipBps));
  if (total !== FULL_OWNERSHIP_BPS) {
    fail('INVALID_INPUT', `Owner ownership basis points must sum to 10000 (100%); received ${total}`);
  }
}

function computeCommonBusinessTotals(input: BusinessIncomeInput): {
  grossProfitCents: Cents;
  totalDeductionsCents: Cents;
  ordinaryBusinessIncomeCents: Cents;
} {
  const netSales = input.grossReceiptsCents - (input.returnsAndAllowancesCents ?? 0);
  const grossProfitCents = netSales - (input.costOfGoodsSoldCents ?? 0);
  const totalDeductionsCents =
    (input.officerCompensationCents ?? 0) +
    (input.salariesAndWagesCents ?? 0) +
    (input.rentExpenseCents ?? 0) +
    (input.depreciationForm4562Cents ?? 0) +
    (input.otherDeductionsCents ?? 0);
  return {
    grossProfitCents,
    totalDeductionsCents,
    ordinaryBusinessIncomeCents: grossProfitCents - totalDeductionsCents,
  };
}

function computePartnerSe(isPartnership: boolean, o: OwnerShareInput, shareOrdinary: Cents, gp: Cents): Cents {
  if (!isPartnership || o.generalPartner === false) return 0;
  return shareOrdinary + gp;
}

function buildOwnerK1(
  o: OwnerShareInput,
  input: BusinessIncomeInput,
  ordinaryIncomeCents: Cents,
  isPartnership: boolean,
): GeneratedK1 {
  const shareOrdinary = applyRateBps(ordinaryIncomeCents, o.ownershipBps);
  const gp = isPartnership ? (o.guaranteedPaymentsCents ?? 0) : 0;
  const interest = input.separatelyStatedInterestCents ?? 0;
  const divs = input.separatelyStatedDividendsCents ?? 0;
  const dists = input.distributionsCents ?? 0;
  return {
    ownerName: o.name,
    ownerTin: o.tin,
    ownershipBps: o.ownershipBps,
    ordinaryBusinessIncomeCents: shareOrdinary,
    interestIncomeCents: applyRateBps(interest, o.ownershipBps),
    dividendsCents: applyRateBps(divs, o.ownershipBps),
    guaranteedPaymentsCents: gp,
    selfEmploymentEarningsCents: computePartnerSe(isPartnership, o, shareOrdinary, gp),
    distributionsCents: applyRateBps(dists, o.ownershipBps),
  };
}

function allocateK1s(input: BusinessIncomeInput, ordinaryIncomeCents: Cents, isPartnership: boolean): GeneratedK1[] {
  const owners = input.owners ?? [];
  validateOwnershipBps(owners);
  return owners.map((o) => buildOwnerK1(o, input, ordinaryIncomeCents, isPartnership));
}

/** Operation `computeForm1120S`. */
export function computeForm1120S(input: BusinessIncomeInput): BusinessReturnResult {
  getFederalTaxPack(input.taxYear);
  const totals = computeCommonBusinessTotals(input);
  const k1s = allocateK1s(input, totals.ordinaryBusinessIncomeCents, false);
  return {
    form: '1120-S',
    taxYear: input.taxYear,
    entityName: input.entityName,
    ein: input.ein,
    ...totals,
    corporateTaxCents: 0,
    balanceDueCents: 0,
    refundCents: 0,
    scheduleM1BookToTaxDiffCents: input.nondeductibleExpensesCents ?? 0,
    k1s,
  };
}

/** Operation `computeForm1065`. */
export function computeForm1065(input: BusinessIncomeInput): BusinessReturnResult {
  getFederalTaxPack(input.taxYear);
  const gpTotal = sumCents((input.owners ?? []).map((o) => o.guaranteedPaymentsCents ?? 0));
  const totals = computeCommonBusinessTotals({
    ...input,
    otherDeductionsCents: (input.otherDeductionsCents ?? 0) + gpTotal,
  });
  const k1s = allocateK1s(input, totals.ordinaryBusinessIncomeCents, true);
  return {
    form: '1065',
    taxYear: input.taxYear,
    entityName: input.entityName,
    ein: input.ein,
    ...totals,
    corporateTaxCents: 0,
    balanceDueCents: 0,
    refundCents: 0,
    scheduleM1BookToTaxDiffCents: input.nondeductibleExpensesCents ?? 0,
    k1s,
  };
}

/** Operation `computeForm1120`. */
export function computeForm1120(input: BusinessIncomeInput): BusinessReturnResult {
  const pack = getFederalTaxPack(input.taxYear);
  const totals = computeCommonBusinessTotals(input);
  const taxable = clampMinZero(totals.ordinaryBusinessIncomeCents + (input.separatelyStatedInterestCents ?? 0) + (input.separatelyStatedDividendsCents ?? 0));
  const corporateTaxCents = applyRateBps(taxable, pack.corporateFlatRateBps);
  const paid = clampMinZero(input.estimatedPaymentsCents ?? 0);
  const bookDiff = input.bookIncomeCents !== undefined ? taxable - input.bookIncomeCents : (input.nondeductibleExpensesCents ?? 0);
  return {
    form: '1120',
    taxYear: input.taxYear,
    entityName: input.entityName,
    ein: input.ein,
    ...totals,
    corporateTaxCents,
    balanceDueCents: clampMinZero(corporateTaxCents - paid),
    refundCents: clampMinZero(paid - corporateTaxCents),
    scheduleM1BookToTaxDiffCents: bookDiff,
    k1s: [],
  };
}
