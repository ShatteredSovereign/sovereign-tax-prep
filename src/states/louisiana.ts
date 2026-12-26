/**
 * Wave 1 Louisiana State Tax Plugin (sovereign.state-tax.v1):
 * - IT-540 Individual Income Tax:
 *   * 2024: Official LDR IT-540 Tax Table (La. R.S. 47:32 & 47:294) — 1.85% / 3.50% / 4.25%
 *     with bottom-up combined exemption+standard deduction ($4,500/$9,000 + $1,000/dep),
 *     $250 tax-table steps through $51,000 ($101,000 MFJ/QSS), plus 4.25% of excess.
 *   * 2025: Act 11 reform — flat 3.0% rate with $12,500 Single / $25,000 MFJ standard deduction.
 *   * 2026: Act 11 flat 3.00% Form IT-540 rate with CPI-indexed $12,875 Single / $25,750 MFJ
 *     standard deduction. 3.09% is Louisiana payroll withholding only, not Form IT-540.
 * - CIFT-620 Corporate Income & Franchise Tax (2024 tiered; 2025 Act 6 flat 5.5%; 2026 franchise tax repeal).
 * - IT-565 Partnership Return.
 */
import { applyRateBps, clampMinZero, computeBracketTax, dollars, roundToDollarCents, type Cents, type RateBracket } from '../core/money.ts';
import type { StateBusinessInput, StateBusinessResult, StateIndividualInput, StateIndividualResult, StateTaxPlugin } from './types.ts';
import { STATE_TAX_CONTRACT } from './types.ts';

const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2025 = 2025;
const TAX_YEAR_2026 = 2026;
const LA_DOR_URL = 'https://revenue.louisiana.gov/TaxForms';
const LA_2024_EXEMPT_JOINT = 9_000;
const LA_2024_EXEMPT_SINGLE = 4_500;
const LA_2024_EXEMPT_DEP = 1_000;
const LA_2024_BRACKET_1 = 12_500;
const LA_2024_BRACKET_2 = 50_000;
const LA_2024_TABLE_CAP_SINGLE = 51_000;
const LA_2024_TABLE_CAP_JOINT = 101_000;
const LA_2024_TABLE_STEP = 250;
const LA_2024_TABLE_HALF_STEP = 125;
const LA_2024_RATE_1_BPS = 185;
const LA_2024_RATE_2_BPS = 350;
const LA_2024_RATE_3_BPS = 425;
const LA_ACT11_STD_JOINT_2025 = 25_000;
const LA_ACT11_STD_SINGLE_2025 = 12_500;
const LA_ACT11_STD_JOINT_2026 = 25_750;
const LA_ACT11_STD_SINGLE_2026 = 12_875;
const LA_ACT11_FLAT_RATE_BPS = 300;
const LA_CORP_BRACKET_1 = 50_000;
const LA_CORP_BRACKET_2 = 150_000;
const LA_CORP_RATE_1_BPS = 350;
const LA_CORP_RATE_2_BPS = 550;
const LA_CORP_RATE_3_BPS = 750;
const LA_ACT6_STD_DED = 20_000;
const LA_FRANCHISE_EXEMPT = 300_000;
const LA_FRANCHISE_RATE_NUM = 275;
const LA_FRANCHISE_RATE_DEN = 100_000;

function la2024Brackets(mult: number): readonly RateBracket[] {
  return [
    { upToCents: dollars(LA_2024_BRACKET_1 * mult), rateBps: LA_2024_RATE_1_BPS },
    { upToCents: dollars(LA_2024_BRACKET_2 * mult), rateBps: LA_2024_RATE_2_BPS },
    { upToCents: null, rateBps: LA_2024_RATE_3_BPS },
  ];
}

/**
 * Under La. R.S. 47:32 & 47:294, the combined personal exemption & standard deduction
 * reduces the bottom bracket(s) first (1.85%, then 3.50% if exemption exceeds bracket 1).
 */
function computeLa2024PointTax(incomeCents: Cents, exemptionCents: Cents, mult: number): Cents {
  if (incomeCents <= exemptionCents) return 0;
  const brackets = la2024Brackets(mult);
  const grossTax = computeBracketTax(incomeCents, brackets);
  const exemptionCredit = computeBracketTax(exemptionCents, brackets);
  return roundToDollarCents(clampMinZero(grossTax - exemptionCredit));
}

