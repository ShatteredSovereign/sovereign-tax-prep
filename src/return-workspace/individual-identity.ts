/** Atomic Form 1040 identity edits. No identifier, name or address is copied into audit text. */
import { fail } from '../core/errors.ts';
import { digitsOnly, isCalendarDate, isFilingStatus, isUsStateCode, isValidSsn } from '../core/identity.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { PersonalDependent, PersonalHeader, PersonalMailing } from '../federal/personal-header.ts';
import type { TaxpayerIdentity } from '../federal/types.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { ReturnWorkspace } from './types.ts';

type Fields = Record<string, unknown>;
const MAX_FIELD_LENGTH = 160;
const MAX_DEPENDENTS = 100;
const NEW_HEADER_YEAR = 2025;
const AUTHORIZATION_YEAR = 2026;

function record(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_INPUT', 'Review the identity workpaper.');
  return value as Fields;
}

function text(fields: Fields, key: string): string {
  const value = Object.hasOwn(fields, key) ? fields[key] : undefined;
  if (typeof value !== 'string' || value.length > MAX_FIELD_LENGTH || /[\p{Cc}\p{Cf}]/u.test(value)) {
    fail('INVALID_INPUT', 'Complete the identity fields with plain text of up to 160 characters.');
  }
  return sanitizeText(value);
}

function flag(fields: Fields, key: string): boolean {
  const value = Object.hasOwn(fields, key) ? fields[key] : undefined;
  if (typeof value !== 'boolean') fail('INVALID_INPUT', 'Check the identity workpaper selections.');
  return value;
}

function answer(fields: Fields, key: string) {
  const value = text(fields, key);
  if (value === 'yes' || value === 'no' || value === '') return value;
  fail('INVALID_INPUT', 'Select Yes, No or Awaiting answer.');
}

function deathDate(fields: Fields, key: string, year: number) {
  const date = text(fields, key);
  if (date && (!isCalendarDate(date) || date < String(year) + '-01-01')) {
    fail('INVALID_INPUT', 'Check the date of death. Enter an actual date in or after the return year.');
  }
  return date;
}

function dependent(value: unknown, year: number): PersonalDependent {
  const fields = record(value);
  const credit = text(fields, 'credit');
  if (credit !== '' && credit !== 'child' && credit !== 'other' && credit !== 'none') {
    fail('INVALID_INPUT', 'Review the dependent credit selection.');
  }
  const row = {
    firstName: text(fields, 'firstName'), lastName: text(fields, 'lastName'),
    ssn: text(fields, 'ssn'), relationship: text(fields, 'relationship'),
    livedWith: flag(fields, 'livedWith'), inUS: flag(fields, 'inUS'),
    student: flag(fields, 'student'), disabled: flag(fields, 'disabled'),
  };
  checkDependent(row, year);
  return { ...row, credit };
}

function checkDependent(row: Omit<PersonalDependent, 'credit'>, year: number): void {
  if (![row.firstName, row.lastName, row.relationship].every(Boolean)) {
    fail('INVALID_INPUT', 'Complete the name and relationship for each dependent or remove the unused row.');
  }
  if (row.inUS && !row.livedWith) fail('INVALID_INPUT', 'Check the dependent’s time living with you before selecting “And in the U.S.”');
  if (year < NEW_HEADER_YEAR && [row.livedWith, row.inUS, row.student, row.disabled].some(Boolean)) {
    fail('INVALID_INPUT', 'Review the dependent fields for this tax year.');
  }
}

function dependents(fields: Fields, year: number) {
  const rows = fields['dependents'];
  if (!Object.hasOwn(fields, 'dependents') || !Array.isArray(rows) || rows.length > MAX_DEPENDENTS) {
    fail('INVALID_INPUT', 'Review the list of dependents. Identity supports up to 100 rows.');
  }
  return Array.from(rows, row => dependent(row, year));
}

function annualFlags(fields: Fields, year: number) {
  const shared = {
    homeUS: flag(fields, 'homeUS'), separated: flag(fields, 'separated'),
    lateElection: flag(fields, 'lateElection'), combatZone: text(fields, 'combatZone'),
    deceased: deathDate(fields, 'deceased', year), spouseDeceased: deathDate(fields, 'spouseDeceased', year),
    other: text(fields, 'other'),
  };
  if (year < NEW_HEADER_YEAR && Object.values(shared).some(Boolean)) fail('INVALID_INPUT', 'Check this year’s filing boxes.');
  const authorized = answer(fields, 'authorized');
  const spouseAuthorized = answer(fields, 'spouseAuthorized');
  if (year < AUTHORIZATION_YEAR && (authorized || spouseAuthorized)) fail('INVALID_INPUT', 'Check the authorization year.');
  return { ...shared, authorized, spouseAuthorized } as const;
}

function checkStatus(header: PersonalHeader): void {
  const status = header.reviewedStatus;
  if (header.separated && !['mfs', 'hoh'].includes(status)) fail('INVALID_INPUT', 'Separation applies to separate or head of household returns only.');
  if (header.childName && !['hoh', 'qss'].includes(status)) fail('INVALID_INPUT', 'Review the qualifying child name for this filing status.');
  const joint = [header.spouseCampaign, header.spouseAuthorized, header.spouseDeceased, header.residentSpouse].some(Boolean);
  if (joint && status !== 'mfj') fail('INVALID_INPUT', 'Review joint-return elections and spouse answers for this filing status.');
}

