/**
 * Master Federal Form 1040 Engine orchestrating Schedules 1, 2, 3, A, B, C, D, E, SE,
 * Form 8949, Form 8995 (QBI), Form 8606, and Form 4562 (bolted from sovereign-fixed-assets).
 */
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { getFederalTaxPack, type FederalTaxPack } from '../tax-packs/registry.ts';
import { computeCtcAndActc, computeDeduction, computeEitc, computeSaversCredit, computeSeniorDeduction } from './schedules-credits.ts';
import {
  computeForm8606,
  computeScheduleB,
  computeScheduleC,
  computeScheduleD,
  computeScheduleE,
} from './schedules-income.ts';
import {
  computeAdditionalMedicareTax,
  computeForeignTaxCredit,
  computeNiit,
  computeQbiDeduction,
  computeRegularAndLtcgTax,
  computeScheduleSe,
} from './schedules-tax.ts';
import { assertForm1040Input } from './input-validation.ts';
import type { CalculationTraceEntry, Form1040Input, Form1040Result, TaxDiagnostic } from './types.ts';

function collectDiagnostics(input: Form1040Input, packStatus: 'FINAL' | 'DRAFT'): TaxDiagnostic[] {
  const diags: TaxDiagnostic[] = [];
  if (packStatus === 'DRAFT') {
    diags.push({
      severity: 'warning',
      code: 'DRAFT_TAX_PACK',
      message: `Tax year ${input.taxYear} federal pack is DRAFT; verify against final IRS instructions before filing.`,
    });
  }
  if (input.filingMode === 'cpa' && !input.paidPreparer) {
    diags.push({
      severity: 'error',
      code: 'MISSING_CPA_CREDENTIALS',
      message: 'CPA filing mode requires PTIN, EFIN, and Practitioner PIN credentials.',
    });
  }
  if (input.filingMode === 'diy' && input.paidPreparer) {
    diags.push({
      severity: 'warning',
      code: 'DIY_WITH_PREPARER_IGNORED',
      message: 'DIY Self-Prepared mode ignores paid preparer credentials; switch filingMode to "cpa" if paid preparer.',
    });
  }
  return diags;
}

function sumField<T>(items: readonly T[] | undefined, getter: (item: T) => Cents | undefined): Cents {
  if (!items) return 0;
  return sumCents(items.map((x) => getter(x) ?? 0));
}

function sumWithholding(input: Form1040Input): Cents {
  return (
    sumField(input.w2s, (w) => w.federalWithheldCents) +
    sumField(input.forms1099Int, (i) => i.federalWithheldCents) +
    sumField(input.forms1099Div, (d) => d.federalWithheldCents) +
    sumField(input.forms1099Nec, (n) => n.federalWithheldCents) +
    sumField(input.forms1099R, (r) => r.federalWithheldCents)
  );
}

function buildTrace(r: Omit<Form1040Result, 'trace' | 'diagnostics'>): CalculationTraceEntry[] {
  return [
    { form: '1040', line: '1a', label: 'Total W-2 wages', amountCents: r.wagesCents, irsCitation: 'Form 1040 Instructions, Line 1a' },
    { form: '1040', line: '2b', label: 'Taxable interest', amountCents: r.taxableInterestCents, irsCitation: 'Form 1040 Line 2b / Schedule B' },
    { form: '1040', line: '3b', label: 'Ordinary dividends', amountCents: r.ordinaryDividendsCents, irsCitation: 'Form 1040 Line 3b / Schedule B' },
    { form: '1040', line: '7', label: 'Capital gain or (loss)', amountCents: r.capitalGainOrLossCents, irsCitation: 'Schedule D / Form 8949' },
    { form: '1040', line: '8', label: 'Additional income from Schedule 1', amountCents: r.schedule1AdditionalIncomeCents, irsCitation: 'Schedule 1 Part I (Schedules C & E)' },
    { form: '1040', line: '9', label: 'Total income', amountCents: r.totalIncomeCents, irsCitation: 'Form 1040 Line 9' },
    { form: '1040', line: '11', label: 'Adjusted Gross Income (AGI)', amountCents: r.agiCents, irsCitation: 'Form 1040 Line 11' },
    { form: '1040', line: '12', label: 'Standard or itemized deduction', amountCents: r.deductionAmountCents, irsCitation: 'Form 1040 Line 12 / Schedule A' },
    { form: '1040', line: '13a', label: 'Qualified Business Income deduction', amountCents: r.qbiDeductionCents, irsCitation: 'Form 8995 / IRC § 199A' },
    { form: '1040', line: '13b', label: 'Enhanced deduction for seniors (Schedule 1-A)', amountCents: r.seniorDeductionCents, irsCitation: 'IRC §151(d)(5)(C) / Schedule 1-A Part V / Form 1040 Line 13b' },
    { form: '1040', line: '15', label: 'Taxable income', amountCents: r.taxableIncomeCents, irsCitation: 'Form 1040 Line 15' },
    { form: '1040', line: '16', label: 'Tax (Ordinary + LTCG/QDIV Worksheet)', amountCents: r.regularAndLtcgTaxCents, irsCitation: 'Form 1040 Line 16' },
    { form: '1040', line: '20', label: 'Schedule 3 nonrefundable credits', amountCents: r.schedule3NonrefundableCreditsCents, irsCitation: 'Schedule 3 Part I (FTC / Savers Credit)' },
    { form: '1040', line: '23', label: 'Other taxes from Schedule 2', amountCents: r.schedule2OtherTaxesCents, irsCitation: 'Schedule 2 (SE, NIIT, Addl Medicare)' },
    { form: '1040', line: '24', label: 'Total tax', amountCents: r.totalTaxCents, irsCitation: 'Form 1040 Line 24' },
    { form: '1040', line: '33', label: 'Total payments & refundable credits', amountCents: r.totalPaymentsCents, irsCitation: 'Form 1040 Line 33' },
    { form: '1040', line: '34', label: 'Overpaid / Refund', amountCents: r.refundCents, irsCitation: 'Form 1040 Line 34' },
    { form: '1040', line: '37', label: 'Amount you owe', amountCents: r.amountOwedCents, irsCitation: 'Form 1040 Line 37' },
  ];
}

