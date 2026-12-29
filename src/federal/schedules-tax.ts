/**
 * Federal Tax Computation Schedules:
 * - Schedule SE (Self-Employment Tax)
 * - Form 8995 (Qualified Business Income Deduction — IRC § 199A)
 * - IRS Tax Table (< $100,000) & Qualified Dividends and Capital Gain Tax Worksheet (0%/15%/20%)
 * - Schedule 3 Line 1 Foreign Tax Credit (IRC § 904(j) simplified election / Form 1116)
 * - Form 8960 (Net Investment Income Tax 3.8%) & Form 8959 (Additional Medicare 0.9%)
 */
import { applyRateBps, clampMinZero, computeBracketTax, dollars, roundToDollarCents, type Cents, type RateBracket } from '../core/money.ts';
import type { FederalTaxPack, FilingStatus } from '../tax-packs/types.ts';

const SE_FILING_THRESHOLD_CENTS = 40_000;
const SE_NET_EARNINGS_BPS = 9235;
const SE_SS_RATE_BPS = 1240;
const SE_MEDICARE_RATE_BPS = 290;
const QBI_DEDUCTION_RATE_BPS = 2000;
const NIIT_RATE_BPS = 380;
const ADDL_MEDICARE_RATE_BPS = 90;
const IRS_TAX_TABLE_MAX_CENTS = dollars(100_000);
const IRS_TAX_TABLE_50_MIN_CENTS = dollars(3_000);
const IRS_TAX_TABLE_25_MIN_CENTS = dollars(25);
const IRS_TAX_TABLE_5_MIN_CENTS = dollars(5);
const IRS_TAX_TABLE_STEP_50 = dollars(50);
const IRS_TAX_TABLE_HALF_50 = dollars(25);
const IRS_TAX_TABLE_STEP_25 = dollars(25);
const IRS_TAX_TABLE_HALF_25 = 1_250;
const IRS_TAX_TABLE_STEP_5 = dollars(5);
const IRS_TAX_TABLE_HALF_5 = 250;
const FTC_SIMPLIFIED_SINGLE_CENTS = dollars(300);
const FTC_SIMPLIFIED_JOINT_CENTS = dollars(600);

/** Type `ScheduleSeResult`. */
export interface ScheduleSeResult {
  readonly netSeEarningsCents: Cents;
  readonly socialSecurityTaxCents: Cents;
  readonly medicareTaxCents: Cents;
  readonly totalSeTaxCents: Cents;
  readonly deductibleHalfCents: Cents;
}

/** Type `QbiResult`. */
export interface QbiResult {
  readonly qualifiedBusinessIncomeCents: Cents;
  readonly deductionCents: Cents;
  readonly lossCarryforwardCents: Cents;
}

/** Schedule SE: 92.35% net earnings, 12.4% SS up to remaining wage base, 2.9% Medicare, 50% deduction. */
export function computeScheduleSe(
  seIncomeCents: Cents,
  w2SocialSecurityWagesCents: Cents,
  pack: FederalTaxPack,
): ScheduleSeResult {
  if (seIncomeCents < SE_FILING_THRESHOLD_CENTS) {
    return { netSeEarningsCents: 0, socialSecurityTaxCents: 0, medicareTaxCents: 0, totalSeTaxCents: 0, deductibleHalfCents: 0 };
  }
  const netSeEarningsCents = applyRateBps(seIncomeCents, SE_NET_EARNINGS_BPS);
  const remainingSsCap = clampMinZero(pack.socialSecurityWageBaseCents - w2SocialSecurityWagesCents);
  const ssTaxable = Math.min(netSeEarningsCents, remainingSsCap);
  const socialSecurityTaxCents = applyRateBps(ssTaxable, SE_SS_RATE_BPS);
  const medicareTaxCents = applyRateBps(netSeEarningsCents, SE_MEDICARE_RATE_BPS);
  const totalSeTaxCents = socialSecurityTaxCents + medicareTaxCents;
  return {
    netSeEarningsCents,
    socialSecurityTaxCents,
    medicareTaxCents,
    totalSeTaxCents,
    deductibleHalfCents: Math.round(totalSeTaxCents / 2),
  };
}

