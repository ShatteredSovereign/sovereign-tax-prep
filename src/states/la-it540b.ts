/**
 * Louisiana Form IT-540B — Nonresident and Part-Year Resident Individual Income Tax.
 * Matches Louisiana Department of Revenue (LDR) IT-540B apportionment rules and stays 100% consistent
 * with src/states/louisiana.ts:
 * - 2024 (FINAL): 1.85% / 3.50% / 4.25% tiered rates with bottom-up combined exemption
 *   ($4,500 Single/MFS, $9,000 MFJ/HOH/QSS + $1,000/dep) prorated by laRatio.
 * - 2025 (FINAL): Act 11 flat 3.00% with $12,500 / $25,000 standard deduction prorated by laRatio.
 * - 2026 (FINAL): Act 11 flat 3.00% Form IT-540 rate with CPI-indexed $12,875 / $25,750 standard
 *   deduction. 3.09% is Louisiana payroll withholding only, not Form IT-540/IT-540B.
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, clampMinZero, computeBracketTax, dollars, roundToDollarCents, type Cents, type RateBracket } from '../core/money.ts';
import type { FilingStatus, PackStatus, TaxYear } from '../tax-packs/types.ts';
import { STATE_TAX_CONTRACT } from './types.ts';

const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2025 = 2025;
const TAX_YEAR_2026 = 2026;
const LA_DOR_IT540B_URL = 'https://revenue.louisiana.gov/TaxForms';
const RATIO_PRECISION = 10_000;
const MAX_DAYS_IN_YEAR = 366;

const LA_2024_EXEMPT_JOINT = 9_000;
const LA_2024_EXEMPT_SINGLE = 4_500;
const LA_2024_EXEMPT_DEP = 1_000;
const LA_2024_BRACKET_1 = 12_500;
const LA_2024_BRACKET_2 = 50_000;
const LA_2024_RATE_1_BPS = 185;
const LA_2024_RATE_2_BPS = 350;
const LA_2024_RATE_3_BPS = 425;

const LA_ACT11_STD_JOINT_2025 = 25_000;
const LA_ACT11_STD_SINGLE_2025 = 12_500;
const LA_ACT11_STD_JOINT_2026 = 25_750;
const LA_ACT11_STD_SINGLE_2026 = 12_875;
const LA_ACT11_FLAT_RATE_BPS = 300;

/** Residency status for Louisiana Form IT-540B. */
export type LaResidencyStatus = 'nonresident' | 'part-year';

/** Input for computing Louisiana Form IT-540B (Nonresident / Part-Year Resident). */
export interface LaIt540BInput {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly residencyStatus: LaResidencyStatus;
  readonly federalAgiCents: Cents;
  readonly louisianaSourceAgiCents: Cents;
  readonly laAdditionsCents?: Cents;
  readonly laSubtractionsCents?: Cents;
  readonly dependentsCount?: number;
  readonly daysInLouisiana?: number;
  readonly stateWithheldCents?: Cents;
  readonly stateEstimatedPaymentsCents?: Cents;
}

/** Deterministic computation result for Louisiana Form IT-540B. */
export interface LaIt540BResult {
  readonly contract: typeof STATE_TAX_CONTRACT;
  readonly stateCode: 'LA';
  readonly formId: 'IT-540B';
  readonly residencyStatus: LaResidencyStatus;
  readonly taxYear: TaxYear;
  readonly packStatus: PackStatus;
  readonly hasIndividualIncomeTax: true;
  readonly federalAgiCents: Cents;
  readonly louisianaSourceAgiCents: Cents;
  readonly stateAgiCents: Cents;
  /** Ratio of Louisiana-source income to Federal AGI, clamped to [0, 1] and rounded to 4 decimals. */
  readonly laRatio: number;
  readonly fullYearDeductionCents: Cents;
  readonly proratedDeductionCents: Cents;
  readonly stateDeductionCents: Cents;
  readonly stateTaxableIncomeCents: Cents;
  readonly stateTaxCents: Cents;
  readonly stateWithholdingAndPaymentsCents: Cents;
  readonly refundCents: Cents;
  readonly amountOwedCents: Cents;
  readonly sourceUrl: string;
  readonly notes: readonly string[];
}

