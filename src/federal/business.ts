/**
 * Federal Business Return Core Calculators & Workpapers:
 * - Form 1120-S (S Corporation + Shareholder Schedule K-1 allocations)
 * - Form 1065 (Partnership + Partner Schedule K-1 allocations)
 * - Form 1120 (C Corporation 21% flat tax + Schedule M-1 reconciliation)
 */
import { applyRateBps, clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import type {
  BusinessIncomeInput,
  BusinessReturnResult,
  GeneratedK1,
} from './business-types.ts';
import { computeForm7203Batch } from './form-7203.ts';
import { allocateK1s, guaranteedTotal } from './k1-allocation.ts';
import { computePartnerBasisBatch } from './partner-basis.ts';
import { returnIncome } from './partner-capital.ts';
import { computeScheduleL } from './schedule-l.ts';
import { computeScheduleM2 } from './schedule-m2.ts';
import type { TaxDiagnostic } from './types.ts';

export type {
  BusinessIncomeInput,
  BusinessReturnResult,
  Form7203Result,
  GeneratedK1,
  OwnerShareInput,
  PartnerBasisResult,
  ScheduleLColumnInput,
  ScheduleLColumnResult,
  ScheduleLResult,
  ScheduleM2Input,
  ScheduleM2Result,
} from './business-types.ts';

function otherBusinessIncome(input: BusinessIncomeInput): Cents {
  return sumCents([input.ordinaryDispositionCents ?? 0, input.businessOtherIncomeCents ?? 0]);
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
    ordinaryBusinessIncomeCents: sumCents([grossProfitCents, otherBusinessIncome(input), -totalDeductionsCents]),
  };
}

function nondeductibleShares(k1s: readonly GeneratedK1[]): Cents[] {
  return k1s.map(k1 => k1.nondeductibleExpensesCents ?? 0);
}

function emptyPassThrough(p: {
  readonly form: '1120-S' | '1065';
  readonly input: BusinessIncomeInput;
  readonly totals: ReturnType<typeof computeCommonBusinessTotals>;
  readonly k1s: readonly GeneratedK1[];
  readonly extras: Pick<BusinessReturnResult, 'scheduleL' | 'scheduleM2' | 'form7203' | 'partnerBasis' | 'diagnostics'>;
}): BusinessReturnResult {
  const analysisIncomeCents = returnIncome(p.input, p.totals.ordinaryBusinessIncomeCents, p.k1s);
  const book = p.input.bookIncomeCents;
  return {
    form: p.form,
    taxYear: p.input.taxYear,
    entityName: p.input.entityName,
    ein: p.input.ein,
    ...p.totals,
    corporateTaxCents: 0,
    balanceDueCents: 0,
    refundCents: 0,
    scheduleM1BookToTaxDiffCents: book === undefined ? p.input.nondeductibleExpensesCents ?? 0 : analysisIncomeCents - book,
    analysisIncomeCents,
    k1s: p.k1s,
    ...p.extras,
  };
}

function scheduleLBundle(input: BusinessIncomeInput, partnership = false): {
  readonly scheduleL: BusinessReturnResult['scheduleL'];
  readonly diagnostics: readonly TaxDiagnostic[];
} {
  return computeScheduleL(input.scheduleLBeginning, input.scheduleLEnding, partnership);
}

/** Operation `computeForm1120S`. */
export function computeForm1120S(input: BusinessIncomeInput): BusinessReturnResult {
  getFederalTaxPack(input.taxYear);
  const totals = computeCommonBusinessTotals(input);
  const nondeductible = sumCents([input.nondeductibleExpensesCents ?? 0, input.scheduleM2?.taxExemptExpensesCents ?? 0]);
  const k1s = allocateK1s({ ...input, nondeductibleExpensesCents: nondeductible }, totals.ordinaryBusinessIncomeCents, false);
  const lBundle = scheduleLBundle(input);
  const scheduleM2 = computeScheduleM2(input, totals.ordinaryBusinessIncomeCents);
  const form7203 = computeForm7203Batch(input.owners ?? [], k1s, nondeductibleShares(k1s), scheduleM2);
  return emptyPassThrough({
    form: '1120-S',
    input,
    totals,
    k1s,
    extras: {
      scheduleL: lBundle.scheduleL,
      scheduleM2,
      form7203,
      partnerBasis: [],
      diagnostics: lBundle.diagnostics,
    },
  });
}

/** Operation `computeForm1065`. */
export function computeForm1065(input: BusinessIncomeInput): BusinessReturnResult {
  getFederalTaxPack(input.taxYear);
  const gpTotal = sumCents((input.owners ?? []).map(guaranteedTotal));
  const totals = computeCommonBusinessTotals({
    ...input,
    otherDeductionsCents: (input.otherDeductionsCents ?? 0) + gpTotal,
  });
  const k1s = allocateK1s(input, totals.ordinaryBusinessIncomeCents, true);
  const lBundle = scheduleLBundle(input, true);
  const partnerBasis = computePartnerBasisBatch(input.owners ?? [], k1s, nondeductibleShares(k1s));
  return emptyPassThrough({
    form: '1065',
    input,
    totals,
    k1s,
    extras: {
      scheduleL: lBundle.scheduleL,
      scheduleM2: null,
      form7203: [],
      partnerBasis,
      diagnostics: lBundle.diagnostics,
    },
  });
}

/** Operation `computeForm1120`. */
export function computeForm1120(input: BusinessIncomeInput): BusinessReturnResult {
  const pack = getFederalTaxPack(input.taxYear);
  const totals = computeCommonBusinessTotals(input);
  const taxable = clampMinZero(totals.ordinaryBusinessIncomeCents + (input.separatelyStatedInterestCents ?? 0) + (input.separatelyStatedDividendsCents ?? 0));
  const corporateTaxCents = applyRateBps(taxable, pack.corporateFlatRateBps);
  const paid = clampMinZero(input.estimatedPaymentsCents ?? 0);
  const bookDiff = input.bookIncomeCents !== undefined ? taxable - input.bookIncomeCents : (input.nondeductibleExpensesCents ?? 0);
  const lBundle = scheduleLBundle(input);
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
    scheduleL: lBundle.scheduleL,
    scheduleM2: null,
    form7203: [],
    partnerBasis: [],
    diagnostics: lBundle.diagnostics,
  };
}