function annualHeader(fields: Fields, taxYear: number, reviewedStatus: FilingStatus): PersonalHeader {
  if (fields['taxYear'] !== taxYear) fail('INVALID_INPUT', 'The identity workpaper belongs to a different year.');
  const header: PersonalHeader = {
    ...annualFlags(fields, taxYear), taxYear, reviewedStatus,
    digitalAssets: answer(fields, 'digitalAssets'), campaign: flag(fields, 'campaign'), spouseCampaign: flag(fields, 'spouseCampaign'),
    childName: text(fields, 'childName'), residentSpouse: text(fields, 'residentSpouse'),
    dependents: dependents(fields, taxYear),
  };
  checkStatus(header);
  return header;
}

function extraAddress(fields: Fields): PersonalMailing | undefined {
  const address = {
    apartment: text(fields, 'apartment'), country: text(fields, 'country'),
    province: text(fields, 'province'), postalCode: text(fields, 'postalCode'),
  };
  if ((address.province || address.postalCode) && !address.country) fail('INVALID_INPUT', 'Enter the foreign country with the foreign address.');
  return Object.values(address).some(Boolean) ? address : undefined;
}

function taxpayerEdit(body: Fields, old: TaxpayerIdentity, details?: Fields): TaxpayerIdentity {
  const value = (key: string) => text(body, 'individual.taxpayer.' + key);
  const state = value('state').toUpperCase();
  const zip = value('zip');
  const mailing = details ? extraAddress(details) : old.mailing;
  checkAddress(state, zip, mailing);
  return {
    ...old, firstName: value('firstName'), lastName: value('lastName'), ssn: value('ssn'),
    streetAddress: value('streetAddress'), city: value('city'), state, zip, mailing,
  };
}

function checkAddress(state: string, zip: string, mailing?: PersonalMailing) {
  if (mailing?.country && [state, zip].some(Boolean)) fail('INVALID_INPUT', 'Use the foreign address fields instead of U.S. state and ZIP.');
  if (state && !isUsStateCode(state)) fail('INVALID_INPUT', 'Enter a two-letter state or DC abbreviation.');
  if (zip && !/^\d{5}(?:-?\d{4})?$/.test(zip)) fail('INVALID_INPUT', 'Enter a five-digit ZIP or ZIP+4.');
}

function spouseEdit(fields: Fields, old: TaxpayerIdentity | undefined, status: FilingStatus) {
  const firstName = text(fields, 'spouseFirst');
  const lastName = text(fields, 'spouseLast');
  const ssn = text(fields, 'spouseSsn');
  if (![firstName, lastName, ssn].some(Boolean)) {
    if (old && !flag(fields, 'removeSpouse')) fail('INVALID_INPUT', 'Confirm removal of the saved spouse record.');
    return undefined;
  }
  if (flag(fields, 'removeSpouse')) fail('INVALID_INPUT', 'Clear the spouse name and number to remove the spouse record.');
  if (!['mfj', 'mfs'].includes(status)) fail('INVALID_INPUT', 'Review the spouse name and SSN for this filing status.');
  return { dob: '', streetAddress: '', city: '', state: '', zip: '', ...old, firstName, lastName, ssn };
}

function checkIdentifiers(taxpayer: string, spouse = '', dependents: readonly PersonalDependent[] = []): void {
  const numbers = [taxpayer, spouse, ...dependents.map(row => row.ssn)];
  const seen = new Set<string>();
  for (const ssn of numbers) {
    if (ssn === '') continue;
    if (!/^(?:\d{9}|\d{3}-\d{2}-\d{4})$/.test(ssn) || !isValidSsn(ssn)) {
      fail('INVALID_INPUT', 'Enter a valid SSN or leave it blank for review. Other taxpayer identification numbers are unsupported.');
    }
    const normalized = digitsOnly(ssn);
    if (seen.has(normalized)) fail('INVALID_INPUT', 'An SSN appears more than once on this return.');
    seen.add(normalized);
  }
}

function reviewedHeader(ws: ReturnWorkspace, status: FilingStatus, details?: Fields): PersonalHeader | undefined {
  if (details) return annualHeader(details, ws.taxYear, status);
  const old = ws.individual.personalHeader;
  if (old && old.reviewedStatus !== status) fail('INVALID_INPUT', 'Review the annual answers when changing filing status.');
  return old;
}

/** Keep older flat edits working without clearing any new fields. New screens send a complete annual list. */
export function saveIndividualIdentity(ws: ReturnWorkspace, body: Fields): ReturnWorkspace {
  if (ws.form !== '1040') fail('INVALID_INPUT', 'Open a Form 1040 return to edit this identity.');
  const status = text(body, 'individual.filingStatus');
  if (!isFilingStatus(status)) fail('INVALID_INPUT', 'Choose the filing status for this year.');
  const filingStatus = status as FilingStatus;
  const details = Object.hasOwn(body, 'details') ? record(body['details']) : undefined;
  const taxpayer = taxpayerEdit(body, ws.individual.taxpayer, details);
  const spouse = details ? spouseEdit(details, ws.individual.spouse, filingStatus) : ws.individual.spouse;
  const personalHeader = reviewedHeader(ws, filingStatus, details);
  checkIdentifiers(taxpayer.ssn, spouse?.ssn, personalHeader?.dependents);
  return {
    ...ws, individual: { ...ws.individual, filingStatus, taxpayer, spouse, personalHeader },
    audit: [...ws.audit, { actor: 'preparer', at: new Date().toISOString(), action: 'edit', detail: 'Form 1040 identity' }],
  };
}
