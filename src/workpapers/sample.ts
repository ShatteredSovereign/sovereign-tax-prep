/**
 * Deterministic sample workstation packet used by the local UI and tests.
 * Synthetic identity only — never real taxpayer PII.
 */
import { dollars } from '../core/money.ts';
import type { Form1040Input } from '../federal/types.ts';
import type { Form1116SourceLine, FtcCarryforwardVintage, OilGasLosInput } from './types.ts';

const SAMPLE_TAX_YEAR = 2025;
const SAMPLE_W2_WAGES_DOLLARS = 90_000;
const SAMPLE_W2_FEDERAL_WITHHELD_DOLLARS = 13_000;
const SAMPLE_W2_STATE_WITHHELD_DOLLARS = 2_500;
const SAMPLE_INTEREST_DOLLARS = 420;
const SAMPLE_ORDINARY_DIVIDENDS_DOLLARS = 1_800;
const SAMPLE_QUALIFIED_DIVIDENDS_DOLLARS = 1_200;
const SAMPLE_FOREIGN_TAX_PAID_DOLLARS = 180;
const SAMPLE_BROKER_PROCEEDS_DOLLARS = 2_400;
const SAMPLE_BROKER_BASIS_DOLLARS = 1_900;
const SAMPLE_SCH_C_GROSS_DOLLARS = 18_000;
const SAMPLE_SCH_C_EXPENSES_DOLLARS = 4_500;
const SAMPLE_SCH_E_RENTS_DOLLARS = 9_600;
const SAMPLE_SCH_E_EXPENSES_DOLLARS = 3_100;
const SAMPLE_SALT_DOLLARS = 4_200;
const SAMPLE_MORTGAGE_INTEREST_DOLLARS = 6_800;
const SAMPLE_CHARITY_DOLLARS = 1_500;
const SAMPLE_ESTIMATED_TAX_DOLLARS = 1_000;
const SAMPLE_PY_WAGES_DOLLARS = 82_000;
const SAMPLE_PY_DIVIDENDS_DOLLARS = 1_500;
const SAMPLE_PY_CAPITAL_GAIN_DOLLARS = 800;
const SAMPLE_PY_AGI_DOLLARS = 95_000;
const SAMPLE_PY_TAXABLE_INCOME_DOLLARS = 78_000;
const SAMPLE_PY_TOTAL_TAX_DOLLARS = 12_400;
const SAMPLE_PY_SCH_C_DOLLARS = 11_000;
const SAMPLE_PY_SCH_E_DOLLARS = 6_200;
const SAMPLE_PY_FTC_DOLLARS = 150;
const SAMPLE_RIC_APPORTIONED_DOLLARS = 120;
const SAMPLE_JP_GROSS_DOLLARS = 200;
const SAMPLE_JP_APPORTIONED_DOLLARS = 10;
const SAMPLE_JP_TAX_PAID_DOLLARS = 20;
const SAMPLE_JP_PY_TAX_DOLLARS = 18;
const SAMPLE_DE_GROSS_DOLLARS = 4_000;
const SAMPLE_DE_APPORTIONED_DOLLARS = 600;
const SAMPLE_DE_TAX_ACCRUED_DOLLARS = 480;
const SAMPLE_DE_PY_TAX_DOLLARS = 400;
const SAMPLE_IE_GROSS_DOLLARS = 2_500;
const SAMPLE_IE_APPORTIONED_DOLLARS = 200;
const SAMPLE_IE_TAX_PAID_DOLLARS = 90;
const SAMPLE_FTC_CF_2018_DOLLARS = 40;
const SAMPLE_FTC_CF_2022_DOLLARS = 75;
const SAMPLE_FTC_CF_2018_YEAR = 2018;
const SAMPLE_FTC_CF_2022_YEAR = 2022;
const SAMPLE_ROYALTY_GROSS_DOLLARS = 8_000;
const SAMPLE_ROYALTY_SEVERANCE_DOLLARS = 320;
const SAMPLE_ROYALTY_PY_NET_DOLLARS = 6_400;
const SAMPLE_WI_GROSS_DOLLARS = 22_000;
const SAMPLE_WI_LOE_DOLLARS = 6_400;
const SAMPLE_WI_SEVERANCE_DOLLARS = 880;
const SAMPLE_WI_IDC_DOLLARS = 1_500;
const SAMPLE_WI_DEPRECIATION_DOLLARS = 2_100;
const SAMPLE_WI_COST_BASIS_DOLLARS = 40_000;
const SAMPLE_WI_UNITS_SOLD = 1_000;
const SAMPLE_WI_REMAINING_UNITS = 9_000;
const SAMPLE_WI_PY_NET_DOLLARS = 9_200;
const ZERO_DOLLARS = 0;

