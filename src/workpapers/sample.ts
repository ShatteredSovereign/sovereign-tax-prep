/**
 * Deterministic sample workstation packet used by the local UI and tests.
 * Synthetic identity only — never real taxpayer PII.
 */
import { dollars } from '../core/money.ts';
import type { Form1040Input } from '../federal/types.ts';
import type { Form1116SourceLine, FtcCarryforwardVintage, OilGasLosInput } from './types.ts';

/** Sample current-year Form 1040 used by the Government Form workstation. */
export function sampleWorkstation1040(): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: {
      firstName: 'Jordan',
      lastName: 'Hale',
      ssn: '123-45-6789',
      dob: '1984-03-12',
      streetAddress: '400 Ryan St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    w2s: [
      {
        employerName: 'Calcasieu Engineering LLC',
        employerEin: '72-1234567',
        wagesCents: dollars(90_000),
        federalWithheldCents: dollars(13_000),
        socialSecurityWagesCents: dollars(90_000),
        medicareWagesCents: dollars(90_000),
        stateCode: 'LA',
        stateWagesCents: dollars(90_000),
        stateWithheldCents: dollars(2_500),
      },
    ],
    forms1099Int: [{ payerName: 'Gulf Coast Credit Union', taxableInterestCents: dollars(420), federalWithheldCents: 0 }],
    forms1099Div: [{
      payerName: 'Vanguard Total Intl',
      ordinaryDividendsCents: dollars(1_800),
      qualifiedDividendsCents: dollars(1_200),
      foreignTaxPaidCents: dollars(180),
    }],
    forms1099B: [{
      description: 'AAPL 10 sh',
      dateAcquired: '2023-01-15',
      dateSold: '2025-06-01',
      proceedsCents: dollars(2_400),
      costBasisCents: dollars(1_900),
      term: 'long',
      basisReportedToIrs: true,
    }],
    scheduleC: [{
      businessName: 'Hale Design',
      principalBusinessCode: '541430',
      grossReceiptsCents: dollars(18_000),
      operatingExpensesCents: dollars(4_500),
    }],
    scheduleEProperties: [{
      propertyAddress: '12 Oak St',
      rentsReceivedCents: dollars(9_600),
      expensesCents: dollars(3_100),
    }],
    scheduleA: { stateAndLocalTaxesCents: dollars(4_200), mortgageInterestCents: dollars(6_800), charitableContributionsCents: dollars(1_500) },
    estimatedTaxPaymentsCents: dollars(1_000),
  };
}

/** Prior-year amounts keyed by government-form boxId. */
export function samplePriorYearBoxes(): Readonly<Record<string, number>> {
  return {
    '1040:1a': dollars(82_000),
    '1040:2b': dollars(420),
    '1040:3b': dollars(1_500),
    '1040:7': dollars(800),
    '1040:11': dollars(95_000),
    '1040:15': dollars(78_000),
    '1040:24': dollars(12_400),
    'schB:2': dollars(420),
    'schC:31': dollars(11_000),
    'schE:26': dollars(6_200),
    'f1116:credit': dollars(150),
  };
}

/** Sample Form 1116 source lines covering baskets, RIC, and K-3. */
export function sampleForm1116Lines(): readonly Form1116SourceLine[] {
  return [
    {
      basket: 'passive',
      countryCode: 'RIC',
      sourceKind: '1099-DIV',
      sourceId: '1099div-vanguard',
      sourceLabel: 'Vanguard Total Intl 1099-DIV Box 7',
      foreignGrossIncomeCents: dollars(1_800),
      apportionedDeductionsCents: dollars(120),
      foreignTaxPaidCents: dollars(180),
      foreignTaxAccruedCents: 0,
      pyForeignTaxCents: dollars(150),
      overrideForeignTaxCents: null,
    },
    {
      basket: 'passive',
      countryCode: 'JP',
      sourceKind: '1099-INT',
      sourceId: '1099int-tokyo',
      sourceLabel: 'Tokyo custody 1099-INT foreign tax',
      foreignGrossIncomeCents: dollars(200),
      apportionedDeductionsCents: dollars(10),
      foreignTaxPaidCents: dollars(20),
      foreignTaxAccruedCents: 0,
      pyForeignTaxCents: dollars(18),
      overrideForeignTaxCents: null,
    },
    {
      basket: 'general',
      countryCode: 'DE',
      sourceKind: 'K-3',
      sourceId: 'k3-rhein',
      sourceLabel: 'Rhein Partners K-3 general basket',
      foreignGrossIncomeCents: dollars(4_000),
      apportionedDeductionsCents: dollars(600),
      foreignTaxPaidCents: dollars(0),
      foreignTaxAccruedCents: dollars(480),
      pyForeignTaxCents: dollars(400),
      overrideForeignTaxCents: null,
    },
    {
      basket: '951A',
      countryCode: 'IE',
      sourceKind: 'K-1',
      sourceId: 'k1-dublin',
      sourceLabel: 'Dublin CFC K-1 GILTI',
      foreignGrossIncomeCents: dollars(2_500),
      apportionedDeductionsCents: dollars(200),
      foreignTaxPaidCents: dollars(90),
      foreignTaxAccruedCents: 0,
      pyForeignTaxCents: 0,
      overrideForeignTaxCents: null,
    },
  ];
}

/** Sample 10-year FTC carryforward vintages. */
export function sampleFtcCarryforwards(): readonly FtcCarryforwardVintage[] {
  return [
    { originYear: 2018, basket: 'passive', unusedCents: dollars(40) },
    { originYear: 2022, basket: 'general', unusedCents: dollars(75) },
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
      grossRoyaltyOrWorkingCents: dollars(8_000),
      leaseOperatingExpenseCents: 0,
      severanceTaxCents: dollars(320),
      idcCents: 0,
      depreciationCents: 0,
      depletionMethod: 'percentage',
      costBasisCents: 0,
      unitsSold: 0,
      remainingUnits: 0,
      pyNetCents: dollars(6_400),
    },
    {
      losId: 'los-wi-1',
      propertyName: 'Cotton Valley WI 8-1',
      interestKind: 'working',
      destination: 'schedule-c',
      grossRoyaltyOrWorkingCents: dollars(22_000),
      leaseOperatingExpenseCents: dollars(6_400),
      severanceTaxCents: dollars(880),
      idcCents: dollars(1_500),
      depreciationCents: dollars(2_100),
      depletionMethod: 'cost',
      costBasisCents: dollars(40_000),
      unitsSold: 1_000,
      remainingUnits: 9_000,
      pyNetCents: dollars(9_200),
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
