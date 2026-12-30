/**
 * Master Federal Form 1040 Engine orchestrating Schedules 1, 2, 3, A, B, C, D, E, SE,
 * Form 8949, Form 8995 (QBI), Form 8606, and Form 4562 (bolted from sovereign-fixed-assets).
 */
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { getFederalTaxPack, type FederalTaxPack } from '../tax-packs/registry.ts';
import {
  computeCtcAndActc,
  computeDeduction,
  computeEitc,
  computeSaversCredit,
  computeSeniorDeduction,
  computeSeniorDeductionMagiCents,
  form1040QbiDeductionLine,
  form1040SeniorDeductionLine,
} from './schedules-credits.ts';
import {
  computeForm8606,
  computeScheduleB,
  computeScheduleC,
  computeScheduleD,
  computeScheduleE,
  computeScheduleF,
} from './schedules-income.ts';
import {
  activeBusinessCorrection, investmentTaxLines,
  computeForm8959,
  computeForeignTaxCredit,
  computeQbiDeduction,
  computeRegularAndLtcgTax,
  computeScheduleSe,
  wageReview, withholdingReview,
} from './schedules-tax.ts';
import { computeForm8582, form8582AgiAdjustmentCents, form8582MagiCents } from './form-8582.ts';
import { computeForm1040AmtCents } from './form-6251.ts';
import { collectForm1040Diagnostics, pendingDependentCredits } from './form1040-diagnostics.ts';
import { assertForm1040Input, type Form1040ValidationOptions } from './input-validation.ts';
import type { CalculationTraceEntry, Form1040Input, Form1040Result } from './types.ts';

function sumField<T>(items: readonly T[] | undefined, getter: (item: T) => Cents | undefined): Cents {
  if (!items) return 0;
  return sumCents(items.map((x) => getter(x) ?? 0));
}

function sumWithholding(input: Form1040Input, reportedBox2Cents: Cents): Cents {
  return (
    reportedBox2Cents +
    sumField(input.forms1099Int, (i) => i.federalWithheldCents) +
    sumField(input.forms1099Div, (d) => d.federalWithheldCents) +
    sumField(input.forms1099Nec, (n) => n.federalWithheldCents) +
    sumField(input.forms1099R, (r) => r.federalWithheldCents)
  );
}

function traceLine(line: string, label: string, amountCents: Cents, irsCitation: string): CalculationTraceEntry {
  return { form: '1040', line, label, amountCents, irsCitation };
}

function deductionTraceLines(r: Omit<Form1040Result, 'trace' | 'diagnostics'>): CalculationTraceEntry[] {
  const qbiLine = form1040QbiDeductionLine(r.taxYear);
  const seniorLine = form1040SeniorDeductionLine(r.taxYear);
  const qbi = traceLine(qbiLine, 'Qualified Business Income deduction', r.qbiDeductionCents, `Form 8995 / IRC § 199A / Form 1040 Line ${qbiLine}`);
  const senior = traceLine(
    seniorLine,
    'Enhanced deduction for seniors (Schedule 1-A)',
    r.seniorDeductionCents,
    `IRC §151(d)(5)(C) / Schedule 1-A Part V / Form 1040 Line ${seniorLine}`,
  );
  return seniorLine === '13a' ? [senior, qbi] : [qbi, senior];
}

