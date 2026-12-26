/**
 * Federal Deductions & Credits:
 * - Standard Deduction (with age 65+/blind add-ons) vs Schedule A Itemized Deductions
 * - OBBBA / IRC §151(d)(5)(C) enhanced deduction for seniors (TY2025–TY2028, Schedule 1-A Part V)
 * - Child Tax Credit / Additional Child Tax Credit (Schedule 8812)
 * - Earned Income Tax Credit (EITC)
 * - Retirement Savings Contributions Credit (Form 8880 Saver's Credit)
 */
import { applyRateBps, clampMinZero, dollars, type Cents } from '../core/money.ts';
import type { FederalTaxPack, TaxYear } from '../tax-packs/types.ts';
import type { DependentInput, Form1040Input } from './types.ts';
const CTC_QUALIFYING_AGE_LIMIT = 17;
const CTC_PHASEOUT_STEP_DOLLARS = 1_000;
const CTC_PHASEOUT_REDUCTION_DOLLARS = 50;
const ACTC_EARNED_RATE_BPS = 1500;
const SAVERS_MAX_MFJ_DOLLARS = 4_000;
const SAVERS_MAX_SINGLE_DOLLARS = 2_000;
const SAVERS_RATE_50_BPS = 5000;
const SAVERS_RATE_20_BPS = 2000;
const SAVERS_RATE_10_BPS = 1000;
const MEDICAL_AGI_FLOOR_BPS = 750;


/** Type `DeductionResult`. */
export interface DeductionResult {
  readonly standardDeductionCents: Cents;
  readonly itemizedDeductionCents: Cents;
  readonly deductionUsed: 'standard' | 'itemized';
  readonly deductionAmountCents: Cents;
}

/** Type `CtcResult`. */
export interface CtcResult {
  readonly nonrefundableCents: Cents;
  readonly refundableActcCents: Cents;
}

function countAgeBlindBoxes(input: Form1040Input): number {
  let count = 0;
  if (input.taxpayer.age65OrOlder) count += 1;
  if (input.taxpayer.blind) count += 1;
  if (input.filingStatus === 'mfj' && input.spouse) {
    if (input.spouse.age65OrOlder) count += 1;
    if (input.spouse.blind) count += 1;
  }
  return count;
}

/** Operation `computeDeduction`. */
export function computeDeduction(input: Form1040Input, agiCents: Cents, pack: FederalTaxPack): DeductionResult {
  const baseStd = pack.standardDeduction[input.filingStatus];
  const isMarried = input.filingStatus === 'mfj' || input.filingStatus === 'mfs' || input.filingStatus === 'qss';
  const addPerBox = isMarried ? pack.additionalStdDedMarriedCents : pack.additionalStdDedUnmarriedCents;
  const standardDeductionCents = baseStd + countAgeBlindBoxes(input) * addPerBox;

  const a = input.scheduleA;
  if (!a) {
    return { standardDeductionCents, itemizedDeductionCents: 0, deductionUsed: 'standard', deductionAmountCents: standardDeductionCents };
  }
  const itemizedDeductionCents = computeItemizedTotal(a, agiCents, input.filingStatus, pack);
  const useItemized = itemizedDeductionCents > standardDeductionCents;
  return {
    standardDeductionCents,
    itemizedDeductionCents,
    deductionUsed: useItemized ? 'itemized' : 'standard',
    deductionAmountCents: useItemized ? itemizedDeductionCents : standardDeductionCents,
  };
}

/** Form 1040 line identifier used for QBI or Schedule 1-A additional deductions. */
export type Form1040DeductionLine = '13a' | '13b';

const TY2026_LINE_FLIP_YEAR = 2026;

/**
 * Form 1040 line that reports the OBBBA / Schedule 1-A senior deduction.
 * TY2025 keeps the senior deduction on line 13b. TY2026 reports Schedule 1-A
 * additional deductions on line 13a and QBI on line 13b.
 */
export function form1040SeniorDeductionLine(taxYear: TaxYear): Form1040DeductionLine {
  return taxYear >= TY2026_LINE_FLIP_YEAR ? '13a' : '13b';
}