function computeLa2024TableTax(stateAgiCents: Cents, deduction: Cents, isJoint: boolean): Cents {
  if (stateAgiCents <= deduction) return 0;
  const mult = isJoint ? 2 : 1;
  const tableCap = dollars(isJoint ? LA_2024_TABLE_CAP_JOINT : LA_2024_TABLE_CAP_SINGLE);
  const halfStepCents = dollars(LA_2024_TABLE_HALF_STEP);
  if (stateAgiCents > tableCap) {
    const baseAtCap = computeLa2024PointTax(tableCap - halfStepCents, deduction, mult);
    const excessTax = roundToDollarCents(applyRateBps(stateAgiCents - tableCap, LA_2024_RATE_3_BPS));
    return baseAtCap + excessTax;
  }
  const stepCents = dollars(LA_2024_TABLE_STEP);
  const midpoint = Math.floor(stateAgiCents / stepCents) * stepCents + halfStepCents;
  return computeLa2024PointTax(midpoint, deduction, mult);
}

function computeLa2024Individual(input: StateIndividualInput, stateAgiCents: Cents): {
  deduction: Cents;
  taxable: Cents;
  tax: Cents;
  note: string;
} {
  const isJoint = input.filingStatus === 'mfj' || input.filingStatus === 'qss';
  const combinedExemption = isJoint || input.filingStatus === 'hoh' ? dollars(LA_2024_EXEMPT_JOINT) : dollars(LA_2024_EXEMPT_SINGLE);
  const depExemption = (input.dependentsCount ?? 0) * dollars(LA_2024_EXEMPT_DEP);
  const deduction = combinedExemption + depExemption;
  const taxable = clampMinZero(stateAgiCents - deduction);
  const tax = computeLa2024TableTax(stateAgiCents, deduction, isJoint);
  return {
    deduction,
    taxable,
    tax,
    note: '2024 LA IT-540 official LDR Tax Table (1.85% / 3.50% / 4.25%, bottom-up combined exemption, $250 steps + 4.25% excess over $51k/$101k).',
  };
}

function computeLa2025PlusIndividual(input: StateIndividualInput, stateAgiCents: Cents): {
  deduction: Cents;
  taxable: Cents;
  tax: Cents;
  note: string;
} {
  const isJointOrHoh = input.filingStatus === 'mfj' || input.filingStatus === 'hoh' || input.filingStatus === 'qss';
  const jointStd = input.taxYear === TAX_YEAR_2026 ? LA_ACT11_STD_JOINT_2026 : LA_ACT11_STD_JOINT_2025;
  const singleStd = input.taxYear === TAX_YEAR_2026 ? LA_ACT11_STD_SINGLE_2026 : LA_ACT11_STD_SINGLE_2025;
  const deduction = isJointOrHoh ? dollars(jointStd) : dollars(singleStd);
  const taxable = clampMinZero(stateAgiCents - deduction);
  const tax = applyRateBps(taxable, LA_ACT11_FLAT_RATE_BPS); // Flat 3.00% Form IT-540 (not 3.09% payroll withholding)
  return {
    deduction,
    taxable,
    tax,
    note: `${input.taxYear} LA IT-540 Act 11: flat 3.00% rate with $${isJointOrHoh ? String(jointStd) : String(singleStd)} standard deduction.`,
  };
}

function computeLaIndividual(input: StateIndividualInput): StateIndividualResult {
  const stateAgiCents = input.federal.agiCents + (input.stateAdditionsCents ?? 0) - (input.stateSubtractionsCents ?? 0);
  const calc = input.taxYear === TAX_YEAR_2024 ? computeLa2024Individual(input, stateAgiCents) : computeLa2025PlusIndividual(input, stateAgiCents);
  const payments = clampMinZero(input.stateWithheldCents ?? 0) + clampMinZero(input.stateEstimatedPaymentsCents ?? 0);
  return {
    contract: STATE_TAX_CONTRACT,
    stateCode: 'LA',
    formId: 'IT-540',
    taxYear: input.taxYear,
    packStatus: 'FINAL',
    hasIndividualIncomeTax: true,
    stateAgiCents,
    stateDeductionCents: calc.deduction,
    stateTaxableIncomeCents: calc.taxable,
    stateTaxCents: calc.tax,
    stateWithholdingAndPaymentsCents: payments,
    refundCents: clampMinZero(payments - calc.tax),
    amountOwedCents: clampMinZero(calc.tax - payments),
    sourceUrl: LA_DOR_URL,
    notes: [calc.note],
  };
}

