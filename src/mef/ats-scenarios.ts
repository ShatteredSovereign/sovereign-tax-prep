/**
 * Official IRS TY 2026 ATS Scenarios 1–7 (Pub 1436 fictional taxpayers, 400-00-XXXX test SSNs)
 * and Louisiana LDR IT-540 / IT-540B ATS Scenarios (zero real PII).
 */
import { dollars } from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input, PaidPreparerCredentials, TaxpayerIdentity } from '../federal/types.ts';
import atsData from './ats-scenarios.json' with { type: 'json' };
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
  softwareId: '26000001', softwareVersion: '0.1.0-ats', etin: '00001', efin: '123456', mode: 'ATS',
};

const ATS_PREPARER: PaidPreparerCredentials = {
  method: 'practitioner-pin', ptin: 'P01234567', efin: '123456',
  firmName: 'Sovereign ATS Test CPA Firm LLC', firmEin: '12-3456789',
  preparerName: 'Alex Preparer CPA', firmPhone: '337-555-0100',
  firmAddress: '100 Main St, Lake Charles, LA 70601', practitionerPin: '12345',
};

/** Build a deterministic Pub 1345 FilingSecurityInformation block for ATS scenarios. */
export function buildAtsFilingSecurity(officeIp = ATS_TEST_OFFICE_IP): FilingSecurityInput {
  return {
    atSubmissionCreation: { ipAddress: officeIp, deviceId: ATS_TEST_DEVICE_ID, deviceTypeCd: '0', systemTs: ATS_TEST_TIMESTAMP },
    atSubmissionFiling: { ipAddress: officeIp, deviceId: ATS_TEST_DEVICE_ID, deviceTypeCd: '0', systemTs: '2027-02-20T10:16:30-06:00' },
  };
}

function makeTaxpayer(p: { readonly firstName: string; readonly lastName: string; readonly ssn: string; readonly dob: string; readonly state?: string }): TaxpayerIdentity {
  const state = p.state ?? 'LA';
  return {
    firstName: p.firstName, lastName: p.lastName, ssn: p.ssn, dob: p.dob,
    streetAddress: '400 Test Scenario Way', city: state === 'LA' ? 'Lake Charles' : 'Houston',
    state, zip: state === 'LA' ? '70601' : '77001',
  };
}

function atsSubId(seq: number): string {
  return formatSubmissionId({ efin: ATS_SOFTWARE_CONFIG.efin, processingYear: atsData.processingYear, julianDay: atsData.julianDay, sequenceNumber: seq });
}

function base1040(overrides: Partial<Form1040Input> & Pick<Form1040Input, 'filingStatus' | 'taxpayer'>): Form1040Input {
  return { taxYear: 2026, filingMode: 'cpa', paidPreparer: ATS_PREPARER, ...overrides };
}

type Ats1040Entry = { readonly id: string; readonly label: string; readonly input: Ty2026Form1040MefInput };