/** Form 1040 line that reports the Form 8995 / IRC §199A QBI deduction. */
export function form1040QbiDeductionLine(taxYear: TaxYear): Form1040DeductionLine {
  return taxYear >= TY2026_LINE_FLIP_YEAR ? '13b' : '13a';
}

/** Glass-Box worksheet id for the senior deduction on the year-specific Form 1040 line. */
export function form1040SeniorWorksheetId(taxYear: TaxYear): string {
  return `1040:L${form1040SeniorDeductionLine(taxYear)}`;
}

/** Schedule 1-A line that carries the enhanced deduction for seniors. */
export function schedule1ASeniorDeductionLine(taxYear: TaxYear): string {
  return taxYear >= TY2026_LINE_FLIP_YEAR ? '43' : '37';
}

function countQualifiedSeniors(input: Form1040Input): number {
  if (input.filingStatus === 'mfs') return 0;
  let count = input.taxpayer.age65OrOlder ? 1 : 0;
  if (input.filingStatus === 'mfj' && input.spouse?.age65OrOlder) count += 1;
  return count;
}

function phasedSeniorAmountPerPerson(magiCents: Cents, filingStatus: Form1040Input['filingStatus'], pack: FederalTaxPack): Cents {
  const threshold = pack.seniorDeductionPhaseoutThreshold[filingStatus];
  const reduction = applyRateBps(clampMinZero(magiCents - threshold), pack.seniorDeductionPhaseoutRateBps);
  return clampMinZero(pack.seniorDeductionPerPersonCents - reduction);
}

/**
 * Schedule 1-A MAGI for the senior deduction: AGI plus §§911/931/933 exclusions.
 * Omitted exclusion fields default to $0 so existing AGI-only returns stay unchanged.
 */
export function computeSeniorDeductionMagiCents(input: Form1040Input, agiCents: Cents): Cents {
  return agiCents
    + clampMinZero(input.foreignEarnedIncomeExclusionCents ?? 0)
    + clampMinZero(input.section931ExclusionCents ?? 0)
    + clampMinZero(input.section933ExclusionCents ?? 0);
}

/**
 * OBBBA enhanced deduction for seniors (IRC §151(d)(5)(C), Schedule 1-A Part V).
 * $6,000 per qualified individual, reduced by 6% of MAGI over $75,000 ($150,000 MFJ).
 * Married taxpayers must file jointly. MAGI is AGI plus §§911/931/933 add-backs.
 */
export function computeSeniorDeduction(input: Form1040Input, magiCents: Cents, pack: FederalTaxPack): Cents {
  if (pack.seniorDeductionPerPersonCents <= 0) return 0;
  const qualifying = countQualifiedSeniors(input);
  if (qualifying === 0) return 0;
  return qualifying * phasedSeniorAmountPerPerson(magiCents, input.filingStatus, pack);
}

/** Operation `computeCtcAndActc`. */
export function computeCtcAndActc(params: {
  readonly dependents: readonly DependentInput[];
  readonly agiCents: Cents;
  readonly earnedIncomeCents: Cents;
  readonly taxBeforeCreditsCents: Cents;
  readonly filingStatus: Form1040Input['filingStatus'];
  readonly pack: FederalTaxPack;
}): CtcResult {
  const qualifyingChildren = params.dependents.filter((d) => d.qualifyingChildForCtc && d.ageAtYearEnd < CTC_QUALIFYING_AGE_LIMIT).length;
  const otherDeps = params.dependents.length - qualifyingChildren;
  const rawCtc = qualifyingChildren * params.pack.ctcPerChildCents + otherDeps * params.pack.ctcOtherDependentCents;
  if (rawCtc === 0) return { nonrefundableCents: 0, refundableActcCents: 0 };

  const threshold = params.pack.ctcPhaseoutThreshold[params.filingStatus];
  const excess = clampMinZero(params.agiCents - threshold);
  const steps = Math.ceil(excess / dollars(CTC_PHASEOUT_STEP_DOLLARS));
  const afterPhaseout = clampMinZero(rawCtc - steps * dollars(CTC_PHASEOUT_REDUCTION_DOLLARS));
  const nonrefundableCents = Math.min(afterPhaseout, clampMinZero(params.taxBeforeCreditsCents));
  const unused = clampMinZero(afterPhaseout - nonrefundableCents);
  const maxActc = qualifyingChildren * params.pack.actcMaxPerChildCents;
  const earnedPart = applyRateBps(clampMinZero(params.earnedIncomeCents - params.pack.actcEarnedIncomeFloorCents), ACTC_EARNED_RATE_BPS);
  const refundableActcCents = Math.min(unused, maxActc, earnedPart);
  return { nonrefundableCents, refundableActcCents };
}

