/**
 * Form 1040 return-face identity used by the authentic IRS paper workstation.
 * Project the active year without treating a missing answer as negative.
 */
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { DependentInput, Form1040Input, TaxpayerIdentity } from '../federal/types.ts';
import type { PersonalHeader, PersonalMailing } from '../federal/personal-header.ts';
import { pendingDependentCredits } from '../federal/form1040-diagnostics.ts';

/** One dependent row on the Form 1040 dependents grid. */
export interface ReturnFaceDependent {
  readonly firstName: string;
  readonly lastName: string;
  readonly ssn: string;
  readonly relationship: string;
  readonly childTaxCredit: boolean;
  readonly otherDependentCredit: boolean;
  readonly livedWith?: boolean;
  readonly inUS?: boolean;
  readonly student?: boolean;
  readonly disabled?: boolean;
}

/** Taxpayer or spouse identity printed on Form 1040. */
export interface ReturnFacePerson {
  readonly firstName: string;
  readonly lastName: string;
  readonly ssn: string;
  readonly streetAddress: string;
  readonly mailing?: PersonalMailing;
  readonly city: string;
  readonly state: string;
  readonly zip: string;
  readonly bornBeforeJan2Cutoff: boolean;
  readonly blind: boolean;
}

/** Paid-preparer block printed on Form 1040 page 2. */
export interface ReturnFacePreparer {
  readonly preparerName: string;
  readonly ptin: string;
  readonly firmName: string;
  readonly firmEin: string;
  readonly firmAddress: string;
  readonly firmPhone: string;
  readonly selfEmployed: boolean;
}

/** Identity, filing status, and checkbox state for the IRS Form 1040 facsimile. */
export interface ReturnFace {
  readonly taxYear: number;
  readonly seniorCutoff: number;
  readonly standardDeductions: Readonly<Record<FilingStatus, number>>;
  readonly filingStatus: FilingStatus;
  readonly taxpayer: ReturnFacePerson;
  readonly spouse: ReturnFacePerson | null;
  readonly dependents: readonly ReturnFaceDependent[];
  readonly dependentCreditsPending: boolean;
  readonly annual?: Omit<PersonalHeader, 'dependents'>;
  readonly digitalAssetsYes: boolean;
  readonly digitalAssetsNo: boolean;
  readonly digitalActivityRecorded: boolean;
  readonly digitalAssetNote: string;
  readonly presidentialCampaignYou: boolean;
  readonly presidentialCampaignSpouse: boolean;
  readonly claimedAsDependent: boolean;
  readonly spouseClaimedAsDependent: boolean;
  readonly paidPreparer: ReturnFacePreparer | null;
}

const SENIOR_CUTOFF_MONTH = 1;
const SENIOR_CUTOFF_DAY = 2;

function formatSsn(ssn: string): string {
  const digits = ssn.replace(/\D/g, '');
  if (digits.length !== 9) return ssn;
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

function seniorCutoffYear(taxYear: number): number {
  return taxYear - 64;
}

function bornBeforeSeniorCutoff(dob: string, taxYear: number): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const cutoffYear = seniorCutoffYear(taxYear);
  if (year < cutoffYear) return true;
  if (year > cutoffYear) return false;
  if (month < SENIOR_CUTOFF_MONTH) return true;
  return month === SENIOR_CUTOFF_MONTH && day < SENIOR_CUTOFF_DAY;
}

function personFromIdentity(person: TaxpayerIdentity, taxYear: number): ReturnFacePerson {
  return {
    firstName: person.firstName,
    lastName: person.lastName,
    ssn: formatSsn(person.ssn),
    streetAddress: person.streetAddress,
    mailing: person.mailing,
    city: person.city,
    state: person.state,
    zip: person.zip,
    bornBeforeJan2Cutoff: person.age65OrOlder === true || bornBeforeSeniorCutoff(person.dob, taxYear),
    blind: person.blind === true,
  };
}

