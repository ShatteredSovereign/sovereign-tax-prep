/**
 * Official IRS TY 2026 ATS Scenarios 1–7 (Pub 1436 fictional taxpayers, 400-00-XXXX test SSNs)
 * and Louisiana LDR IT-540 / IT-540B ATS Scenarios (zero real PII).
 */
import { dollars } from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input, PaidPreparerCredentials, TaxpayerIdentity } from '../federal/types.ts';
import type { FilingSecurityInput } from './filing-security.ts';
import type { LouisianaIt540BEfileInput, LouisianaIt540EfileInput } from './louisiana-efile.ts';
import type { Irs1040SchemaVersion } from './schema-version.ts';
import { formatSubmissionId } from './submission-id.ts';
import type { Ty2026Form1040MefInput, Ty2026Form4868MefInput } from './ty2026-types.ts';
import type { MefSoftwareConfig } from './types.ts';

/** Deterministic public routable test IPv4 (outside RFC 1918 / RFC 5737 reserved ranges). */
export const ATS_TEST_OFFICE_IP = '198.51.101.42';

/** Deterministic 64-char uppercase SHA-256 DeviceId for ATS fixtures (Pub 1345 Rev. 10-2026). */
export const ATS_TEST_DEVICE_ID = 'A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90';

/** Deterministic Central Standard Time (-06:00) return timestamp for ATS runs. */
export const ATS_TEST_TIMESTAMP = '2027-02-20T10:15:00-06:00';

/** Deterministic signature date for ATS runs. */
export const ATS_TEST_SIG_DATE = '2027-02-20';

/** Shared ATS software config (test EFIN/ETIN/SoftwareId placeholders; never real credentials). */
export const ATS_SOFTWARE_CONFIG: MefSoftwareConfig = {
  softwareId: '26000001',
  softwareVersion: '0.1.0-ats',
  etin: '00001',
  efin: '123456',
  mode: 'ATS',
};

const ATS_PREPARER: PaidPreparerCredentials = {
  method: 'practitioner-pin',
  ptin: 'P01234567',
  efin: '123456',
  firmName: 'Sovereign ATS Test CPA Firm LLC',
  firmEin: '12-3456789',
  preparerName: 'Alex Preparer CPA',
  firmPhone: '337-555-0100',
  firmAddress: '100 Main St, Lake Charles, LA 70601',
  practitionerPin: '12345',
};

/** Build a deterministic Pub 1345 FilingSecurityInformation block for ATS scenarios. */
export function buildAtsFilingSecurity(officeIp = ATS_TEST_OFFICE_IP): FilingSecurityInput {
  return {
    atSubmissionCreation: {
      ipAddress: officeIp,
      deviceId: ATS_TEST_DEVICE_ID,
      deviceTypeCd: '0',
      systemTs: ATS_TEST_TIMESTAMP,
    },
    atSubmissionFiling: {
      ipAddress: officeIp,
      deviceId: ATS_TEST_DEVICE_ID,
      deviceTypeCd: '0',
      systemTs: '2027-02-20T10:16:30-06:00',
    },
  };
}

function makeTaxpayer(p: { readonly firstName: string; readonly lastName: string; readonly ssn: string; readonly dob: string; readonly state?: string }): TaxpayerIdentity {
  const state = p.state ?? 'LA';
  return {
    firstName: p.firstName,
    lastName: p.lastName,
    ssn: p.ssn,
    dob: p.dob,
    streetAddress: '400 Test Scenario Way',
    city: state === 'LA' ? 'Lake Charles' : 'Houston',
    state,
    zip: state === 'LA' ? '70601' : '77001',
  };
}

function atsSubId(seq: number): string {
  return formatSubmissionId({ efin: ATS_SOFTWARE_CONFIG.efin, processingYear: 2027, julianDay: 51, sequenceNumber: seq });
}