function schedule1Adjustments(input: Form1040Input, halfSeCents: Cents): {
  readonly seHealthCents: Cents;
  readonly seRetirementCents: Cents;
  readonly schedule1AdjustmentsCents: Cents;
} {
  const seHealthCents = clampMinZero(input.selfEmployedHealthInsuranceCents ?? 0);
  const seRetirementCents = clampMinZero(input.selfEmployedRetirementPlanCents ?? 0);
  return {
    seHealthCents,
    seRetirementCents,
    schedule1AdjustmentsCents:
      halfSeCents + seHealthCents + seRetirementCents + clampMinZero(input.otherAdjustmentsToIncomeCents ?? 0),
  };
}

function computeIncomeStage(input: Form1040Input, pack: FederalTaxPack) {
  const w2s = input.w2s ?? [];
  const wagesCents = sumCents(w2s.map((w) => w.wagesCents));
  const w2SsWages = sumCents(w2s.map((w) => w.socialSecurityWagesCents));
  const w2MedWages = sumCents(w2s.map((w) => w.medicareWagesCents));
  const schedB = computeScheduleB(input);
  const schedC = computeScheduleC(input);
  const schedD = computeScheduleD(input, pack, schedB.capitalGainDistributionsCents);
  const schedE = computeScheduleE(input);
  const f8606 = computeForm8606(input.form8606);
  const non8606Ira = sumCents((input.forms1099R ?? []).map((r) => r.taxableAmountCents));
  const iraDistributionsTaxableCents = input.form8606 ? f8606.taxableDistributionCents : non8606Ira;
  const schedule1AdditionalIncomeCents =
    schedC.netProfitCents + schedE.totalScheduleECents +
    (input.form4797OrdinaryGainLossCents ?? 0) + (input.otherIncomeCents ?? 0);
  const totalIncomeCents =
    wagesCents + schedB.taxableInterestCents + schedB.ordinaryDividendsCents +
    iraDistributionsTaxableCents + schedD.deductibleOn1040Cents + schedule1AdditionalIncomeCents;
  const seResult = computeScheduleSe(schedC.netProfitCents + schedE.k1SeEarningsCents, w2SsWages, pack);
  const adj = schedule1Adjustments(input, seResult.deductibleHalfCents);
  const agiCents = totalIncomeCents - adj.schedule1AdjustmentsCents;
  return {
    wagesCents, w2MedWages, schedB, schedC, schedD, schedE, f8606,
    iraDistributionsTaxableCents, schedule1AdditionalIncomeCents, totalIncomeCents,
    seResult, seHealthCents: adj.seHealthCents, seRetirementCents: adj.seRetirementCents,
    schedule1AdjustmentsCents: adj.schedule1AdjustmentsCents, agiCents,
  };
}

