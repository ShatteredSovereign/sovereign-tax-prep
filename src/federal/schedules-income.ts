/**
 * Federal Income Schedules: Schedule B, Schedule C (+ Form 4562), Schedule D / Form 8949,
 * Schedule E (Rentals & K-1s), and Form 8606 (Nondeductible IRA Basis).
 */
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import type { FederalTaxPack } from '../tax-packs/types.ts';
import type {
  FixedAssetDepreciationInput,
  Form1040Input,
  Form1099B,
  Form8606Input,
} from './types.ts';

/** Type `ScheduleBResult`. */
export interface ScheduleBResult {
  readonly taxableInterestCents: Cents;
  readonly taxExemptInterestCents: Cents;
  readonly ordinaryDividendsCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly capitalGainDistributionsCents: Cents;
  readonly foreignTaxPaidCents: Cents;
}

/** Type `ScheduleCResult`. */
export interface ScheduleCResult {
  readonly grossReceiptsCents: Cents;
  readonly totalExpensesCents: Cents;
  readonly form4562DepreciationCents: Cents;
  readonly netProfitCents: Cents;
  readonly qbiEligibleCents: Cents;
}

/** Type `ScheduleDResult`. */
export interface ScheduleDResult {
  readonly form8949Rows: number;
  readonly netShortTermCents: Cents;
  readonly netLongTermCents: Cents;
  readonly combinedGainOrLossCents: Cents;
  readonly deductibleOn1040Cents: Cents;
  readonly shortTermCarryforwardCents: Cents;
  readonly longTermCarryforwardCents: Cents;
}

/** Type `ScheduleEResult`. */
export interface ScheduleEResult {
  readonly rentalNetCents: Cents;
  readonly k1OrdinaryNetCents: Cents;
  readonly totalScheduleECents: Cents;
  readonly k1QbiEligibleCents: Cents;
  readonly k1SeEarningsCents: Cents;
  readonly form4562DepreciationCents: Cents;
}

/** Type `Form8606Result`. */
export interface Form8606Result {
  readonly totalBasisCents: Cents;
  readonly nontaxableDistributionCents: Cents;
  readonly taxableDistributionCents: Cents;
  readonly remainingBasisCarryforwardCents: Cents;
}

/** Operation `sumDepreciation`. */
export function sumDepreciation(assets: readonly FixedAssetDepreciationInput[] | undefined, activity: 'schedule-c' | 'schedule-e'): Cents {
  if (!assets || assets.length === 0) return 0;
  return sumCents(
    assets
      .filter((a) => a.activity === activity)
      .map((a) => a.section179Cents + a.bonusDepreciationCents + a.macrsDepreciationCents),
  );
}

/** Operation `computeScheduleB`. */
export function computeScheduleB(input: Form1040Input): ScheduleBResult {
  const ints = input.forms1099Int ?? [];
  const divs = input.forms1099Div ?? [];
  const k1s = input.scheduleK1s ?? [];
  const taxableInterestCents =
    sumCents(ints.map((i) => i.taxableInterestCents)) +
    sumCents(k1s.map((k) => k.interestIncomeCents ?? 0));
  const taxExemptInterestCents = sumCents(ints.map((i) => i.taxExemptInterestCents ?? 0));
  const ordinaryDividendsCents = sumCents(divs.map((d) => d.ordinaryDividendsCents));
  const qualifiedDividendsCents =
    sumCents(divs.map((d) => d.qualifiedDividendsCents)) +
    sumCents(k1s.map((k) => k.qualifiedDividendsCents ?? 0));
  const capitalGainDistributionsCents = sumCents(divs.map((d) => d.capitalGainDistributionsCents ?? 0));
  const foreignTaxPaidCents = sumCents(divs.map((d) => d.foreignTaxPaidCents ?? 0));
  return {
    taxableInterestCents,
    taxExemptInterestCents,
    ordinaryDividendsCents,
    qualifiedDividendsCents,
    capitalGainDistributionsCents,
    foreignTaxPaidCents,
  };
}

/** Operation `computeScheduleC`. */
export function computeScheduleC(input: Form1040Input): ScheduleCResult {
  const businesses = input.scheduleC ?? [];
  const necTotal = sumCents((input.forms1099Nec ?? []).map((n) => n.nonemployeeCompensationCents));
  const form4562DepreciationCents = sumDepreciation(input.fixedAssets, 'schedule-c');
  const explicitReceipts = sumCents(
    businesses.map((b) => b.grossReceiptsCents - (b.returnsAndAllowancesCents ?? 0) - (b.costOfGoodsSoldCents ?? 0)),
  );
  const grossReceiptsCents = businesses.length > 0 ? explicitReceipts : necTotal;
  const operating = sumCents(businesses.map((b) => b.operatingExpensesCents));
  const totalExpensesCents = operating + form4562DepreciationCents;
  const netProfitCents = grossReceiptsCents - totalExpensesCents;
  return {
    grossReceiptsCents,
    totalExpensesCents,
    form4562DepreciationCents,
    netProfitCents,
    qbiEligibleCents: netProfitCents,
  };
}

function gainFor1099B(row: Form1099B): Cents {
  return row.proceedsCents - row.costBasisCents + (row.adjustmentCents ?? 0);
}