function buildTrace(r: Omit<Form1040Result, 'trace' | 'diagnostics'>): CalculationTraceEntry[] {
  return [
    traceLine('1a', 'Total W-2 wages', r.wagesCents, 'Form 1040 Instructions, Line 1a'),
    traceLine('2b', 'Taxable interest', r.taxableInterestCents, 'Form 1040 Line 2b / Schedule B'),
    traceLine('3b', 'Ordinary dividends', r.ordinaryDividendsCents, 'Form 1040 Line 3b / Schedule B'),
    traceLine('7', 'Capital gain or (loss)', r.capitalGainOrLossCents, 'Schedule D / Form 8949'),
    traceLine('8', 'Additional income from Schedule 1', r.schedule1AdditionalIncomeCents, 'Schedule 1 Part I (Schedules C & E)'),
    traceLine('9', 'Total income', r.totalIncomeCents, 'Form 1040 Line 9'),
    traceLine('11', 'Adjusted Gross Income (AGI)', r.agiCents, 'Form 1040 Line 11'),
    traceLine('12', 'Standard or itemized deduction', r.deductionAmountCents, 'Form 1040 Line 12 / Schedule A'),
    ...deductionTraceLines(r),
    traceLine('15', 'Taxable income', r.taxableIncomeCents, 'Form 1040 Line 15'),
    traceLine('16', 'Tax (Ordinary + LTCG/QDIV Worksheet)', r.regularAndLtcgTaxCents, 'Form 1040 Line 16'),
    traceLine('17', 'Tax from Schedule 2, Part I', r.amtCents, 'Schedule 2 Line 3'),
    traceLine('20', 'Schedule 3 nonrefundable credits', r.schedule3NonrefundableCreditsCents, 'Schedule 3 Part I (FTC / Savers Credit)'),
    traceLine('23', 'Other taxes from Schedule 2', r.schedule2OtherTaxesCents, 'Schedule 2 (SE, NIIT, Addl Medicare)'),
    traceLine('24', 'Total tax', r.totalTaxCents, 'Form 1040 Line 24'),
    traceLine('33', 'Total payments & refundable credits', r.totalPaymentsCents, 'Form 1040 Line 33'),
    traceLine('34', 'Overpaid / Refund', r.refundCents, 'Form 1040 Line 34'),
    traceLine('37', 'Amount you owe', r.amountOwedCents, 'Form 1040 Line 37'),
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
  const reviewed = wageReview(w2s, pack.socialSecurityWageBaseCents, input.filingStatus);
  const schedBBase = computeScheduleB(input);
  const schedC = computeScheduleC(input);
  const schedD = computeScheduleD(input, pack, schedBBase.capitalGainDistributionsCents);
  const schedB = {
    ...schedBBase,
    taxableInterestCents: schedBBase.taxableInterestCents + schedD.marketDiscountInterestCents,
  };
  const schedERaw = computeScheduleE(input);
  const schedF = computeScheduleF(input.scheduleF);
  const f8606 = computeForm8606(input.form8606);
  const non8606Ira = sumCents((input.forms1099R ?? []).map((r) => r.taxableAmountCents));
  const iraDistributionsTaxableCents = input.form8606 ? f8606.taxableDistributionCents : non8606Ira;
  const schedule1Raw =
    schedC.netProfitCents + schedERaw.totalScheduleECents + schedF.netFarmProfitCents +
    (input.form4797OrdinaryGainLossCents ?? 0) + (input.otherIncomeCents ?? 0);
  const totalIncomeRaw =
    wagesCents + schedB.taxableInterestCents + schedB.ordinaryDividendsCents +
    iraDistributionsTaxableCents + schedD.deductibleOn1040Cents + schedule1Raw;
  const seResult = computeScheduleSe(sumCents([schedC.netProfitCents, schedERaw.k1SeEarningsCents, schedF.netFarmProfitCents]), reviewed.wagesAndTipsCents, pack);
  const adj = schedule1Adjustments(input, seResult.deductibleHalfCents);
  const agiRaw = totalIncomeRaw - adj.schedule1AdjustmentsCents;
  const magiCents = form8582MagiCents(input, agiRaw, seResult.deductibleHalfCents);
  const form8582 = computeForm8582(input, magiCents);
  const palAgiAdj = form8582AgiAdjustmentCents(form8582);
  const rentalAdjustment = form8582 ? form8582.rentalAdjustmentCents + form8582.k1RentalAdjustmentCents : 0;
  const schedE = { ...schedERaw, rentalNetCents: schedERaw.rentalNetCents + rentalAdjustment, totalScheduleECents: schedERaw.totalScheduleECents + palAgiAdj };
  const schedule1AdditionalIncomeCents = schedule1Raw + palAgiAdj;
  const totalIncomeCents = totalIncomeRaw + palAgiAdj;
  const agiCents = agiRaw + palAgiAdj;
  return {
    wagesCents, reviewed, schedB, schedC, schedD, schedE, schedF, f8606, form8582,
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
  const beforeLimit = computeDeduction(input, inc.agiCents, pack, null);
  const seniorDeductionCents = computeSeniorDeduction(input, computeSeniorDeductionMagiCents(input, inc.agiCents), pack);
  const taxableBeforeQbi = clampMinZero(inc.agiCents - beforeLimit.deductionAmountCents - seniorDeductionCents);
  const netCapGain = Math.max(0, Math.min(inc.schedD.netLongTermCents, inc.schedD.combinedGainOrLossCents));
  const useIrsTaxTable = input.useIrsTaxTable ?? true;
  const qbiReductionCents = inc.seResult.deductibleHalfCents + inc.seHealthCents + inc.seRetirementCents;
  const rawBusinessQbi = inc.schedC.qbiEligibleCents + inc.schedE.k1QbiEligibleCents;
  const currentYearQbiCents = rawBusinessQbi > 0 ? clampMinZero(rawBusinessQbi - qbiReductionCents) : rawBusinessQbi;
  const qbi = computeQbiDeduction({
    currentYearQbiCents,
    section199ADividendsCents: inc.schedB.section199ADividendsCents,
    priorYearQbiLossCents: input.priorYearSaly?.qbiLossCarryforwardCents ?? 0,
    taxableBeforeQbiCents: taxableBeforeQbi,
    netCapitalGainCents: netCapGain + inc.schedB.qualifiedDividendsCents,
    filingStatus: input.filingStatus,
    pack,
    roundToWholeDollars: useIrsTaxTable,
  });
  // The 2026 Schedule A line 18 limit is applied after computing QBI.
  const line13 = sumCents([seniorDeductionCents, qbi.deductionCents]);
  const ded = beforeLimit.itemizedDetails ? computeDeduction(input, inc.agiCents, pack, line13) : beforeLimit;
  const taxableIncomeCents = clampMinZero(inc.agiCents - ded.deductionAmountCents - line13);
  const regularAndLtcgTaxCents = computeRegularAndLtcgTax({
    taxableIncomeCents,
    qualifiedDividendsCents: inc.schedB.qualifiedDividendsCents,
    netLongTermGainCents: netCapGain,
    filingStatus: input.filingStatus,
    pack,
    useIrsTaxTable,
  });
  const niitCents = investmentTaxLines({
    interest: inc.schedB.taxableInterestCents, dividends: inc.schedB.ordinaryDividendsCents,
    scheduleC: inc.schedC.netProfitCents, scheduleE: inc.schedE.totalScheduleECents,
    scheduleF: inc.schedF.netFarmProfitCents, activeCorrection: activeBusinessCorrection(input),
    capital: inc.schedD.deductibleOn1040Cents, ordinarySales: input.form4797OrdinaryGainLossCents ?? 0,
    agi: inc.agiCents, status: input.filingStatus, adjustments: input.investmentAdjustments,
  }, pack)['17'];
  const form8959 = computeForm8959(input.w2s ?? [], inc.seResult.netSeEarningsCents, input.filingStatus, pack);
  const additionalMedicareTaxCents = form8959.total;
  const amtCents = computeForm1040AmtCents(input, taxableIncomeCents, regularAndLtcgTaxCents, ded);
  // Part I enters line 18 before nonrefundable credits. Part II enters at line 23 after credits.
  const line18Cents = regularAndLtcgTaxCents + amtCents;
  const schedule2OtherTaxesCents = inc.seResult.totalSeTaxCents + niitCents + additionalMedicareTaxCents;
  const totalTaxBeforeCreditsCents = line18Cents + schedule2OtherTaxesCents;
  const credits = computeCreditsStage({ input, pack, inc, line18Cents });
  return {
    ded, seniorDeductionCents, qbi, taxableIncomeCents, regularAndLtcgTaxCents, niitCents, additionalMedicareTaxCents, form8959,
    amtCents, schedule2OtherTaxesCents, totalTaxBeforeCreditsCents, ...credits,
  };
}

function computeCreditsStage(p: {
  readonly input: Form1040Input;
  readonly pack: FederalTaxPack;
  readonly inc: ReturnType<typeof computeIncomeStage>;
  readonly line18Cents: Cents;
}) {
  const { input, pack, inc, line18Cents } = p;
  const earnedIncome = inc.wagesCents + clampMinZero(inc.schedC.netProfitCents + inc.schedE.k1SeEarningsCents + inc.schedF.netFarmProfitCents - inc.seResult.deductibleHalfCents);
  const dependents = input.dependents ?? [];
  const ctc = computeCtcAndActc({
    dependents, agiCents: inc.agiCents, earnedIncomeCents: earnedIncome,
    taxBeforeCreditsCents: line18Cents, filingStatus: input.filingStatus, pack,
  });
  const taxAfterCtc = clampMinZero(line18Cents - ctc.nonrefundableCents);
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
  const eitcCents = pendingDependentCredits(input) ? 0 : computeEitc({
    dependents, earnedIncomeCents: earnedIncome, agiCents: inc.agiCents,
    // The EIC investment-income worksheet separately floors losses.
    investmentIncomeCents: sumCents([inc.schedB.taxableInterestCents, inc.schedB.ordinaryDividendsCents,
      inc.schedB.taxExemptInterestCents, clampMinZero(inc.schedD.deductibleOn1040Cents), clampMinZero(inc.schedE.rentalNetCents)]),
    filingStatus: input.filingStatus, pack,
  });
  return { ctc, foreignTaxCreditCents, saversCreditCents, eitcCents };
}

function capitalAndPassiveResultFields(inc: ReturnType<typeof computeIncomeStage>): Pick<
  Form1040Result,
  | 'form8582DisallowedLossCents'
  | 'form8582'
  | 'form6781ShortTermCents'
  | 'form6781LongTermCents'
  | 'washSaleDisallowedCents'
  | 'brokerWashSaleDisallowedCents'
  | 'inferredWashSaleDisallowedCents'
  | 'marketDiscountInterestCents'
> {
  return {
    form8582: inc.form8582,
    form8582DisallowedLossCents: inc.form8582?.disallowedPassiveLossCents ?? 0,
    form6781ShortTermCents: inc.schedD.form6781 === null ? 0 : inc.schedD.form6781.shortTermCents,
    form6781LongTermCents: inc.schedD.form6781 === null ? 0 : inc.schedD.form6781.longTermCents,
    washSaleDisallowedCents: inc.schedD.washSaleDisallowedCents,
    brokerWashSaleDisallowedCents: inc.schedD.brokerWashSaleDisallowedCents,
    inferredWashSaleDisallowedCents: inc.schedD.inferredWashSaleDisallowedCents,
    marketDiscountInterestCents: inc.schedD.marketDiscountInterestCents,
  };
}

function assembleResult(
  input: Form1040Input,
  pack: FederalTaxPack,
  inc: ReturnType<typeof computeIncomeStage>,
  tc: ReturnType<typeof computeTaxAndCreditsStage>,
): Omit<Form1040Result, 'trace' | 'diagnostics'> {
  const schedule3NonrefundableCreditsCents = tc.foreignTaxCreditCents + tc.saversCreditCents;
  const line22 = clampMinZero(tc.regularAndLtcgTaxCents + tc.amtCents - tc.ctc.nonrefundableCents - schedule3NonrefundableCreditsCents);
  const totalTaxCents = line22 + tc.schedule2OtherTaxesCents;
  const federalWithholdingCents = sumCents([sumWithholding(input, inc.reviewed.reportedBox2Cents), tc.form8959.credit ?? 0]);
  const estimatedPaymentsCents = clampMinZero(input.estimatedTaxPaymentsCents ?? 0);
  const totalPaymentsCents = federalWithholdingCents + estimatedPaymentsCents + tc.ctc.refundableActcCents + tc.eitcCents;
  return {
    taxYear: input.taxYear, packMeta: pack.meta, filingStatus: input.filingStatus, filingMode: input.filingMode,
    wagesCents: inc.wagesCents, taxableInterestCents: inc.schedB.taxableInterestCents,
    taxExemptInterestCents: inc.schedB.taxExemptInterestCents, ordinaryDividendsCents: inc.schedB.ordinaryDividendsCents,
    qualifiedDividendsCents: inc.schedB.qualifiedDividendsCents, iraDistributionsTaxableCents: inc.iraDistributionsTaxableCents,
    capitalGainOrLossCents: inc.schedD.deductibleOn1040Cents, scheduleCNetProfitCents: inc.schedC.netProfitCents,
    scheduleENetIncomeCents: inc.schedE.totalScheduleECents, scheduleFNetProfitCents: inc.schedF.netFarmProfitCents,
    schedule1AdditionalIncomeCents: inc.schedule1AdditionalIncomeCents,
    totalIncomeCents: inc.totalIncomeCents, deductibleHalfSeTaxCents: inc.seResult.deductibleHalfCents,
    schedule1AdjustmentsCents: inc.schedule1AdjustmentsCents, agiCents: inc.agiCents,
    standardDeductionCents: tc.ded.standardDeductionCents, itemizedDeductionCents: tc.ded.itemizedDeductionCents,
    ...(tc.ded.itemizedDetails ? { itemizedDetails: tc.ded.itemizedDetails } : {}),
    deductionUsed: tc.ded.deductionUsed, deductionAmountCents: tc.ded.deductionAmountCents,
    seniorDeductionCents: tc.seniorDeductionCents,
    qbiDeductionCents: tc.qbi.deductionCents, taxableIncomeCents: tc.taxableIncomeCents,
    regularAndLtcgTaxCents: tc.regularAndLtcgTaxCents, selfEmploymentTaxCents: inc.seResult.totalSeTaxCents,
    wageReview: { ...inc.seResult, ...withholdingReview(inc.reviewed, federalWithholdingCents, tc.form8959.credit === undefined) },
    niitCents: tc.niitCents, additionalMedicareTaxCents: tc.additionalMedicareTaxCents, amtCents: tc.amtCents, form8959: tc.form8959,
    schedule2OtherTaxesCents: tc.schedule2OtherTaxesCents, totalTaxBeforeCreditsCents: tc.totalTaxBeforeCreditsCents,
    childTaxCreditNonrefundableCents: tc.ctc.nonrefundableCents, saversCreditCents: tc.saversCreditCents,
    foreignTaxCreditCents: tc.foreignTaxCreditCents,
    schedule3NonrefundableCreditsCents, totalTaxCents, federalWithholdingCents,
    estimatedPaymentsCents, additionalChildTaxCreditCents: tc.ctc.refundableActcCents, eitcCents: tc.eitcCents,
    totalPaymentsCents, refundCents: clampMinZero(totalPaymentsCents - totalTaxCents),
    amountOwedCents: clampMinZero(totalTaxCents - totalPaymentsCents),
    form4562TotalDepreciationCents: inc.schedC.form4562DepreciationCents + inc.schedE.form4562DepreciationCents,
    ...capitalAndPassiveResultFields(inc),
    salyCarryforwards: {
      shortTermCapitalLossCents: inc.schedD.shortTermCarryforwardCents,
      longTermCapitalLossCents: inc.schedD.longTermCarryforwardCents,
      qbiLossCents: tc.qbi.lossCarryforwardCents, iraBasisCents: inc.f8606.remainingBasisCarryforwardCents,
      passiveActivityLossCents: inc.form8582?.suspendedPassiveLossCarryforwardCents ?? 0,
    },
  };
}

/** Compute a complete Federal Form 1040 return with schedules, IRS trace, and diagnostics. */
export function computeForm1040(input: Form1040Input, options: Form1040ValidationOptions = {}): Form1040Result {
  assertForm1040Input(input, options);
  const pack = getFederalTaxPack(input.taxYear);
  const inc = computeIncomeStage(input, pack);
  const tc = computeTaxAndCreditsStage(input, pack, inc);
  const base = assembleResult(input, pack, inc, tc);
  return { ...base, trace: buildTrace(base), diagnostics: collectForm1040Diagnostics(input, pack.meta.status) };
}
