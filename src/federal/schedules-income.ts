/**
 * Federal Income Schedules: Schedule B, Schedule C (+ Form 4562), Schedule D / Form 8949,
 * Schedule E (Rentals & K-1s), and Form 8606 (Nondeductible IRA Basis).
 */
import { fail } from '../core/errors.ts';
import { assertCents, clampMinZero, sumCents, type Cents } from '../core/money.ts';
import type { FederalTaxPack } from '../tax-packs/types.ts';
import { computeForm6781, type Form6781Result } from './form-6781.ts';
import type {
  FixedAssetDepreciationInput,
  Form1040Input,
  Form8606Input,
  ScheduleK1Input,
} from './types.ts';
import { detectWashSales, type Form8949AdjustedRow } from './wash-sales.ts';
import { shareholderReviews, type ShareholderRow } from './shareholder-distributions.ts';
import { computeScheduleF } from './schedule-f.ts';

export { computeScheduleF };

/** Type `ScheduleBResult`. */
export interface ScheduleBResult {
  readonly taxableInterestCents: Cents;
  readonly taxExemptInterestCents: Cents;
  readonly ordinaryDividendsCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly capitalGainDistributionsCents: Cents;
  readonly section199ADividendsCents: Cents;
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
  readonly form8949: readonly (Form8949AdjustedRow | ShareholderRow)[];
  readonly netShortTermCents: Cents;
  readonly netLongTermCents: Cents;
  readonly combinedGainOrLossCents: Cents;
  readonly deductibleOn1040Cents: Cents;
  readonly shortTermCarryforwardCents: Cents;
  readonly longTermCarryforwardCents: Cents;
  readonly form6781: Form6781Result | null;
  readonly washSaleDisallowedCents: Cents;
  readonly brokerWashSaleDisallowedCents: Cents;
  readonly inferredWashSaleDisallowedCents: Cents;
  readonly marketDiscountInterestCents: Cents;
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

function sumOptional<T>(items: readonly T[] | undefined, getter: (item: T) => Cents | undefined): Cents {
  if (!items || items.length === 0) return 0;
  return sumCents(items.map((x) => getter(x) ?? 0));
}

/** Older K-1 records only stored the qualified portion, which must also reach line 3b. */
function k1OrdinaryDividends(k1: ScheduleK1Input): Cents {
  const qualified = assertCents(k1.qualifiedDividendsCents ?? 0, 'Qualified K-1 dividends');
  const total = assertCents(k1.ordinaryDividendsCents ?? qualified, 'Ordinary K-1 dividends');
  if (qualified < 0 || total < qualified) {
    fail('INVALID_INPUT', 'Enter nonnegative K-1 dividends. Include qualified dividends in the ordinary total.');
  }
  return total;
}

/** Operation `computeScheduleB`. */
export function computeScheduleB(input: Form1040Input): ScheduleBResult {
  return {
    taxableInterestCents:
      sumOptional(input.forms1099Int, (i) => i.taxableInterestCents) +
      sumOptional(input.scheduleK1s, (k) => k.interestIncomeCents),
    taxExemptInterestCents:
      sumOptional(input.forms1099Int, (i) => i.taxExemptInterestCents) +
      sumOptional(input.scheduleK1s, (k) => k.taxExemptInterestCents),
    ordinaryDividendsCents: sumCents([
      sumOptional(input.forms1099Div, (d) => d.ordinaryDividendsCents),
      sumOptional(input.scheduleK1s, k1OrdinaryDividends),
    ]),
    qualifiedDividendsCents:
      sumOptional(input.forms1099Div, (d) => d.qualifiedDividendsCents) +
      sumOptional(input.scheduleK1s, (k) => k.qualifiedDividendsCents),
    capitalGainDistributionsCents: sumOptional(input.forms1099Div, (d) => d.capitalGainDistributionsCents),
    section199ADividendsCents: sumOptional(input.forms1099Div, (d) => d.section199ADividendsCents),
    foreignTaxPaidCents: sumOptional(input.forms1099Div, (d) => d.foreignTaxPaidCents),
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

function section1256Short(form6781: Form6781Result | null): Cents {
  return form6781 === null ? 0 : form6781.shortTermCents;
}

function section1256Long(form6781: Form6781Result | null): Cents {
  return form6781 === null ? 0 : form6781.longTermCents;
}

/** K-1 net gains go directly to Schedule D lines 5 and 12 without creating sales on Form 8949. */
export function k1CapitalTotals(input: Form1040Input) {
  return {
    shortK1: sumOptional(input.scheduleK1s, k => k.shortTermGainCents),
    longK1: sumOptional(input.scheduleK1s, k => k.longTermGainCents),
  };
}

/** Operation `computeScheduleD`. */
export function computeScheduleD(input: Form1040Input, pack: FederalTaxPack, capGainDistCents: Cents): ScheduleDResult {
  const washed = detectWashSales(input.forms1099B, input.openSecurityLots, input.retirementSales);
  const rows = [...washed.rows, ...shareholderReviews(input.scheduleK1s).rows];
  const form6781 = computeForm6781(input.form6781);
  const priorSt = input.priorYearSaly?.shortTermCapitalLossCarryforwardCents ?? 0;
  const priorLt = input.priorYearSaly?.longTermCapitalLossCarryforwardCents ?? 0;
  const stCurrent = sumCents(rows.filter((r) => r.term === 'short').map((r) => r.gainOrLossCents)) + section1256Short(form6781);
  const ltCurrent = sumCents(rows.filter((r) => r.term === 'long').map((r) => r.gainOrLossCents)) + capGainDistCents + section1256Long(form6781);
  const { shortK1, longK1 } = k1CapitalTotals(input);
  const netShortTermCents = sumCents([stCurrent, shortK1, -priorSt]);
  const netLongTermCents = sumCents([ltCurrent, longK1, input.form4797LongTermGainCents ?? 0, -priorLt]);
  const combinedGainOrLossCents = netShortTermCents + netLongTermCents;
  const lossLimit = input.filingStatus === 'mfs' ? pack.capitalLossLimitMfsCents : pack.capitalLossLimitDefaultCents;
  const extras = {
    form8949: rows,
    form6781,
    washSaleDisallowedCents: washed.totalDisallowedCents,
    brokerWashSaleDisallowedCents: washed.brokerWashSaleDisallowedCents,
    inferredWashSaleDisallowedCents: washed.inferredWashSaleDisallowedCents,
    marketDiscountInterestCents: washed.marketDiscountInterestCents,
  };

  if (combinedGainOrLossCents >= 0) {
    return {
      form8949Rows: rows.length,
      ...extras,
      netShortTermCents,
      netLongTermCents,
      combinedGainOrLossCents,
      deductibleOn1040Cents: combinedGainOrLossCents,
      shortTermCarryforwardCents: 0,
      longTermCarryforwardCents: 0,
    };
  }
  return {
    ...buildCapitalLossResult({ form8949Rows: rows.length, netShortTermCents, netLongTermCents, combinedGainOrLossCents, lossLimit }),
    ...extras,
  };
}

function buildCapitalLossResult(p: {
  readonly form8949Rows: number;
  readonly netShortTermCents: Cents;
  readonly netLongTermCents: Cents;
  readonly combinedGainOrLossCents: Cents;
  readonly lossLimit: Cents;
}): Omit<
  ScheduleDResult,
  | 'form8949'
  | 'form6781'
  | 'washSaleDisallowedCents'
  | 'brokerWashSaleDisallowedCents'
  | 'inferredWashSaleDisallowedCents'
  | 'marketDiscountInterestCents'
> {
  const deductibleLoss = Math.min(Math.abs(p.combinedGainOrLossCents), p.lossLimit);
  const excessLoss = Math.abs(p.combinedGainOrLossCents) - deductibleLoss;
  const stLossPart = p.netShortTermCents < 0 ? Math.abs(p.netShortTermCents) : 0;
  // IRS Schedule D Capital Loss Carryover Worksheet: net LT gain offsets ST loss before carryover.
  const ltGainOffset = p.netLongTermCents > 0 ? p.netLongTermCents : 0;
  const stAfterLtOffset = clampMinZero(stLossPart - ltGainOffset);
  const shortTermCarryforwardCents = Math.min(excessLoss, clampMinZero(stAfterLtOffset - Math.min(stAfterLtOffset, deductibleLoss)));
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