function computeLaBusiness(input: StateBusinessInput): StateBusinessResult {
  const packStatus = input.taxYear === TAX_YEAR_2026 ? 'DRAFT' : 'FINAL';
  const paid = clampMinZero(input.estimatedPaymentsCents ?? 0);
  if (input.entityType === 'partnership') {
    return {
      contract: STATE_TAX_CONTRACT,
      stateCode: 'LA',
      formId: 'IT-565',
      taxYear: input.taxYear,
      packStatus,
      incomeOrExciseTaxCents: 0,
      franchiseOrGrossReceiptsTaxCents: 0,
      totalStateBusinessTaxCents: 0,
      amountOwedCents: 0,
      refundCents: paid,
      additionalFormsRequired: ['LA Schedule K-1 Equivalent / R-6922 Composite (if nonresident partners)'],
      sourceUrl: LA_DOR_URL,
      notes: ['Louisiana IT-565 is an informational partnership return; income flows through to partner IT-540 returns.'],
    };
  }
  const taxableNet = clampMinZero(input.netIncomeCents);
  const incomeTax =
    input.taxYear === TAX_YEAR_2024
      ? computeBracketTax(taxableNet, [
          { upToCents: dollars(LA_CORP_BRACKET_1), rateBps: LA_CORP_RATE_1_BPS },
          { upToCents: dollars(LA_CORP_BRACKET_2), rateBps: LA_CORP_RATE_2_BPS },
          { upToCents: null, rateBps: LA_CORP_RATE_3_BPS },
        ])
      : applyRateBps(clampMinZero(taxableNet - dollars(LA_ACT6_STD_DED)), LA_CORP_RATE_2_BPS); // Act 6 flat 5.5% with $20k std ded

  const capBase = clampMinZero((input.netWorthOrAssetsCents ?? 0) - dollars(LA_FRANCHISE_EXEMPT));
  const franchiseTax = input.taxYear >= TAX_YEAR_2026 ? 0 : Math.round((capBase * LA_FRANCHISE_RATE_NUM) / LA_FRANCHISE_RATE_DEN); // $2.75 per $1,000; repealed 2026
  const total = incomeTax + franchiseTax;
  return {
    contract: STATE_TAX_CONTRACT,
    stateCode: 'LA',
    formId: 'CIFT-620',
    taxYear: input.taxYear,
    packStatus,
    incomeOrExciseTaxCents: incomeTax,
    franchiseOrGrossReceiptsTaxCents: franchiseTax,
    totalStateBusinessTaxCents: total,
    amountOwedCents: clampMinZero(total - paid),
    refundCents: clampMinZero(paid - total),
    additionalFormsRequired: [],
    sourceUrl: LA_DOR_URL,
    notes: [laCorpNote(input.taxYear)],
  };
}

/** Constant `LOUISIANA_STATE_PLUGIN`. */
export const LOUISIANA_STATE_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'LA',
  name: 'Louisiana',
  wave: 1,
  computeIndividual: computeLaIndividual,
  computeBusiness: computeLaBusiness,
};

function laCorpNote(taxYear: number): string {
  if (taxYear === TAX_YEAR_2024) return '2024 LA CIFT-620 tiered corporate income (3.5%/5.5%/7.5%) + franchise tax ($2.75/$1,000 over $300k).';
  if (taxYear === TAX_YEAR_2025) return '2025 LA CIFT-620 Act 6 flat 5.5% corporate income ($20,000 std deduction) + final year of franchise tax.';
  return '2026 LA CIFT-620 flat 5.5% corporate income; Louisiana Corporate Franchise Tax repealed effective Jan 1, 2026.';
}