function computeTaxAndCreditsStage(
  input: Form1040Input,
  pack: FederalTaxPack,
  inc: ReturnType<typeof computeIncomeStage>,
) {
  const ded = computeDeduction(input, inc.agiCents, pack);
  const seniorDeductionCents = computeSeniorDeduction(input, inc.agiCents, pack);
  const taxableBeforeQbi = clampMinZero(inc.agiCents - ded.deductionAmountCents - seniorDeductionCents);
  const netCapGain = Math.max(0, Math.min(inc.schedD.netLongTermCents, inc.schedD.combinedGainOrLossCents));
  const useIrsTaxTable = input.useIrsTaxTable ?? true;
  const qbiReductionCents = inc.seResult.deductibleHalfCents + inc.seHealthCents + inc.seRetirementCents;
  const qbi = computeQbiDeduction({
    currentYearQbiCents: clampMinZero(inc.schedC.qbiEligibleCents + inc.schedE.k1QbiEligibleCents - qbiReductionCents),
    priorYearQbiLossCents: input.priorYearSaly?.qbiLossCarryforwardCents ?? 0,
    taxableBeforeQbiCents: taxableBeforeQbi,
    netCapitalGainCents: netCapGain + inc.schedB.qualifiedDividendsCents,
    filingStatus: input.filingStatus,
    pack,
    roundToWholeDollars: useIrsTaxTable,
  });
  const taxableIncomeCents = clampMinZero(taxableBeforeQbi - qbi.deductionCents);
  const regularAndLtcgTaxCents = computeRegularAndLtcgTax({
    taxableIncomeCents,
    qualifiedDividendsCents: inc.schedB.qualifiedDividendsCents,
    netLongTermGainCents: netCapGain,
    filingStatus: input.filingStatus,
    pack,
    useIrsTaxTable,
  });
  const nii = inc.schedB.taxableInterestCents + inc.schedB.ordinaryDividendsCents +
    clampMinZero(inc.schedD.deductibleOn1040Cents) + clampMinZero(inc.schedE.rentalNetCents);
  const niitCents = computeNiit(inc.agiCents, nii, input.filingStatus, pack);
  const additionalMedicareTaxCents = computeAdditionalMedicareTax(
    inc.w2MedWages + inc.seResult.netSeEarningsCents,
    input.filingStatus,
    pack,
  );
  const schedule2OtherTaxesCents = inc.seResult.totalSeTaxCents + niitCents + additionalMedicareTaxCents;
  const totalTaxBeforeCreditsCents = regularAndLtcgTaxCents + schedule2OtherTaxesCents;
  const credits = computeCreditsStage({ input, pack, inc, totalTaxBeforeCreditsCents, nii });
  return {
    ded, seniorDeductionCents, qbi, taxableIncomeCents, regularAndLtcgTaxCents, niitCents, additionalMedicareTaxCents,
    schedule2OtherTaxesCents, totalTaxBeforeCreditsCents, ...credits,
  };
}

function computeCreditsStage(p: {
  readonly input: Form1040Input;
  readonly pack: FederalTaxPack;
  readonly inc: ReturnType<typeof computeIncomeStage>;
  readonly totalTaxBeforeCreditsCents: Cents;
  readonly nii: Cents;
}) {
  const { input, pack, inc, totalTaxBeforeCreditsCents, nii } = p;
  const earnedIncome = inc.wagesCents + clampMinZero(inc.schedC.netProfitCents + inc.schedE.k1SeEarningsCents - inc.seResult.deductibleHalfCents);
  const dependents = input.dependents ?? [];
  const ctc = computeCtcAndActc({
    dependents, agiCents: inc.agiCents, earnedIncomeCents: earnedIncome,
    taxBeforeCreditsCents: totalTaxBeforeCreditsCents, filingStatus: input.filingStatus, pack,
  });
  const taxAfterCtc = clampMinZero(totalTaxBeforeCreditsCents - ctc.nonrefundableCents);
  const foreignTaxCreditCents = computeForeignTaxCredit({
    explicitCreditCents: input.foreignTaxCreditCents,
    form1099DivForeignTaxPaidCents: inc.schedB.foreignTaxPaidCents,
    filingStatus: input.filingStatus,
    taxRemainingCents: taxAfterCtc,
  });
  const saversCreditCents = computeSaversCredit({
    contributionsCents: input.retirementSaverContributionsCents ?? 0, agiCents: inc.agiCents,
    filingStatus: input.filingStatus, taxRemainingCents: clampMinZero(taxAfterCtc - foreignTaxCreditCents), pack,
  });
  const eitcCents = computeEitc({
    dependents, earnedIncomeCents: earnedIncome, agiCents: inc.agiCents,
    investmentIncomeCents: nii + inc.schedB.taxExemptInterestCents, filingStatus: input.filingStatus, pack,
  });
  return { ctc, foreignTaxCreditCents, saversCreditCents, eitcCents };
}