function base1040(overrides: Partial<Form1040Input> & Pick<Form1040Input, 'filingStatus' | 'taxpayer'>): Form1040Input {
  return {
    taxYear: 2026,
    filingMode: 'cpa',
    paidPreparer: ATS_PREPARER,
    ...overrides,
  };
}

type Ats1040Entry = { readonly id: string; readonly label: string; readonly input: Ty2026Form1040MefInput };

function buildIrsAtsScenarios1To3(schemaVersion: Irs1040SchemaVersion, sec: FilingSecurityInput): Ats1040Entry[] {
  return [
    {
      id: 'irs-s1',
      label: 'IRS ATS Scenario 1 — Sadie Long (1040, W-2, Sch 2/3/H, Form 5695, Form 1062)',
      input: {
        submissionId: atsSubId(1),
        schemaVersion,
        returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE,
        originatorType: 'ERO',
        software: ATS_SOFTWARE_CONFIG,
        filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'single',
          taxpayer: makeTaxpayer({ firstName: 'Sadie', lastName: 'Long', ssn: '400-00-1032', dob: '1980-05-14' }),
          w2s: [
            { employerName: 'Bayou Tech Inc', employerEin: '11-1111111', wagesCents: dollars(58_000), federalWithheldCents: dollars(6_800), socialSecurityWagesCents: dollars(58_000), medicareWagesCents: dollars(58_000) },
            { employerName: 'Gulf Consulting LLC', employerEin: '22-2222222', wagesCents: dollars(14_000), federalWithheldCents: dollars(1_400), socialSecurityWagesCents: dollars(14_000), medicareWagesCents: dollars(14_000) },
          ],
        }),
        supplemental: {
          scheduleH: { employerEin: '33-3333333', totalCashWagesCents: dollars(4_500), householdEmploymentTaxCents: dollars(689) },
          form5695: { priorYearCarryforwardCents: dollars(200), currentYearQualifiedCostsCents: dollars(3_000), creditCents: dollars(1_100) },
          form1062: { mode: 'xml', electionDescription: 'TY 2026 Section 1062 Deferred Gain Election', deferredGainCents: dollars(12_000) },
        },
      },
    },
    {
      id: 'irs-s2',
      label: 'IRS ATS Scenario 2 — James & June Brown (1040, W-2, Sch 1/A/C, Form 8283, Spouse IP PIN)',
      input: {
        submissionId: atsSubId(2),
        schemaVersion,
        returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE,
        originatorType: 'ERO',
        software: ATS_SOFTWARE_CONFIG,
        filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'mfj',
          taxpayer: makeTaxpayer({ firstName: 'James', lastName: 'Brown', ssn: '400-00-1038', dob: '1978-08-02' }),
          spouse: makeTaxpayer({ firstName: 'June', lastName: 'Brown', ssn: '400-00-1039', dob: '1979-03-19' }),
          dependents: [{ firstName: 'Sam', lastName: 'Brown', ssn: '400-00-1040', relationship: 'son', ageAtYearEnd: 16, qualifyingChildForCtc: true }],
          w2s: [
            { employerName: 'AgriCoop Services', employerEin: '44-4444444', wagesCents: dollars(92_000), federalWithheldCents: dollars(11_500), socialSecurityWagesCents: dollars(92_000), medicareWagesCents: dollars(92_000) },
          ],
          scheduleC: [{ businessName: 'Brown Ag Advisory', principalBusinessCode: '115110', grossReceiptsCents: dollars(28_000), operatingExpensesCents: dollars(9_500), isSstb: false }],
          scheduleA: { stateAndLocalTaxesCents: dollars(9_500), mortgageInterestCents: dollars(18_200), charitableContributionsCents: dollars(6_000) },
          estimatedTaxPaymentsCents: dollars(300),
        }),
        supplemental: {
          spouseIpPin: '876543',
          form8283: [{ doneeName: 'Calcasieu Community Trust', propertyDescription: 'Donated Farm Equipment', fairMarketValueCents: dollars(2_500) }],
        },
      },
    },
  ];
}