function sampleTaxpayer(): Form1040Input['taxpayer'] {
  return {
    firstName: 'Jordan',
    lastName: 'Hale',
    ssn: '123-45-6789',
    dob: '1984-03-12',
    streetAddress: '400 Ryan St',
    city: 'Lake Charles',
    state: 'LA',
    zip: '70601',
  };
}

function sampleW2(): NonNullable<Form1040Input['w2s']>[number] {
  return {
    employerName: 'Calcasieu Engineering LLC',
    employerEin: '72-1234567',
    wagesCents: dollars(SAMPLE_W2_WAGES_DOLLARS),
    federalWithheldCents: dollars(SAMPLE_W2_FEDERAL_WITHHELD_DOLLARS),
    socialSecurityWagesCents: dollars(SAMPLE_W2_WAGES_DOLLARS),
    medicareWagesCents: dollars(SAMPLE_W2_WAGES_DOLLARS),
    stateCode: 'LA',
    stateWagesCents: dollars(SAMPLE_W2_WAGES_DOLLARS),
    stateWithheldCents: dollars(SAMPLE_W2_STATE_WITHHELD_DOLLARS),
  };
}

/** Sample current-year Form 1040 used by the Government Form workstation. */
export function sampleWorkstation1040(): Form1040Input {
  return {
    taxYear: SAMPLE_TAX_YEAR,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: sampleTaxpayer(),
    w2s: [sampleW2()],
    forms1099Int: [{ payerName: 'Gulf Coast Credit Union', taxableInterestCents: dollars(SAMPLE_INTEREST_DOLLARS), federalWithheldCents: ZERO_DOLLARS }],
    forms1099Div: [{
      payerName: 'Vanguard Total Intl',
      ordinaryDividendsCents: dollars(SAMPLE_ORDINARY_DIVIDENDS_DOLLARS),
      qualifiedDividendsCents: dollars(SAMPLE_QUALIFIED_DIVIDENDS_DOLLARS),
      foreignTaxPaidCents: dollars(SAMPLE_FOREIGN_TAX_PAID_DOLLARS),
    }],
    forms1099B: [{
      description: 'AAPL 10 sh',
      dateAcquired: '2023-01-15',
      dateSold: '2025-06-01',
      proceedsCents: dollars(SAMPLE_BROKER_PROCEEDS_DOLLARS),
      costBasisCents: dollars(SAMPLE_BROKER_BASIS_DOLLARS),
      term: 'long',
      basisReportedToIrs: true,
    }],
    scheduleC: [{
      businessName: 'Hale Design',
      principalBusinessCode: '541430',
      grossReceiptsCents: dollars(SAMPLE_SCH_C_GROSS_DOLLARS),
      operatingExpensesCents: dollars(SAMPLE_SCH_C_EXPENSES_DOLLARS),
    }],
    scheduleEProperties: [{
      propertyAddress: '12 Oak St',
      rentsReceivedCents: dollars(SAMPLE_SCH_E_RENTS_DOLLARS),
      expensesCents: dollars(SAMPLE_SCH_E_EXPENSES_DOLLARS),
    }],
    scheduleA: {
      stateAndLocalTaxesCents: dollars(SAMPLE_SALT_DOLLARS),
      mortgageInterestCents: dollars(SAMPLE_MORTGAGE_INTEREST_DOLLARS),
      charitableContributionsCents: dollars(SAMPLE_CHARITY_DOLLARS),
    },
    estimatedTaxPaymentsCents: dollars(SAMPLE_ESTIMATED_TAX_DOLLARS),
  };
}