function buildIrsAtsScenarios1To2(schemaVersion: Irs1040SchemaVersion, sec: FilingSecurityInput): Ats1040Entry[] {
  const d1 = atsData.s1;
  const d2 = atsData.s2;
  return [
    {
      id: 'irs-s1',
      label: 'IRS ATS Scenario 1 — Sadie Long (1040, W-2, Sch 2/3/H, Form 5695, Form 1062)',
      input: {
        submissionId: atsSubId(atsData.seq.s1), schemaVersion, returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE, originatorType: 'ERO', software: ATS_SOFTWARE_CONFIG, filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'single',
          taxpayer: makeTaxpayer({ firstName: 'Sadie', lastName: 'Long', ssn: '400-00-1032', dob: '1980-05-14' }),
          w2s: [
            { employerName: 'Bayou Tech Inc', employerEin: '11-1111111', wagesCents: dollars(d1.w2aWages), federalWithheldCents: dollars(d1.w2aWh), socialSecurityWagesCents: dollars(d1.w2aWages), medicareWagesCents: dollars(d1.w2aWages) },
            { employerName: 'Gulf Consulting LLC', employerEin: '22-2222222', wagesCents: dollars(d1.w2bWages), federalWithheldCents: dollars(d1.w2bWh), socialSecurityWagesCents: dollars(d1.w2bWages), medicareWagesCents: dollars(d1.w2bWages) },
          ],
        }),
        supplemental: {
          scheduleH: { employerEin: '33-3333333', totalCashWagesCents: dollars(d1.hhWages), householdEmploymentTaxCents: dollars(d1.hhTax) },
          form5695: { priorYearCarryforwardCents: dollars(d1.c5695Carry), currentYearQualifiedCostsCents: dollars(d1.c5695Curr), creditCents: dollars(d1.c5695Cr) },
          form1062: { mode: 'xml', electionDescription: 'TY 2026 Section 1062 Deferred Gain Election', deferredGainCents: dollars(d1.gain1062) },
        },
      },
    },
    {
      id: 'irs-s2',
      label: 'IRS ATS Scenario 2 — James & June Brown (1040, W-2, Sch 1/A/C, Form 8283, Spouse IP PIN)',
      input: {
        submissionId: atsSubId(atsData.seq.s2), schemaVersion, returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE, originatorType: 'ERO', software: ATS_SOFTWARE_CONFIG, filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'mfj',
          taxpayer: makeTaxpayer({ firstName: 'James', lastName: 'Brown', ssn: '400-00-1038', dob: '1978-08-02' }),
          spouse: makeTaxpayer({ firstName: 'June', lastName: 'Brown', ssn: '400-00-1039', dob: '1979-03-19' }),
          dependents: [{ firstName: 'Sam', lastName: 'Brown', ssn: '400-00-1040', relationship: 'son', ageAtYearEnd: d2.depAge, qualifyingChildForCtc: true }],
          w2s: [{ employerName: 'AgriCoop Services', employerEin: '44-4444444', wagesCents: dollars(d2.wages), federalWithheldCents: dollars(d2.wh), socialSecurityWagesCents: dollars(d2.wages), medicareWagesCents: dollars(d2.wages) }],
          scheduleC: [{ businessName: 'Brown Ag Advisory', principalBusinessCode: '115110', grossReceiptsCents: dollars(d2.schCGross), operatingExpensesCents: dollars(d2.schCExp), isSstb: false }],
          scheduleA: { stateAndLocalTaxesCents: dollars(d2.salt), mortgageInterestCents: dollars(d2.mort), charitableContributionsCents: dollars(d2.charity) },
          estimatedTaxPaymentsCents: dollars(d2.est),
        }),
        supplemental: {
          spouseIpPin: '876543',
          form8283: [{ doneeName: 'Calcasieu Community Trust', propertyDescription: 'Donated Farm Equipment', fairMarketValueCents: dollars(d2.fmv8283) }],
        },
      },
    },
  ];
}