/**
 * Form 8995 QBI Deduction: lesser of 20% QBI or 20% of (taxable income before QBI minus net capital gain).
 * Callers must pass QBI already reduced by deductible half of SE tax, SE health insurance, and SE retirement (IRC §199A).
 */
export function computeQbiDeduction(params: {
  readonly currentYearQbiCents: Cents;
  readonly section199ADividendsCents?: Cents;
  readonly priorYearQbiLossCents: Cents;
  readonly taxableBeforeQbiCents: Cents;
  readonly netCapitalGainCents: Cents;
  readonly filingStatus: FilingStatus;
  readonly pack: FederalTaxPack;
  readonly roundToWholeDollars?: boolean;
}): QbiResult {
  const reitDivs = clampMinZero(params.section199ADividendsCents ?? 0);
  // IRC §199A(b)(1)(A)-(B): negative trade-or-business QBI carries forward (Form 8995 Line 16)
  // without wiping out positive Section 199A REIT dividends (Form 8995 Lines 6-9).
  const businessSplit = params.currentYearQbiCents < 0 && reitDivs > 0;
  const combinedQbi = businessSplit
    ? reitDivs
    : params.currentYearQbiCents + reitDivs - params.priorYearQbiLossCents;
  const splitCarryforward = businessSplit ? Math.abs(params.currentYearQbiCents) + params.priorYearQbiLossCents : 0;
  if (combinedQbi <= 0) {
    return {
      qualifiedBusinessIncomeCents: combinedQbi,
      deductionCents: 0,
      lossCarryforwardCents: Math.abs(combinedQbi),
    };
  }
  const qbiComponent = applyRateBps(combinedQbi, QBI_DEDUCTION_RATE_BPS);
  const incomeCapBase = clampMinZero(params.taxableBeforeQbiCents - clampMinZero(params.netCapitalGainCents));
  const incomeCap = applyRateBps(incomeCapBase, QBI_DEDUCTION_RATE_BPS);
  const rawDeduction = Math.min(qbiComponent, incomeCap);
  const threshold = params.pack.qbiThreshold[params.filingStatus];
  let deduction = rawDeduction;
  if (params.taxableBeforeQbiCents > threshold) {
    const range = params.pack.qbiPhaseInRange[params.filingStatus];
    const excess = params.taxableBeforeQbiCents - threshold;
    const phaseFactor = Math.max(0, 1 - excess / range);
    deduction = Math.round(rawDeduction * phaseFactor);
  }
  const deductionCents = params.roundToWholeDollars ? roundToDollarCents(deduction) : deduction;
  return { qualifiedBusinessIncomeCents: combinedQbi, deductionCents, lossCarryforwardCents: splitCarryforward };
}

function irsTaxTableMidpoint(taxableCents: Cents): Cents {
  if (taxableCents >= IRS_TAX_TABLE_50_MIN_CENTS) {
    return Math.floor(taxableCents / IRS_TAX_TABLE_STEP_50) * IRS_TAX_TABLE_STEP_50 + IRS_TAX_TABLE_HALF_50;
  }
  if (taxableCents >= IRS_TAX_TABLE_25_MIN_CENTS) {
    return Math.floor(taxableCents / IRS_TAX_TABLE_STEP_25) * IRS_TAX_TABLE_STEP_25 + IRS_TAX_TABLE_HALF_25;
  }
  return Math.floor(taxableCents / IRS_TAX_TABLE_STEP_5) * IRS_TAX_TABLE_STEP_5 + IRS_TAX_TABLE_HALF_5;
}

/**
 * Official IRS Form 1040 Tax Table calculation:
 * - Taxable income < $100,000: evaluates brackets at the IRS $5/$25/$50 midpoint and rounds to whole dollar.
 * - Taxable income >= $100,000: uses exact Tax Computation Worksheet brackets.
 */
export function computeIrsTaxTableTax(taxableCents: Cents, brackets: readonly RateBracket[]): Cents {
  const base = clampMinZero(taxableCents);
  if (base < IRS_TAX_TABLE_5_MIN_CENTS) return 0;
  if (base >= IRS_TAX_TABLE_MAX_CENTS) return computeBracketTax(base, brackets);
  return roundToDollarCents(computeBracketTax(irsTaxTableMidpoint(base), brackets));
}