/** Operation `computeEitc`. */
export function computeEitc(params: {
  readonly dependents: readonly DependentInput[];
  readonly earnedIncomeCents: Cents;
  readonly agiCents: Cents;
  readonly investmentIncomeCents: Cents;
  readonly filingStatus: Form1040Input['filingStatus'];
  readonly pack: FederalTaxPack;
}): Cents {
  if (params.filingStatus === 'mfs' || params.earnedIncomeCents <= 0) return 0;
  const childCount = Math.min(3, params.dependents.filter((d) => d.qualifyingChildForEitc ?? d.qualifyingChildForCtc).length);
  const tier = params.pack.eitcByChildren[childCount];
  if (!tier || params.investmentIncomeCents > tier.investmentIncomeLimitCents) return 0;

  const phaseIn = Math.min(tier.maxCreditCents, applyRateBps(params.earnedIncomeCents, tier.phaseInRateBps));
  const phaseStart = params.filingStatus === 'mfj' ? tier.phaseOutStartMfjCents : tier.phaseOutStartSingleCents;
  const testIncome = Math.max(params.earnedIncomeCents, params.agiCents);
  const phaseOut = applyRateBps(clampMinZero(testIncome - phaseStart), tier.phaseOutRateBps);
  return clampMinZero(phaseIn - phaseOut);
}

/** Operation `computeSaversCredit`. */
export function computeSaversCredit(params: {
  readonly contributionsCents: Cents;
  readonly agiCents: Cents;
  readonly filingStatus: Form1040Input['filingStatus'];
  readonly taxRemainingCents: Cents;
  readonly pack: FederalTaxPack;
}): Cents {
  const maxEligible = params.filingStatus === 'mfj' ? dollars(SAVERS_MAX_MFJ_DOLLARS) : dollars(SAVERS_MAX_SINGLE_DOLLARS);
  const eligible = Math.min(clampMinZero(params.contributionsCents), maxEligible);
  if (eligible === 0 || params.taxRemainingCents <= 0) return 0;
  const tier = params.pack.saversCredit[params.filingStatus];
  let rateBps = 0;
  if (params.agiCents <= tier.rate50MaxCents) rateBps = SAVERS_RATE_50_BPS;
  else if (params.agiCents <= tier.rate20MaxCents) rateBps = SAVERS_RATE_20_BPS;
  else if (params.agiCents <= tier.rate10MaxCents) rateBps = SAVERS_RATE_10_BPS;
  return Math.min(params.taxRemainingCents, applyRateBps(eligible, rateBps));
}

function computeItemizedTotal(a: NonNullable<Form1040Input['scheduleA']>, agiCents: Cents, status: Form1040Input['filingStatus'], pack: FederalTaxPack): Cents {
  const medDed = clampMinZero((a.medicalExpensesCents ?? 0) - applyRateBps(clampMinZero(agiCents), MEDICAL_AGI_FLOOR_BPS));
  const saltCap = status === 'mfs' ? pack.saltCapMfsCents : pack.saltCapDefaultCents;
  const saltDed = Math.min(clampMinZero(a.stateAndLocalTaxesCents ?? 0), saltCap);
  return medDed + saltDed + clampMinZero(a.mortgageInterestCents ?? 0) + clampMinZero(a.charitableContributionsCents ?? 0);
}