function buildIrsAtsScenario3(schemaVersion: Irs1040SchemaVersion, sec: FilingSecurityInput): Ats1040Entry {
  const d3 = atsData.s3;
  return {
    id: 'irs-s3',
    label: 'IRS ATS Scenario 3 — Lynette Heather (1040, 1099-R, Sch 1/2/D/E/F/SE, Form 4835, IP PIN)',
    input: {
      submissionId: atsSubId(atsData.seq.s3), schemaVersion, returnTimestamp: ATS_TEST_TIMESTAMP,
      signatureDate: ATS_TEST_SIG_DATE, originatorType: 'ERO', software: ATS_SOFTWARE_CONFIG, filingSecurity: sec,
      returnInput: base1040({
        filingStatus: 'single',
        taxpayer: makeTaxpayer({ firstName: 'Lynette', lastName: 'Heather', ssn: '400-00-1035', dob: '1968-10-02' }),
        forms1099R: [{ payerName: 'National Retirement Trust', grossDistributionCents: dollars(d3.rGross), taxableAmountCents: dollars(d3.rGross), federalWithheldCents: dollars(d3.rWh) }],
        forms1099B: [{ description: 'Index ETF', dateAcquired: '2022-01-10', dateSold: '2026-06-15', proceedsCents: dollars(d3.bProc), costBasisCents: dollars(d3.bBasis), term: 'long', basisReportedToIrs: true }],
        scheduleEProperties: [{ propertyAddress: '210 Bayou Ln, Lake Charles, LA 70601', rentsReceivedCents: dollars(d3.eRents), expensesCents: dollars(d3.eExp) }],
        scheduleC: [{ businessName: 'Heather Farm Services', principalBusinessCode: '115110', grossReceiptsCents: dollars(d3.cGross), operatingExpensesCents: dollars(d3.cExp) }],
      }),
      supplemental: {
        primaryIpPin: '876534',
        scheduleF: { principalProductTxt: 'Rice and Soybeans', grossFarmIncomeCents: dollars(d3.fGross), totalFarmExpensesCents: dollars(d3.fExp), netFarmProfitCents: dollars(d3.fNet) },
        form4835: { grossFarmRentalIncomeCents: dollars(d3.r4835Gross), totalExpensesCents: dollars(d3.r4835Exp), netFarmRentalIncomeCents: dollars(d3.r4835Net) },
      },
    },
  };
}

function buildIrsAtsScenario4(schemaVersion: Irs1040SchemaVersion, sec: FilingSecurityInput): Ats1040Entry {
  const d4 = atsData.s4;
  return {
      id: 'irs-s4',
      label: 'IRS ATS Scenario 4 — Head of Household Credits (1040, W-2, Sch 3/3A/EIC/8812, Forms 2441/8862/8863)',
      input: {
        submissionId: atsSubId(atsData.seq.s4), schemaVersion, returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE, originatorType: 'ERO', software: ATS_SOFTWARE_CONFIG, filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'hoh',
          taxpayer: makeTaxpayer({ firstName: 'Elena', lastName: 'Vance', ssn: '400-00-1044', dob: '1991-04-12' }),
          dependents: [{ firstName: 'Maya', lastName: 'Vance', ssn: '400-00-1045', relationship: 'daughter', ageAtYearEnd: d4.depAge, qualifyingChildForCtc: true, qualifyingChildForEitc: true }],
          w2s: [{ employerName: 'Regional Medical Center', employerEin: '55-5555555', wagesCents: dollars(d4.wages), federalWithheldCents: dollars(d4.wh), socialSecurityWagesCents: dollars(d4.wages), medicareWagesCents: dollars(d4.wages) }],
        }),
        supplemental: {
          schedule3ACreditCents: dollars(d4.s3a),
          form2441: { careProviderName: 'Little Oaks Childcare', careProviderTin: '66-6666666', qualifiedExpensesCents: dollars(d4.c2441Exp), creditCents: dollars(d4.c2441Cr) },
          form8862Required: true,
          form8863: { institutionName: 'McNeese State University', qualifiedTuitionCents: dollars(d4.e8863Tuit), refundableCreditCents: dollars(d4.e8863Ref), nonrefundableCreditCents: dollars(d4.e8863Nonref) },
        },
      },
  };
}