function assertFiniteInt(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
    fail('INVALID_INPUT', `${label} must be a finite integer.`);
  }
  return value;
}

function assertNonNegativeInt(value: number | undefined, label: string): number {
  if (value === undefined) return 0;
  const v = assertFiniteInt(value, label);
  if (v < 0) fail('INVALID_INPUT', `${label} must be non-negative.`);
  return v;
}

function validateIt540BInput(input: LaIt540BInput): void {
  const yr: number = input.taxYear;
  if (yr !== TAX_YEAR_2024 && yr !== TAX_YEAR_2025 && yr !== TAX_YEAR_2026) {
    fail('UNSUPPORTED_TAX_YEAR', `Unsupported LA IT-540B tax year: ${yr}`);
  }
  assertFiniteInt(input.federalAgiCents, 'federalAgiCents');
  assertFiniteInt(input.louisianaSourceAgiCents, 'louisianaSourceAgiCents');
  if (input.laAdditionsCents !== undefined) assertFiniteInt(input.laAdditionsCents, 'laAdditionsCents');
  if (input.laSubtractionsCents !== undefined) assertFiniteInt(input.laSubtractionsCents, 'laSubtractionsCents');
  assertNonNegativeInt(input.dependentsCount, 'dependentsCount');
  assertNonNegativeInt(input.stateWithheldCents, 'stateWithheldCents');
  assertNonNegativeInt(input.stateEstimatedPaymentsCents, 'stateEstimatedPaymentsCents');
  if (input.daysInLouisiana !== undefined) {
    const days = assertNonNegativeInt(input.daysInLouisiana, 'daysInLouisiana');
    if (days > MAX_DAYS_IN_YEAR) fail('INVALID_INPUT', 'daysInLouisiana must be between 0 and 366.');
  }
}

/**
 * Compute LA IT-540B Line 9 ratio (LA-source AGI / Federal AGI), clamped to [0, 1] and rounded to 4 decimals.
 * - If LA-source AGI <= 0, ratio is 0.
 * - If Federal AGI <= 0 and LA-source AGI > 0, ratio is capped at 1.0000 per LDR instructions.
 */
export function computeLaApportionmentRatio(louisianaAgiCents: Cents, federalAgiCents: Cents): number {
  assertFiniteInt(louisianaAgiCents, 'louisianaAgiCents');
  assertFiniteInt(federalAgiCents, 'federalAgiCents');
  if (louisianaAgiCents <= 0) return 0;
  if (federalAgiCents <= 0) return 1;
  const clamped = Math.min(1, louisianaAgiCents / federalAgiCents);
  return Math.round(clamped * RATIO_PRECISION) / RATIO_PRECISION;
}

function la2024Brackets(mult: number): readonly RateBracket[] {
  return [
    { upToCents: dollars(LA_2024_BRACKET_1 * mult), rateBps: LA_2024_RATE_1_BPS },
    { upToCents: dollars(LA_2024_BRACKET_2 * mult), rateBps: LA_2024_RATE_2_BPS },
    { upToCents: null, rateBps: LA_2024_RATE_3_BPS },
  ];
}

function computeLa2024It540BTax(
  filingStatus: FilingStatus,
  dependentsCount: number,
  stateAgiCents: Cents,
  laRatio: number,
): { fullYearDeduction: Cents; proratedDeduction: Cents; taxable: Cents; tax: Cents; note: string } {
  const isJoint = filingStatus === 'mfj' || filingStatus === 'qss';
  const baseExemption = isJoint || filingStatus === 'hoh' ? dollars(LA_2024_EXEMPT_JOINT) : dollars(LA_2024_EXEMPT_SINGLE);
  const fullYearDeduction = baseExemption + dependentsCount * dollars(LA_2024_EXEMPT_DEP);
  const proratedDeduction = Math.round(fullYearDeduction * laRatio);
  const taxable = clampMinZero(stateAgiCents - proratedDeduction);
  if (taxable === 0) {
    return { fullYearDeduction, proratedDeduction, taxable: 0, tax: 0, note: '2024 LA IT-540B: LA taxable income is $0 after prorated exemption.' };
  }
  const brackets = la2024Brackets(isJoint ? 2 : 1);
  const grossTax = computeBracketTax(stateAgiCents, brackets);
  const exemptionCredit = computeBracketTax(proratedDeduction, brackets);
  const tax = roundToDollarCents(clampMinZero(grossTax - exemptionCredit));
  return {
    fullYearDeduction,
    proratedDeduction,
    taxable,
    tax,
    note: `2024 LA IT-540B (1.85%/3.50%/4.25%): LA ratio ${(laRatio * 100).toFixed(2)}% applied to combined exemption.`,
  };
}