function buildIrsAtsScenario3(schemaVersion: Irs1040SchemaVersion, sec: FilingSecurityInput): Ats1040Entry {
  return {
      id: 'irs-s3',
      label: 'IRS ATS Scenario 3 — Lynette Heather (1040, 1099-R, Sch 1/2/D/E/F/SE, Form 4835, IP PIN)',
      input: {
        submissionId: atsSubId(3),
        schemaVersion,
        returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE,
        originatorType: 'ERO',
        software: ATS_SOFTWARE_CONFIG,
        filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'single',
          taxpayer: makeTaxpayer({ firstName: 'Lynette', lastName: 'Heather', ssn: '400-00-1035', dob: '1968-10-02' }),
          forms1099R: [{ payerName: 'National Retirement Trust', grossDistributionCents: dollars(32_000), taxableAmountCents: dollars(32_000), federalWithheldCents: dollars(3_200) }],
          forms1099B: [{ description: 'Index ETF', dateAcquired: '2022-01-10', dateSold: '2026-06-15', proceedsCents: dollars(18_000), costBasisCents: dollars(12_000), term: 'long', basisReportedToIrs: true }],
          scheduleEProperties: [{ propertyAddress: '210 Bayou Ln, Lake Charles, LA 70601', rentsReceivedCents: dollars(19_200), expensesCents: dollars(11_400) }],
          scheduleC: [{ businessName: 'Heather Farm Services', principalBusinessCode: '115110', grossReceiptsCents: dollars(16_000), operatingExpensesCents: dollars(4_000) }],
        }),
        supplemental: {
          primaryIpPin: '876534',
          scheduleF: { principalProductTxt: 'Rice and Soybeans', grossFarmIncomeCents: dollars(42_000), totalFarmExpensesCents: dollars(29_500), netFarmProfitCents: dollars(12_500) },
          form4835: { grossFarmRentalIncomeCents: dollars(8_400), totalExpensesCents: dollars(2_100), netFarmRentalIncomeCents: dollars(6_300) },
        },
      },
  };
}