/** Operation `computeScheduleD`. */
export function computeScheduleD(input: Form1040Input, pack: FederalTaxPack, capGainDistCents: Cents): ScheduleDResult {
  const rows = input.forms1099B ?? [];
  const priorSt = input.priorYearSaly?.shortTermCapitalLossCarryforwardCents ?? 0;
  const priorLt = input.priorYearSaly?.longTermCapitalLossCarryforwardCents ?? 0;
  const stCurrent = sumCents(rows.filter((r) => r.term === 'short').map(gainFor1099B));
  const ltCurrent = sumCents(rows.filter((r) => r.term === 'long').map(gainFor1099B)) + capGainDistCents;
  const netShortTermCents = stCurrent - priorSt;
  const netLongTermCents = ltCurrent - priorLt;
  const combinedGainOrLossCents = netShortTermCents + netLongTermCents;
  const lossLimit = input.filingStatus === 'mfs' ? pack.capitalLossLimitMfsCents : pack.capitalLossLimitDefaultCents;

  if (combinedGainOrLossCents >= 0) {
    return {
      form8949Rows: rows.length,
      netShortTermCents,
      netLongTermCents,
      combinedGainOrLossCents,
      deductibleOn1040Cents: combinedGainOrLossCents,
      shortTermCarryforwardCents: 0,
      longTermCarryforwardCents: 0,
    };
  }
  return buildCapitalLossResult({ form8949Rows: rows.length, netShortTermCents, netLongTermCents, combinedGainOrLossCents, lossLimit });
}

function buildCapitalLossResult(p: {
  readonly form8949Rows: number;
  readonly netShortTermCents: Cents;
  readonly netLongTermCents: Cents;
  readonly combinedGainOrLossCents: Cents;
  readonly lossLimit: Cents;
}): ScheduleDResult {
  const deductibleLoss = Math.min(Math.abs(p.combinedGainOrLossCents), p.lossLimit);
  const excessLoss = Math.abs(p.combinedGainOrLossCents) - deductibleLoss;
  const stLossPart = p.netShortTermCents < 0 ? Math.abs(p.netShortTermCents) : 0;
  const shortTermCarryforwardCents = clampMinZero(stLossPart - Math.min(stLossPart, deductibleLoss));
  const longTermCarryforwardCents = clampMinZero(excessLoss - shortTermCarryforwardCents);
  return {
    form8949Rows: p.form8949Rows,
    netShortTermCents: p.netShortTermCents,
    netLongTermCents: p.netLongTermCents,
    combinedGainOrLossCents: p.combinedGainOrLossCents,
    deductibleOn1040Cents: -deductibleLoss,
    shortTermCarryforwardCents,
    longTermCarryforwardCents,
  };
}

/** Operation `computeScheduleE`. */
export function computeScheduleE(input: Form1040Input): ScheduleEResult {
  const props = input.scheduleEProperties ?? [];
  const k1s = input.scheduleK1s ?? [];
  const form4562DepreciationCents = sumDepreciation(input.fixedAssets, 'schedule-e');
  const rentalNetCents =
    sumCents(props.map((p) => p.rentsReceivedCents - p.expensesCents)) +
    sumCents(k1s.map((k) => k.netRentalIncomeCents ?? 0)) -
    form4562DepreciationCents;
  const k1OrdinaryNetCents = sumCents(k1s.map((k) => k.ordinaryBusinessIncomeCents));
  const k1QbiEligibleCents = sumCents(k1s.map((k) => k.qbiEligibleCents ?? k.ordinaryBusinessIncomeCents));
  const k1SeEarningsCents = sumCents(k1s.map((k) => k.selfEmploymentEarningsCents ?? 0));
  return {
    rentalNetCents,
    k1OrdinaryNetCents,
    totalScheduleECents: rentalNetCents + k1OrdinaryNetCents,
    k1QbiEligibleCents,
    k1SeEarningsCents,
    form4562DepreciationCents,
  };
}

/** Operation `computeForm8606`. */
export function computeForm8606(form8606: Form8606Input | undefined): Form8606Result {
  if (!form8606) {
    return { totalBasisCents: 0, nontaxableDistributionCents: 0, taxableDistributionCents: 0, remainingBasisCarryforwardCents: 0 };
  }
  const totalBasisCents = form8606.priorYearBasisCents + form8606.currentYearNondeductibleContributionCents;
  const dist = form8606.totalTraditionalIraDistributionsCents;
  if (dist <= 0) {
    return { totalBasisCents, nontaxableDistributionCents: 0, taxableDistributionCents: 0, remainingBasisCarryforwardCents: totalBasisCents };
  }
  const denom = form8606.yearEndTraditionalIraValueCents + dist;
  const ratio = denom > 0 ? Math.min(1, totalBasisCents / denom) : 0;
  const nontaxableDistributionCents = Math.min(totalBasisCents, Math.round(dist * ratio));
  return {
    totalBasisCents,
    nontaxableDistributionCents,
    taxableDistributionCents: clampMinZero(dist - nontaxableDistributionCents),
    remainingBasisCarryforwardCents: clampMinZero(totalBasisCents - nontaxableDistributionCents),
  };
}
