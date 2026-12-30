/**
 * Zero-cent mathematical tie-outs from source documents through Form 1040.
 */
import { computeScheduleB, computeScheduleC, computeScheduleD, computeScheduleE } from '../federal/schedules-income.ts';
import { computeScheduleF } from '../federal/schedule-f.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type { Phase4TieOut } from './phase4-types.ts';

function tie(name: string, leftCents: number, rightCents: number): Phase4TieOut {
  const deltaCents = leftCents - rightCents;
  return { name, leftCents, rightCents, deltaCents, ok: deltaCents === 0 };
}

function sumW2(input: Form1040Input): number {
  return (input.w2s ?? []).reduce((acc, w2) => acc + w2.wagesCents, 0);
}

function scheduleETies(input: Form1040Input, result: Form1040Result, beforeLimits: number) {
  const prior = input.priorYearSaly?.passiveActivityLossCarryforwardCents ?? input.form8582?.priorYearSuspendedLossCents ?? 0;
  const schedule1Residual = result.schedule1AdditionalIncomeCents - result.scheduleCNetProfitCents
    - result.scheduleFNetProfitCents - (input.form4797OrdinaryGainLossCents ?? 0) - (input.otherIncomeCents ?? 0);
  return [
    tie('schedule-e-net', schedule1Residual, result.scheduleENetIncomeCents),
    tie('schedule-e-raw-plus-pal', beforeLimits + result.form8582DisallowedLossCents - prior, result.scheduleENetIncomeCents),
  ];
}

/** Build the Form 1040 identity and balance-due tie-out set. */
export function buildPhase4TieOuts(input: Form1040Input, result: Form1040Result): readonly Phase4TieOut[] {
  const pack = getFederalTaxPack(input.taxYear);
  const schedB = computeScheduleB(input);
  const schedC = computeScheduleC(input);
  const schedD = computeScheduleD(input, pack, schedB.capitalGainDistributionsCents);
  const schedE = computeScheduleE(input);
  const schedF = computeScheduleF(input.scheduleF);
  const interest = schedB.taxableInterestCents + schedD.marketDiscountInterestCents;
  const schedule1 = result.schedule1AdditionalIncomeCents;
  const totalIncome = result.wagesCents + result.taxableInterestCents + result.ordinaryDividendsCents
    + result.iraDistributionsTaxableCents + result.capitalGainOrLossCents + schedule1;
  const agi = result.totalIncomeCents - result.schedule1AdjustmentsCents;
  const taxable = Math.max(0, result.agiCents - result.deductionAmountCents - result.seniorDeductionCents - result.qbiDeductionCents);
  const line18 = result.regularAndLtcgTaxCents + result.amtCents;
  const taxBeforeCredits = line18 + result.schedule2OtherTaxesCents;
  const totalTax = Math.max(0, line18 - result.childTaxCreditNonrefundableCents - result.schedule3NonrefundableCreditsCents) + result.schedule2OtherTaxesCents;
  const payments = result.federalWithholdingCents + result.estimatedPaymentsCents
    + result.additionalChildTaxCreditCents + result.eitcCents;
  return [
    tie('w2-wages', sumW2(input), result.wagesCents),
    tie('schedule-b-interest', interest, result.taxableInterestCents),
    tie('schedule-b-dividends', schedB.ordinaryDividendsCents, result.ordinaryDividendsCents),
    tie('schedule-c-net', schedC.netProfitCents, result.scheduleCNetProfitCents),
    ...scheduleETies(input, result, schedE.totalScheduleECents),
    tie('schedule-f-net', schedF.netFarmProfitCents, result.scheduleFNetProfitCents),
    tie('schedule-d-1040', schedD.deductibleOn1040Cents, result.capitalGainOrLossCents),
    tie('total-income', totalIncome, result.totalIncomeCents),
    tie('agi', agi, result.agiCents),
    tie('taxable-income', taxable, result.taxableIncomeCents),
    tie('tax-before-credits', taxBeforeCredits, result.totalTaxBeforeCreditsCents),
    tie('total-tax', totalTax, result.totalTaxCents),
    tie('payments', payments, result.totalPaymentsCents),
    tie('refund-owed-balance', result.refundCents - result.amountOwedCents, result.totalPaymentsCents - result.totalTaxCents),
    tie('schedule-2-components', result.selfEmploymentTaxCents + result.niitCents + result.additionalMedicareTaxCents, result.schedule2OtherTaxesCents),
  ];
}

/** True when every tie-out delta is exactly zero cents. */
export function phase4TieOutsPass(tieOuts: readonly Phase4TieOut[]): boolean {
  return tieOuts.every((row) => row.ok && row.deltaCents === 0);
}