/** IRS Qualified Dividends and Capital Gain Tax Worksheet (0% / 15% / 20% preferential stacking). */
export function computeRegularAndLtcgTax(params: {
  readonly taxableIncomeCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly netLongTermGainCents: Cents;
  readonly filingStatus: FilingStatus;
  readonly pack: FederalTaxPack;
  readonly useIrsTaxTable?: boolean;
}): Cents {
  const taxable = clampMinZero(params.taxableIncomeCents);
  if (taxable === 0) return 0;
  const useTable = params.useIrsTaxTable ?? true;
  const ordinaryBrackets = params.pack.ordinaryBrackets[params.filingStatus];
  const calcOrdinary = (amt: Cents): Cents => (useTable ? computeIrsTaxTableTax(amt, ordinaryBrackets) : computeBracketTax(amt, ordinaryBrackets));

  const prefIncome = Math.min(taxable, clampMinZero(params.qualifiedDividendsCents) + clampMinZero(params.netLongTermGainCents));
  const ordinaryIncome = taxable - prefIncome;
  const ordinaryTax = calcOrdinary(ordinaryIncome);
  if (prefIncome === 0) return ordinaryTax;

  const ltcgBrackets = params.pack.ltcgBrackets[params.filingStatus];
  const totalStacked = computeBracketTax(taxable, ltcgBrackets);
  const ordinaryAtLtcg = computeBracketTax(ordinaryIncome, ltcgBrackets);
  const rawPrefTax = clampMinZero(totalStacked - ordinaryAtLtcg);
  const prefTax = useTable ? roundToDollarCents(rawPrefTax) : rawPrefTax;
  const worksheetTotal = ordinaryTax + prefTax;
  return useTable ? Math.min(worksheetTotal, calcOrdinary(taxable)) : worksheetTotal;
}

/**
 * Schedule 3 Line 1 Foreign Tax Credit:
 * - Uses explicit Form 1116 credit if provided;
 * - Otherwise applies simplified IRC § 904(j) election on 1099-DIV Box 7 foreign tax paid
 *   (up to $300 Single/HOH/MFS or $600 MFJ/QSS), capped at remaining tax liability.
 */
export function computeForeignTaxCredit(params: {
  readonly explicitCreditCents?: Cents;
  readonly form1099DivForeignTaxPaidCents: Cents;
  readonly filingStatus: FilingStatus;
  readonly taxRemainingCents: Cents;
}): Cents {
  const remaining = clampMinZero(params.taxRemainingCents);
  if (remaining === 0) return 0;
  if (params.explicitCreditCents !== undefined) {
    return Math.min(remaining, clampMinZero(params.explicitCreditCents));
  }
  const simplifiedCap = params.filingStatus === 'mfj' || params.filingStatus === 'qss'
    ? FTC_SIMPLIFIED_JOINT_CENTS
    : FTC_SIMPLIFIED_SINGLE_CENTS;
  const eligible = Math.min(clampMinZero(params.form1099DivForeignTaxPaidCents), simplifiedCap);
  return Math.min(remaining, eligible);
}

/** Form 8960 Net Investment Income Tax: 3.8% of lesser of NII or MAGI over threshold. */
export function computeNiit(
  magiCents: Cents,
  netInvestmentIncomeCents: Cents,
  filingStatus: FilingStatus,
  pack: FederalTaxPack,
): Cents {
  const excessMagi = clampMinZero(magiCents - pack.niitThreshold[filingStatus]);
  const base = Math.min(clampMinZero(netInvestmentIncomeCents), excessMagi);
  return applyRateBps(base, NIIT_RATE_BPS);
}

/** Form 8959 Additional Medicare Tax: 0.9% on Medicare wages + SE earnings over threshold. */
export function computeAdditionalMedicareTax(
  medicareWagesAndSeCents: Cents,
  filingStatus: FilingStatus,
  pack: FederalTaxPack,
): Cents {
  const excess = clampMinZero(medicareWagesAndSeCents - pack.additionalMedicareThreshold[filingStatus]);
  return applyRateBps(excess, ADDL_MEDICARE_RATE_BPS);
}