function dependentRow(dep: DependentInput): ReturnFaceDependent {
  return {
    firstName: dep.firstName,
    lastName: dep.lastName,
    ssn: formatSsn(dep.ssn),
    relationship: dep.relationship,
    childTaxCredit: dep.qualifyingChildForCtc,
    otherDependentCredit: !dep.qualifyingChildForCtc,
  };
}

function preparerFromInput(input: Form1040Input): ReturnFacePreparer | null {
  const prep = input.paidPreparer;
  if (prep === undefined) return null;
  return {
    preparerName: prep.preparerName,
    ptin: prep.ptin,
    firmName: prep.firmName,
    firmEin: prep.firmEin,
    firmAddress: prep.firmAddress,
    firmPhone: prep.firmPhone,
    selfEmployed: prep.selfEmployed === true,
  };
}

function digitalEvidence(input: Form1040Input): boolean {
  if (input.reportableDigitalAssetActivity || (input.digitalAssetIncomeCents ?? 0) > 0) return true;
  const prefix = String(input.taxYear) + '-';
  return input.forms1099B?.some((lot) =>
    lot.dateSold.startsWith(prefix) && (lot.digitalAsset === true || lot.statement === '1099-DA')) ?? false;
}

function digitalDecision(evidence: boolean, review?: PersonalHeader['digitalAssets']) {
  if (evidence && review === 'no') {
    return { digitalAssetsYes: false, digitalAssetsNo: false, digitalAssetNote: 'Review required. The saved No conflicts with recorded activity. Check Brokerage and digital assets, then update Identity.' };
  }
  if (review) return { digitalAssetsYes: review === 'yes', digitalAssetsNo: review === 'no', digitalAssetNote: 'Answer entered on Identity.' };
  if (evidence) return { digitalAssetsYes: true, digitalAssetsNo: false, digitalAssetNote: 'Yes from recorded activity. Confirm on Identity.' };
  return { digitalAssetsYes: false, digitalAssetsNo: false, digitalAssetNote: 'Unanswered. Confirm Yes or No on Identity.' };
}

function dependentRows(input: Form1040Input, list: PersonalHeader['dependents']): ReturnFaceDependent[] {
  if (input.dependents?.length) return input.dependents.map(dependentRow);
  return list.map(({ credit, ssn, ...row }) => ({
    ...row, ssn: formatSsn(ssn), childTaxCredit: credit === 'child', otherDependentCredit: credit === 'other',
  }));
}

function annualBoxes(input: Form1040Input, header?: PersonalHeader) {
  const digitalActivityRecorded = digitalEvidence(input);
  if (!header) return {
    dependents: dependentRows(input, []), digitalActivityRecorded, ...digitalDecision(digitalActivityRecorded),
    presidentialCampaignYou: false, presidentialCampaignSpouse: false,
  };
  const { dependents, ...annual } = header;
  return {
    annual,
    dependents: dependentRows(input, dependents),
    digitalActivityRecorded, ...digitalDecision(digitalActivityRecorded, header.digitalAssets),
    presidentialCampaignYou: header.campaign,
    presidentialCampaignSpouse: input.filingStatus === 'mfj' && header.spouseCampaign,
  };
}

/** Build the Form 1040 return-face identity from the current-year input. */
export function buildReturnFace(input: Form1040Input): ReturnFace {
  return {
    taxYear: input.taxYear,
    seniorCutoff: seniorCutoffYear(input.taxYear),
    standardDeductions: getFederalTaxPack(input.taxYear).standardDeduction,
    filingStatus: input.filingStatus,
    taxpayer: personFromIdentity(input.taxpayer, input.taxYear),
    spouse: input.spouse === undefined ? null : personFromIdentity(input.spouse, input.taxYear),
    dependentCreditsPending: pendingDependentCredits(input),
    ...annualBoxes(input, input.personalHeader?.taxYear === input.taxYear ? input.personalHeader : undefined),
    claimedAsDependent: false,
    spouseClaimedAsDependent: false,
    paidPreparer: preparerFromInput(input),
  };
}