function assembleResult(
  input: Form1040Input,
  pack: FederalTaxPack,
  inc: ReturnType<typeof computeIncomeStage>,
  tc: ReturnType<typeof computeTaxAndCreditsStage>,
): Omit<Form1040Result, 'trace' | 'diagnostics'> {
  const schedule3NonrefundableCreditsCents = tc.foreignTaxCreditCents + tc.saversCreditCents;
  const totalTaxCents = clampMinZero(tc.totalTaxBeforeCreditsCents - tc.ctc.nonrefundableCents - schedule3NonrefundableCreditsCents);
  const federalWithholdingCents = sumWithholding(input);
  const estimatedPaymentsCents = clampMinZero(input.estimatedTaxPaymentsCents ?? 0);
  const totalPaymentsCents = federalWithholdingCents + estimatedPaymentsCents + tc.ctc.refundableActcCents + tc.eitcCents;
  return {
    taxYear: input.taxYear, packMeta: pack.meta, filingStatus: input.filingStatus, filingMode: input.filingMode,
    wagesCents: inc.wagesCents, taxableInterestCents: inc.schedB.taxableInterestCents,
    taxExemptInterestCents: inc.schedB.taxExemptInterestCents, ordinaryDividendsCents: inc.schedB.ordinaryDividendsCents,
    qualifiedDividendsCents: inc.schedB.qualifiedDividendsCents, iraDistributionsTaxableCents: inc.iraDistributionsTaxableCents,
    capitalGainOrLossCents: inc.schedD.deductibleOn1040Cents, scheduleCNetProfitCents: inc.schedC.netProfitCents,
    scheduleENetIncomeCents: inc.schedE.totalScheduleECents, schedule1AdditionalIncomeCents: inc.schedule1AdditionalIncomeCents,
    totalIncomeCents: inc.totalIncomeCents, deductibleHalfSeTaxCents: inc.seResult.deductibleHalfCents,
    schedule1AdjustmentsCents: inc.schedule1AdjustmentsCents, agiCents: inc.agiCents,
    standardDeductionCents: tc.ded.standardDeductionCents, itemizedDeductionCents: tc.ded.itemizedDeductionCents,
    deductionUsed: tc.ded.deductionUsed, deductionAmountCents: tc.ded.deductionAmountCents,
    seniorDeductionCents: tc.seniorDeductionCents,
    qbiDeductionCents: tc.qbi.deductionCents, taxableIncomeCents: tc.taxableIncomeCents,
    regularAndLtcgTaxCents: tc.regularAndLtcgTaxCents, selfEmploymentTaxCents: inc.seResult.totalSeTaxCents,
    niitCents: tc.niitCents, additionalMedicareTaxCents: tc.additionalMedicareTaxCents,
    schedule2OtherTaxesCents: tc.schedule2OtherTaxesCents, totalTaxBeforeCreditsCents: tc.totalTaxBeforeCreditsCents,
    childTaxCreditNonrefundableCents: tc.ctc.nonrefundableCents, saversCreditCents: tc.saversCreditCents,
    foreignTaxCreditCents: tc.foreignTaxCreditCents,
    schedule3NonrefundableCreditsCents, totalTaxCents, federalWithholdingCents,
    estimatedPaymentsCents, additionalChildTaxCreditCents: tc.ctc.refundableActcCents, eitcCents: tc.eitcCents,
    totalPaymentsCents, refundCents: clampMinZero(totalPaymentsCents - totalTaxCents),
    amountOwedCents: clampMinZero(totalTaxCents - totalPaymentsCents),
    form4562TotalDepreciationCents: inc.schedC.form4562DepreciationCents + inc.schedE.form4562DepreciationCents,
    salyCarryforwards: {
      shortTermCapitalLossCents: inc.schedD.shortTermCarryforwardCents,
      longTermCapitalLossCents: inc.schedD.longTermCarryforwardCents,
      qbiLossCents: tc.qbi.lossCarryforwardCents, iraBasisCents: inc.f8606.remainingBasisCarryforwardCents,
    },
  };
}

/** Compute a complete Federal Form 1040 return with schedules, IRS trace, and diagnostics. */
export function computeForm1040(input: Form1040Input): Form1040Result {
  assertForm1040Input(input);
  const pack = getFederalTaxPack(input.taxYear);
  const inc = computeIncomeStage(input, pack);
  const tc = computeTaxAndCreditsStage(input, pack, inc);
  const base = assembleResult(input, pack, inc, tc);
  return { ...base, trace: buildTrace(base), diagnostics: collectDiagnostics(input, pack.meta.status) };
}
