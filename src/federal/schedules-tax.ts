/**
 * Federal Tax Computation Schedules:
 * - Schedule SE (Self-Employment Tax)
 * - Form 8995 (Qualified Business Income Deduction — IRC § 199A)
 * - Qualified Dividends and Capital Gain Tax Worksheet (0%/15%/20%)
 * - Form 8960 (Net Investment Income Tax 3.8%) & Form 8959 (Additional Medicare 0.9%)
 */
import { applyRateBps, clampMinZero, computeBracketTax, type Cents } from '../core/money.ts';
import type { FederalTaxPack, FilingStatus } from '../tax-packs/types.ts';
const SE_FILING_THRESHOLD_CENTS = 40_000;
const SE_NET_EARNINGS_BPS = 9235;
const SE_SS_RATE_BPS = 1240;
const SE_MEDICARE_RATE_BPS = 290;
const QBI_DEDUCTION_RATE_BPS = 2000;
const NIIT_RATE_BPS = 380;
const ADDL_MEDICARE_RATE_BPS = 90;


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

/** Form 8995 QBI Deduction: lesser of 20% QBI or 20% of (taxable income before QBI minus net capital gain). */
export function computeQbiDeduction(params: {
  readonly currentYearQbiCents: Cents;
  readonly priorYearQbiLossCents: Cents;
  readonly taxableBeforeQbiCents: Cents;
  readonly netCapitalGainCents: Cents;
  readonly filingStatus: FilingStatus;
  readonly pack: FederalTaxPack;
}): QbiResult {
  const combinedQbi = params.currentYearQbiCents - params.priorYearQbiLossCents;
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
  if (params.taxableBeforeQbiCents <= threshold) {
    return { qualifiedBusinessIncomeCents: combinedQbi, deductionCents: rawDeduction, lossCarryforwardCents: 0 };
  }
  const range = params.pack.qbiPhaseInRange[params.filingStatus];
  const excess = params.taxableBeforeQbiCents - threshold;
  const phaseFactor = Math.max(0, 1 - excess / range);
  return {
    qualifiedBusinessIncomeCents: combinedQbi,
    deductionCents: Math.round(rawDeduction * phaseFactor),
    lossCarryforwardCents: 0,
  };
}

/** IRS Qualified Dividends and Capital Gain Tax Worksheet (0% / 15% / 20% preferential stacking). */
export function computeRegularAndLtcgTax(params: {
  readonly taxableIncomeCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly netLongTermGainCents: Cents;
  readonly filingStatus: FilingStatus;
  readonly pack: FederalTaxPack;
}): Cents {
  const taxable = clampMinZero(params.taxableIncomeCents);
  if (taxable === 0) return 0;
  const prefIncome = Math.min(taxable, clampMinZero(params.qualifiedDividendsCents) + clampMinZero(params.netLongTermGainCents));
  const ordinaryIncome = taxable - prefIncome;
  const ordinaryTax = computeBracketTax(ordinaryIncome, params.pack.ordinaryBrackets[params.filingStatus]);
  if (prefIncome === 0) return ordinaryTax;

  const ltcgBrackets = params.pack.ltcgBrackets[params.filingStatus];
  const totalStacked = computeBracketTax(taxable, ltcgBrackets);
  const ordinaryAtLtcg = computeBracketTax(ordinaryIncome, ltcgBrackets);
  return ordinaryTax + clampMinZero(totalStacked - ordinaryAtLtcg);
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