/** Prior-year amounts keyed by government-form boxId. */
export function samplePriorYearBoxes(): Readonly<Record<string, number>> {
  return {
    '1040:1a': dollars(SAMPLE_PY_WAGES_DOLLARS),
    '1040:2b': dollars(SAMPLE_INTEREST_DOLLARS),
    '1040:3b': dollars(SAMPLE_PY_DIVIDENDS_DOLLARS),
    '1040:7': dollars(SAMPLE_PY_CAPITAL_GAIN_DOLLARS),
    '1040:11': dollars(SAMPLE_PY_AGI_DOLLARS),
    '1040:15': dollars(SAMPLE_PY_TAXABLE_INCOME_DOLLARS),
    '1040:24': dollars(SAMPLE_PY_TOTAL_TAX_DOLLARS),
    'schB:2': dollars(SAMPLE_INTEREST_DOLLARS),
    'schC:31': dollars(SAMPLE_PY_SCH_C_DOLLARS),
    'schE:26': dollars(SAMPLE_PY_SCH_E_DOLLARS),
    'f1116:credit': dollars(SAMPLE_PY_FTC_DOLLARS),
  };
}

function sampleRic1116Line(): Form1116SourceLine {
  return {
    basket: 'passive',
    countryCode: 'RIC',
    sourceKind: '1099-DIV',
    sourceId: '1099div-vanguard',
    sourceLabel: 'Vanguard Total Intl 1099-DIV Box 7',
    foreignGrossIncomeCents: dollars(SAMPLE_ORDINARY_DIVIDENDS_DOLLARS),
    apportionedDeductionsCents: dollars(SAMPLE_RIC_APPORTIONED_DOLLARS),
    foreignTaxPaidCents: dollars(SAMPLE_FOREIGN_TAX_PAID_DOLLARS),
    foreignTaxAccruedCents: ZERO_DOLLARS,
    pyForeignTaxCents: dollars(SAMPLE_PY_FTC_DOLLARS),
    overrideForeignTaxCents: null,
  };
}

function sampleJapan1116Line(): Form1116SourceLine {
  return {
    basket: 'passive',
    countryCode: 'JP',
    sourceKind: '1099-INT',
    sourceId: '1099int-tokyo',
    sourceLabel: 'Tokyo custody 1099-INT foreign tax',
    foreignGrossIncomeCents: dollars(SAMPLE_JP_GROSS_DOLLARS),
    apportionedDeductionsCents: dollars(SAMPLE_JP_APPORTIONED_DOLLARS),
    foreignTaxPaidCents: dollars(SAMPLE_JP_TAX_PAID_DOLLARS),
    foreignTaxAccruedCents: ZERO_DOLLARS,
    pyForeignTaxCents: dollars(SAMPLE_JP_PY_TAX_DOLLARS),
    overrideForeignTaxCents: null,
  };
}

function sampleGermany1116Line(): Form1116SourceLine {
  return {
    basket: 'general',
    countryCode: 'DE',
    sourceKind: 'K-3',
    sourceId: 'k3-rhein',
    sourceLabel: 'Rhein Partners K-3 general basket',
    foreignGrossIncomeCents: dollars(SAMPLE_DE_GROSS_DOLLARS),
    apportionedDeductionsCents: dollars(SAMPLE_DE_APPORTIONED_DOLLARS),
    foreignTaxPaidCents: dollars(ZERO_DOLLARS),
    foreignTaxAccruedCents: dollars(SAMPLE_DE_TAX_ACCRUED_DOLLARS),
    pyForeignTaxCents: dollars(SAMPLE_DE_PY_TAX_DOLLARS),
    overrideForeignTaxCents: null,
  };
}