function computeLa2025PlusIt540BTax(
  taxYear: TaxYear,
  filingStatus: FilingStatus,
  stateAgiCents: Cents,
  laRatio: number,
): { fullYearDeduction: Cents; proratedDeduction: Cents; taxable: Cents; tax: Cents; note: string } {
  const isJointOrHoh = filingStatus === 'mfj' || filingStatus === 'hoh' || filingStatus === 'qss';
  const jointStd = taxYear === TAX_YEAR_2026 ? LA_ACT11_STD_JOINT_2026 : LA_ACT11_STD_JOINT_2025;
  const singleStd = taxYear === TAX_YEAR_2026 ? LA_ACT11_STD_SINGLE_2026 : LA_ACT11_STD_SINGLE_2025;
  const fullYearDeduction = isJointOrHoh ? dollars(jointStd) : dollars(singleStd);
  const proratedDeduction = Math.round(fullYearDeduction * laRatio);
  const taxable = clampMinZero(stateAgiCents - proratedDeduction);
  const tax = applyRateBps(taxable, LA_ACT11_FLAT_RATE_BPS);
  return {
    fullYearDeduction,
    proratedDeduction,
    taxable,
    tax,
    note: `${taxYear} LA IT-540B Act 11: flat 3.00% rate with $${isJointOrHoh ? String(jointStd) : String(singleStd)} standard deduction prorated by ${(laRatio * 100).toFixed(2)}%.`,
  };
}

/** Compute Louisiana Form IT-540B (Nonresident / Part-Year Resident) individual income tax. */
function buildIt540BNotes(baseNote: string, input: LaIt540BInput): readonly string[] {
  if (input.residencyStatus === 'part-year' && input.daysInLouisiana !== undefined) {
    return [baseNote, `Part-year resident with ${input.daysInLouisiana} days in Louisiana reported.`];
  }
  return [baseNote];
}

/** Compute Louisiana Form IT-540B (Nonresident / Part-Year Resident) individual income tax. */
export function computeLaIt540B(input: LaIt540BInput): LaIt540BResult {
  validateIt540BInput(input);
  const stateAgiCents = input.louisianaSourceAgiCents + (input.laAdditionsCents ?? 0) - (input.laSubtractionsCents ?? 0);
  const laRatio = computeLaApportionmentRatio(stateAgiCents, input.federalAgiCents);
  const calc =
    input.taxYear === TAX_YEAR_2024
      ? computeLa2024It540BTax(input.filingStatus, input.dependentsCount ?? 0, stateAgiCents, laRatio)
      : computeLa2025PlusIt540BTax(input.taxYear, input.filingStatus, stateAgiCents, laRatio);
  const payments = clampMinZero(input.stateWithheldCents ?? 0) + clampMinZero(input.stateEstimatedPaymentsCents ?? 0);
  const notes = buildIt540BNotes(calc.note, input);
  return {
    contract: STATE_TAX_CONTRACT,
    stateCode: 'LA',
    formId: 'IT-540B',
    residencyStatus: input.residencyStatus,
    taxYear: input.taxYear,
    packStatus: 'FINAL',
    hasIndividualIncomeTax: true,
    federalAgiCents: input.federalAgiCents,
    louisianaSourceAgiCents: input.louisianaSourceAgiCents,
    stateAgiCents,
    laRatio,
    fullYearDeductionCents: calc.fullYearDeduction,
    proratedDeductionCents: calc.proratedDeduction,
    stateDeductionCents: calc.proratedDeduction,
    stateTaxableIncomeCents: calc.taxable,
    stateTaxCents: calc.tax,
    stateWithholdingAndPaymentsCents: payments,
    refundCents: clampMinZero(payments - calc.tax),
    amountOwedCents: clampMinZero(calc.tax - payments),
    sourceUrl: LA_DOR_IT540B_URL,
    notes,
  };
}