function buildIrsAtsScenarios4To6(schemaVersion: Irs1040SchemaVersion, sec: FilingSecurityInput): Ats1040Entry[] {
  return [
    {
      id: 'irs-s4',
      label: 'IRS ATS Scenario 4 — Head of Household Credits (1040, W-2, Sch 3/3A/EIC/8812, Forms 2441/8862/8863)',
      input: {
        submissionId: atsSubId(4),
        schemaVersion,
        returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE,
        originatorType: 'ERO',
        software: ATS_SOFTWARE_CONFIG,
        filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'hoh',
          taxpayer: makeTaxpayer({ firstName: 'Elena', lastName: 'Vance', ssn: '400-00-1044', dob: '1991-04-12' }),
          dependents: [{ firstName: 'Maya', lastName: 'Vance', ssn: '400-00-1045', relationship: 'daughter', ageAtYearEnd: 6, qualifyingChildForCtc: true, qualifyingChildForEitc: true }],
          w2s: [{ employerName: 'Regional Medical Center', employerEin: '55-5555555', wagesCents: dollars(34_500), federalWithheldCents: dollars(2_400), socialSecurityWagesCents: dollars(34_500), medicareWagesCents: dollars(34_500) }],
        }),
        supplemental: {
          schedule3ACreditCents: dollars(400),
          form2441: { careProviderName: 'Little Oaks Childcare', careProviderTin: '66-6666666', qualifiedExpensesCents: dollars(3_000), creditCents: dollars(600) },
          form8862Required: true,
          form8863: { institutionName: 'McNeese State University', qualifiedTuitionCents: dollars(4_000), refundableCreditCents: dollars(1_000), nonrefundableCreditCents: dollars(1_500) },
        },
      },
    },
    {
      id: 'irs-s5',
      label: 'IRS ATS Scenario 5 — Split Refund Allocation (1040, W-2, Form 8888)',
      input: {
        submissionId: atsSubId(5),
        schemaVersion,
        returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE,
        originatorType: 'ERO',
        software: ATS_SOFTWARE_CONFIG,
        filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'single',
          taxpayer: makeTaxpayer({ firstName: 'Marcus', lastName: 'Reed', ssn: '400-00-1055', dob: '1988-11-09' }),
          w2s: [{ employerName: 'Port Logistics Corp', employerEin: '77-7777777', wagesCents: dollars(48_000), federalWithheldCents: dollars(7_200), socialSecurityWagesCents: dollars(48_000), medicareWagesCents: dollars(48_000) }],
        }),
        supplemental: {
          form8888: [
            { routingTransitNum: '012345672', bankAccountNum: '100200300', accountTypeCd: '1', refundAmountCents: dollars(1_500) },
            { routingTransitNum: '021000021', bankAccountNum: '900800700', accountTypeCd: '2', refundAmountCents: dollars(1_000) },
          ],
        },
      },
    },
    {
      id: 'irs-s6',
      label: 'IRS ATS Scenario 6 — Jeremy Davidson (1040, W-2, W-2G, Sch 1, Sch E)',
      input: {
        submissionId: atsSubId(6),
        schemaVersion,
        returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE,
        originatorType: 'ERO',
        software: ATS_SOFTWARE_CONFIG,
        filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'single',
          taxpayer: makeTaxpayer({ firstName: 'Jeremy', lastName: 'Davidson', ssn: '400-00-1059', dob: '2008-01-20' }),
          w2s: [{ employerName: 'Riverfront Gaming LLC', employerEin: '88-8888888', wagesCents: dollars(22_000), federalWithheldCents: dollars(2_200), socialSecurityWagesCents: dollars(22_000), medicareWagesCents: dollars(22_000) }],
          scheduleK1s: [{ entityName: 'Delta Wager Partners LP', entityEin: '72-1234567', entityType: '1065', ordinaryBusinessIncomeCents: dollars(9_500) }],
        }),
        supplemental: {
          w2gList: [{ payerName: 'Golden Nugget Casino', payerEin: '99-9999999', grossWinningsCents: dollars(6_500), federalWithheldCents: dollars(1_560), wagerTypeTxt: 'POKER' }],
        },
      },
    },
  ];
}

/** Build IRS TY 2026 ATS Scenarios 1–6 (Form 1040) inputs. */
export function buildIrsAtsForm1040Scenarios(schemaVersion: Irs1040SchemaVersion = '2026v5.0'): readonly Ats1040Entry[] {
  const sec = buildAtsFilingSecurity();
  return [...buildIrsAtsScenarios1To3(schemaVersion, sec), buildIrsAtsScenario3(schemaVersion, sec), ...buildIrsAtsScenarios4To6(schemaVersion, sec)];
}

/** Build IRS TY 2026 ATS Scenario 7 (Form 4868 Extension with EFW payment — Teresa Morehouse). */
export function buildIrsAtsForm4868Scenario(): { readonly id: string; readonly label: string; readonly input: Ty2026Form4868MefInput } {
  return {
    id: 'irs-s7',
    label: 'IRS ATS Scenario 7 — Teresa Morehouse (Form 4868 + EFW Payment)',
    input: {
      submissionId: atsSubId(7),
      returnTimestamp: ATS_TEST_TIMESTAMP,
      originatorType: 'ERO',
      software: ATS_SOFTWARE_CONFIG,
      filingSecurity: buildAtsFilingSecurity(),
      primaryTaxpayer: makeTaxpayer({ firstName: 'Teresa', lastName: 'Morehouse', ssn: '400-00-1042', dob: '1975-06-30' }),
      totalTaxLiabilityCents: dollars(18_500),
      totalPaymentsCents: dollars(14_500),
      balanceDueCents: dollars(4_000),
      payment: {
        routingTransitNum: '012345672',
        bankAccountNum: '1234567',
        accountTypeCd: '1',
        paymentAmountCents: dollars(4_000),
        requestedPaymentDt: '2027-03-25',
        taxpayerDaytimePhoneNum: '1-800-444-6543',
      },
    },
  };
}