function sampleIreland1116Line(): Form1116SourceLine {
  return {
    basket: '951A',
    countryCode: 'IE',
    sourceKind: 'K-1',
    sourceId: 'k1-dublin',
    sourceLabel: 'Dublin CFC K-1 GILTI',
    foreignGrossIncomeCents: dollars(SAMPLE_IE_GROSS_DOLLARS),
    apportionedDeductionsCents: dollars(SAMPLE_IE_APPORTIONED_DOLLARS),
    foreignTaxPaidCents: dollars(SAMPLE_IE_TAX_PAID_DOLLARS),
    foreignTaxAccruedCents: ZERO_DOLLARS,
    pyForeignTaxCents: ZERO_DOLLARS,
    overrideForeignTaxCents: null,
  };
}

/** Sample Form 1116 source lines covering baskets, RIC, and K-3. */
export function sampleForm1116Lines(): readonly Form1116SourceLine[] {
  return [sampleRic1116Line(), sampleJapan1116Line(), sampleGermany1116Line(), sampleIreland1116Line()];
}

/** Sample 10-year FTC carryforward vintages. */
export function sampleFtcCarryforwards(): readonly FtcCarryforwardVintage[] {
  return [
    { originYear: SAMPLE_FTC_CF_2018_YEAR, basket: 'passive', unusedCents: dollars(SAMPLE_FTC_CF_2018_DOLLARS) },
    { originYear: SAMPLE_FTC_CF_2022_YEAR, basket: 'general', unusedCents: dollars(SAMPLE_FTC_CF_2022_DOLLARS) },
  ];
}

/** Sample Oil & Gas LOS packet: royalty + working interest. */
export function sampleOilGasLos(): readonly OilGasLosInput[] {
  return [
    {
      losId: 'los-royalty-1',
      propertyName: 'Haynesville Royalty 12-4',
      interestKind: 'royalty',
      destination: 'schedule-e',
      grossRoyaltyOrWorkingCents: dollars(SAMPLE_ROYALTY_GROSS_DOLLARS),
      leaseOperatingExpenseCents: ZERO_DOLLARS,
      severanceTaxCents: dollars(SAMPLE_ROYALTY_SEVERANCE_DOLLARS),
      idcCents: ZERO_DOLLARS,
      depreciationCents: ZERO_DOLLARS,
      depletionMethod: 'percentage',
      costBasisCents: ZERO_DOLLARS,
      unitsSold: ZERO_DOLLARS,
      remainingUnits: ZERO_DOLLARS,
      pyNetCents: dollars(SAMPLE_ROYALTY_PY_NET_DOLLARS),
    },
    {
      losId: 'los-wi-1',
      propertyName: 'Cotton Valley WI 8-1',
      interestKind: 'working',
      destination: 'schedule-c',
      grossRoyaltyOrWorkingCents: dollars(SAMPLE_WI_GROSS_DOLLARS),
      leaseOperatingExpenseCents: dollars(SAMPLE_WI_LOE_DOLLARS),
      severanceTaxCents: dollars(SAMPLE_WI_SEVERANCE_DOLLARS),
      idcCents: dollars(SAMPLE_WI_IDC_DOLLARS),
      depreciationCents: dollars(SAMPLE_WI_DEPRECIATION_DOLLARS),
      depletionMethod: 'cost',
      costBasisCents: dollars(SAMPLE_WI_COST_BASIS_DOLLARS),
      unitsSold: SAMPLE_WI_UNITS_SOLD,
      remainingUnits: SAMPLE_WI_REMAINING_UNITS,
      pyNetCents: dollars(SAMPLE_WI_PY_NET_DOLLARS),
    },
  ];
}

/** Sample talent / NIL recap statement text. */
export const SAMPLE_TALENT_STATEMENT = [
  'PAYER: Crescent Talent LLC',
  'PERIOD: 2025',
  'GROSS RECEIPTS $12,400.00',
  'COMMISSIONS $1,860.00',
  'NET PAYABLE $10,540.00',
].join('\n');