function buildIrsAtsScenarios5To6(schemaVersion: Irs1040SchemaVersion, sec: FilingSecurityInput): Ats1040Entry[] {
  const d5 = atsData.s5;
  const d6 = atsData.s6;
  return [
    {
      id: 'irs-s5',
      label: 'IRS ATS Scenario 5 — Split Refund Allocation (1040, W-2, Form 8888)',
      input: {
        submissionId: atsSubId(atsData.seq.s5), schemaVersion, returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE, originatorType: 'ERO', software: ATS_SOFTWARE_CONFIG, filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'single',
          taxpayer: makeTaxpayer({ firstName: 'Marcus', lastName: 'Reed', ssn: '400-00-1055', dob: '1988-11-09' }),
          w2s: [{ employerName: 'Port Logistics Corp', employerEin: '77-7777777', wagesCents: dollars(d5.wages), federalWithheldCents: dollars(d5.wh), socialSecurityWagesCents: dollars(d5.wages), medicareWagesCents: dollars(d5.wages) }],
        }),
        supplemental: {
          form8888: [
            { routingTransitNum: '012345672', bankAccountNum: '100200300', accountTypeCd: '1', refundAmountCents: dollars(d5.split1) },
            { routingTransitNum: '021000021', bankAccountNum: '900800700', accountTypeCd: '2', refundAmountCents: dollars(d5.split2) },
          ],
        },
      },
    },
    {
      id: 'irs-s6',
      label: 'IRS ATS Scenario 6 — Jeremy Davidson (1040, W-2, W-2G, Sch 1, Sch E)',
      input: {
        submissionId: atsSubId(atsData.seq.s6), schemaVersion, returnTimestamp: ATS_TEST_TIMESTAMP,
        signatureDate: ATS_TEST_SIG_DATE, originatorType: 'ERO', software: ATS_SOFTWARE_CONFIG, filingSecurity: sec,
        returnInput: base1040({
          filingStatus: 'single',
          taxpayer: makeTaxpayer({ firstName: 'Jeremy', lastName: 'Davidson', ssn: '400-00-1059', dob: '2008-01-20' }),
          w2s: [{ employerName: 'Riverfront Gaming LLC', employerEin: '88-8888888', wagesCents: dollars(d6.wages), federalWithheldCents: dollars(d6.wh), socialSecurityWagesCents: dollars(d6.wages), medicareWagesCents: dollars(d6.wages) }],
          scheduleK1s: [{ entityName: 'Delta Wager Partners LP', entityEin: '72-1234567', entityType: '1065', ordinaryBusinessIncomeCents: dollars(d6.k1Ord) }],
        }),
        supplemental: {
          w2gList: [{ payerName: 'Golden Nugget Casino', payerEin: '99-9999999', grossWinningsCents: dollars(d6.w2gGross), federalWithheldCents: dollars(d6.w2gWh), wagerTypeTxt: 'POKER' }],
        },
      },
    },
  ];
}

/** Build IRS TY 2026 ATS Scenarios 1–6 (Form 1040) inputs. */
export function buildIrsAtsForm1040Scenarios(schemaVersion: Irs1040SchemaVersion = '2026v5.0'): readonly Ats1040Entry[] {
  const sec = buildAtsFilingSecurity();
  return [...buildIrsAtsScenarios1To2(schemaVersion, sec), buildIrsAtsScenario3(schemaVersion, sec), buildIrsAtsScenario4(schemaVersion, sec), ...buildIrsAtsScenarios5To6(schemaVersion, sec)];
}