/** Build Louisiana LDR TY 2026 ATS Scenarios (IT-540 Resident linked, IT-540B Nonresident, IT-540B Part-Year). */
export function buildLouisianaAtsScenarios(linkedFederalXml?: string): {
  readonly it540: readonly { readonly id: string; readonly label: string; readonly input: LouisianaIt540EfileInput }[];
  readonly it540b: readonly { readonly id: string; readonly label: string; readonly input: LouisianaIt540BEfileInput }[];
} {
  const sec = buildAtsFilingSecurity();
  const residentTp = makeTaxpayer({ firstName: 'Camille', lastName: 'Broussard', ssn: '400-00-2001', dob: '1984-02-11', state: 'LA' });
  const residentFed = computeForm1040(base1040({
    filingStatus: 'single',
    taxpayer: residentTp,
    w2s: [{ employerName: 'Calcasieu Energy Corp', employerEin: '12-1212121', wagesCents: dollars(85_000), federalWithheldCents: dollars(11_000), socialSecurityWagesCents: dollars(85_000), medicareWagesCents: dollars(85_000) }],
  }));

  return {
    it540: [
      {
        id: 'la-it540-resident',
        label: 'LA ATS — IT-540 Resident (Act 11 Flat 3.0%, Linked Fed/State)',
        input: {
          submissionId: atsSubId(101),
          returnTimestamp: ATS_TEST_TIMESTAMP,
          software: ATS_SOFTWARE_CONFIG,
          filingSecurity: sec,
          primaryTaxpayer: residentTp,
          filingStatus: 'single',
          federalResult: residentFed,
          stateWithheldCents: dollars(2_500),
          linkedIrsSubmissionId: atsSubId(1),
          ...(linkedFederalXml ? { linkedIrsSubmissionXml: linkedFederalXml } : {}),
        },
      },
    ],
    it540b: [
      {
        id: 'la-it540b-nonresident',
        label: 'LA ATS — IT-540B Nonresident (Prorated 40% LA Ratio, Unlinked)',
        input: {
          submissionId: atsSubId(102),
          returnTimestamp: ATS_TEST_TIMESTAMP,
          software: ATS_SOFTWARE_CONFIG,
          filingSecurity: sec,
          primaryTaxpayer: makeTaxpayer({ firstName: 'Travis', lastName: 'Galloway', ssn: '400-00-2002', dob: '1982-09-05', state: 'TX' }),
          it540bInput: {
            taxYear: 2026,
            filingStatus: 'single',
            residencyStatus: 'nonresident',
            federalAgiCents: dollars(100_000),
            louisianaSourceAgiCents: dollars(40_000),
            stateWithheldCents: dollars(1_200),
          },
        },
      },
      {
        id: 'la-it540b-partyear',
        label: 'LA ATS — IT-540B Part-Year Resident MFJ (Prorated 60% LA Ratio, Linked)',
        input: {
          submissionId: atsSubId(103),
          returnTimestamp: ATS_TEST_TIMESTAMP,
          software: ATS_SOFTWARE_CONFIG,
          filingSecurity: sec,
          primaryTaxpayer: makeTaxpayer({ firstName: 'Claire', lastName: 'Fontenot', ssn: '400-00-2003', dob: '1986-07-18', state: 'LA' }),
          spouse: makeTaxpayer({ firstName: 'David', lastName: 'Fontenot', ssn: '400-00-2004', dob: '1985-12-03', state: 'LA' }),
          it540bInput: {
            taxYear: 2026,
            filingStatus: 'mfj',
            residencyStatus: 'part-year',
            federalAgiCents: dollars(150_000),
            louisianaSourceAgiCents: dollars(90_000),
            daysInLouisiana: 219,
            stateWithheldCents: dollars(2_400),
          },
          linkedIrsSubmissionId: atsSubId(2),
        },
      },
    ],
  };
}