/** Build IRS TY 2026 ATS Scenario 7 (Form 4868 Extension with EFW payment — Teresa Morehouse). */
export function buildIrsAtsForm4868Scenario(): { readonly id: string; readonly label: string; readonly input: Ty2026Form4868MefInput } {
  const d7 = atsData.s7;
  return {
    id: 'irs-s7',
    label: 'IRS ATS Scenario 7 — Teresa Morehouse (Form 4868 + EFW Payment)',
    input: {
      submissionId: atsSubId(atsData.seq.s7), returnTimestamp: ATS_TEST_TIMESTAMP, originatorType: 'ERO',
      software: ATS_SOFTWARE_CONFIG, filingSecurity: buildAtsFilingSecurity(),
      primaryTaxpayer: makeTaxpayer({ firstName: 'Teresa', lastName: 'Morehouse', ssn: '400-00-1042', dob: '1975-06-30' }),
      totalTaxLiabilityCents: dollars(d7.taxLiab), totalPaymentsCents: dollars(d7.payments), balanceDueCents: dollars(d7.balDue),
      payment: {
        routingTransitNum: '012345672', bankAccountNum: '1234567', accountTypeCd: '1',
        paymentAmountCents: dollars(d7.balDue), requestedPaymentDt: '2027-03-25', taxpayerDaytimePhoneNum: '1-800-444-6543',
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
  const dla = atsData.la;
  const residentTp = makeTaxpayer({ firstName: 'Camille', lastName: 'Broussard', ssn: '400-00-2001', dob: '1984-02-11', state: 'LA' });
  const residentFed = computeForm1040(base1040({
    filingStatus: 'single', taxpayer: residentTp,
    w2s: [{ employerName: 'Calcasieu Energy Corp', employerEin: '12-1212121', wagesCents: dollars(dla.resWages), federalWithheldCents: dollars(dla.resFedWh), socialSecurityWagesCents: dollars(dla.resWages), medicareWagesCents: dollars(dla.resWages) }],
  }));
  return {
    it540: [{
      id: 'la-it540-resident',
      label: 'LA ATS — IT-540 Resident (Act 11 Flat 3.0%, Linked Fed/State)',
      input: {
        submissionId: atsSubId(atsData.seq.la1), returnTimestamp: ATS_TEST_TIMESTAMP, software: ATS_SOFTWARE_CONFIG,
        filingSecurity: sec, primaryTaxpayer: residentTp, filingStatus: 'single', federalResult: residentFed,
        stateWithheldCents: dollars(dla.resLaWh), linkedIrsSubmissionId: atsSubId(atsData.seq.s1),
        ...(linkedFederalXml ? { linkedIrsSubmissionXml: linkedFederalXml } : {}),
      },
    }],
    it540b: [
      {
        id: 'la-it540b-nonresident',
        label: 'LA ATS — IT-540B Nonresident (Prorated 40% LA Ratio, Unlinked)',
        input: {
          submissionId: atsSubId(atsData.seq.la2), returnTimestamp: ATS_TEST_TIMESTAMP, software: ATS_SOFTWARE_CONFIG,
          filingSecurity: sec, primaryTaxpayer: makeTaxpayer({ firstName: 'Travis', lastName: 'Galloway', ssn: '400-00-2002', dob: '1982-09-05', state: 'TX' }),
          it540bInput: {
            taxYear: 2026, filingStatus: 'single', residencyStatus: 'nonresident',
            federalAgiCents: dollars(dla.nrFedAgi), louisianaSourceAgiCents: dollars(dla.nrLaAgi), stateWithheldCents: dollars(dla.nrLaWh),
          },
        },
      },
      {
        id: 'la-it540b-partyear',
        label: 'LA ATS — IT-540B Part-Year Resident MFJ (Prorated 60% LA Ratio, Linked)',
        input: {
          submissionId: atsSubId(atsData.seq.la3), returnTimestamp: ATS_TEST_TIMESTAMP, software: ATS_SOFTWARE_CONFIG,
          filingSecurity: sec,
          primaryTaxpayer: makeTaxpayer({ firstName: 'Claire', lastName: 'Fontenot', ssn: '400-00-2003', dob: '1986-07-18', state: 'LA' }),
          spouse: makeTaxpayer({ firstName: 'David', lastName: 'Fontenot', ssn: '400-00-2004', dob: '1985-12-03', state: 'LA' }),
          it540bInput: {
            taxYear: 2026, filingStatus: 'mfj', residencyStatus: 'part-year',
            federalAgiCents: dollars(dla.pyFedAgi), louisianaSourceAgiCents: dollars(dla.pyLaAgi),
            daysInLouisiana: dla.pyDays, stateWithheldCents: dollars(dla.pyLaWh),
          },
          linkedIrsSubmissionId: atsSubId(atsData.seq.s2),
        },
      },
    ],
  };
}
