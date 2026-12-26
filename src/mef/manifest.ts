/**
 * IRS MeF IRSSubmissionManifest & StateSubmissionManifest XML writers (Pub 4164 / efileAttachments.xsd).
 * Omits empty optional elements per IRS & Louisiana LDR rules.
 */
import { isValidSsn } from './generator.ts';
import { IRS_MEF_NAMESPACE } from './schema-version.ts';
import { parseSubmissionId } from './submission-id.ts';
import type { MefValidationIssue } from './types.ts';
import { containsUnsafeXmlCharacters, serializeXmlDocument, xmlEl, type XmlNode } from './xml-writer.ts';

const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const NAME_CONTROL_RE = /^[A-Z0-9&-]{1,4}$/;
const STATE_TYPE_RE = /^[A-Za-z0-9_-]{2,20}$/;

/** Input for federal IRSSubmissionManifest (manifest/manifest.xml). */
export interface IrsSubmissionManifestInput {
  readonly submissionId: string;
  readonly efin: string;
  readonly taxYear: number;
  readonly federalSubmissionTypeCd: '1040' | '4868';
  readonly taxPeriodBeginDt: string;
  readonly taxPeriodEndDt: string;
  readonly primarySsn: string;
}

/** Input for state StateSubmissionManifest (manifest/manifest.xml). */
export interface StateSubmissionManifestInput {
  readonly submissionId: string;
  readonly efin: string;
  readonly taxYear: number;
  readonly governmentCd: string; // e.g. 'LAST' for Louisiana
  readonly stateSubmissionTyp: string; // e.g. 'LAIT540' or 'LAIT540B'
  readonly submissionCategoryCd: 'IND';
  readonly primarySsn: string;
  readonly primaryNameControlTxt: string;
  readonly spouseSsn?: string;
  readonly spouseNameControlTxt?: string;
  readonly irsSubmissionId?: string;
  readonly stateSchemaVersionNum: string;
}

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

/** Derive the 4-character IRS/state Name Control from a last name (letters/digits/hyphen/ampersand, uppercase). */
export function deriveNameControl(lastName: string): string {
  const cleaned = lastName.toUpperCase().replace(/[^A-Z0-9&-]/g, '');
  return cleaned.slice(0, 4) || 'XXXX';
}

function validateSubmissionAndEfin(
  submissionId: string,
  efin: string,
  taxYear: number,
  issues: MefValidationIssue[],
): void {
  const parsed = parseSubmissionId(submissionId);
  if (!parsed) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-MAN-SUBID-001',
      field: 'submissionId',
      message: 'SubmissionId must be 20 characters: EFIN(6) + ProcessingYear(4) + JulianDay(3) + Sequence(7).',
    });
    return;
  }
  if (parsed.efin !== efin) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-MAN-EFIN-001',
      field: 'efin',
      message: `Manifest EFIN (${efin}) does not match SubmissionId EFIN (${parsed.efin}).`,
    });
  }
  if (parsed.processingYear <= taxYear) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-MAN-YEAR-001',
      field: 'submissionId',
      message: `SubmissionId processing year (${parsed.processingYear}) must be after TaxYr (${taxYear}).`,
    });
  }
}

/** Validate IRSSubmissionManifest fields. */
export function validateIrsManifest(input: IrsSubmissionManifestInput, issues: MefValidationIssue[]): void {
  validateSubmissionAndEfin(input.submissionId, input.efin, input.taxYear, issues);
  if (!DATE_RE.test(input.taxPeriodBeginDt) || !DATE_RE.test(input.taxPeriodEndDt)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-MAN-DT-001', field: 'taxPeriod', message: 'TaxPeriodBeginDt and TaxPeriodEndDt must be YYYY-MM-DD.' });
  }
  if (!isValidSsn(input.primarySsn)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-MAN-TIN-001', field: 'primarySsn', message: 'Manifest TIN must be a valid 9-digit SSN.' });
  }
}

/** Serialize IRSSubmissionManifest XML starting with <?xml version="1.0" encoding="UTF-8"?> at byte 0. */
export function buildIrsSubmissionManifestXml(input: IrsSubmissionManifestInput): string {
  const root: XmlNode = {
    tag: 'IRSSubmissionManifest',
    attrs: { xmlns: IRS_MEF_NAMESPACE },
    children: [
      xmlEl('SubmissionId', input.submissionId),
      xmlEl('EFIN', input.efin),
      xmlEl('TaxYr', input.taxYear),
      xmlEl('GovernmentCd', 'IRS'),
      xmlEl('FederalSubmissionTypeCd', input.federalSubmissionTypeCd),
      xmlEl('TaxPeriodBeginDt', input.taxPeriodBeginDt),
      xmlEl('TaxPeriodEndDt', input.taxPeriodEndDt),
      xmlEl('TIN', digitsOnly(input.primarySsn)),
    ],
  };
  return serializeXmlDocument(root);
}

function validateStateSpouse(input: StateSubmissionManifestInput, issues: MefValidationIssue[]): void {
  if (!input.spouseSsn || input.spouseSsn.trim().length === 0) return;
  if (!isValidSsn(input.spouseSsn)) {
    issues.push({ severity: 'error', ruleCode: 'LA-MAN-SP-001', field: 'spouseSsn', message: 'Invalid SpouseSSN format.' });
  }
  if (!input.spouseNameControlTxt || !NAME_CONTROL_RE.test(input.spouseNameControlTxt)) {
    issues.push({ severity: 'error', ruleCode: 'LA-MAN-SP-002', field: 'spouseNameControlTxt', message: 'SpouseNameControlTxt is required when SpouseSSN is present.' });
  }
}

function validateStateLinkedId(irsSubmissionId: string | undefined, issues: MefValidationIssue[]): void {
  if (!irsSubmissionId || irsSubmissionId.trim().length === 0) return;
  if (!parseSubmissionId(irsSubmissionId)) {
    issues.push({ severity: 'error', ruleCode: 'LA-MAN-LINK-001', field: 'irsSubmissionId', message: 'Linked IRSSubmissionId must be a valid 20-character SubmissionId.' });
  }
}

/** Validate StateSubmissionManifest fields (Louisiana LDR & FTA state schema). */
export function validateStateManifest(input: StateSubmissionManifestInput, issues: MefValidationIssue[]): void {
  validateSubmissionAndEfin(input.submissionId, input.efin, input.taxYear, issues);
  if (!/^[A-Z]{2,6}$/.test(input.governmentCd)) {
    issues.push({ severity: 'error', ruleCode: 'LA-MAN-GOV-001', field: 'governmentCd', message: 'GovernmentCd must be 2–6 uppercase letters (e.g. LAST).' });
  }
  if (!STATE_TYPE_RE.test(input.stateSubmissionTyp)) {
    issues.push({ severity: 'error', ruleCode: 'LA-MAN-TYP-001', field: 'stateSubmissionTyp', message: 'StateSubmissionTyp must be a valid form code.' });
  }
  if (!isValidSsn(input.primarySsn)) {
    issues.push({ severity: 'error', ruleCode: 'LA-MAN-SSN-001', field: 'primarySsn', message: 'PrimarySSN must be a valid 9-digit SSN.' });
  }
  if (!NAME_CONTROL_RE.test(input.primaryNameControlTxt) || containsUnsafeXmlCharacters(input.primaryNameControlTxt)) {
    issues.push({ severity: 'error', ruleCode: 'LA-MAN-NC-001', field: 'primaryNameControlTxt', message: 'PrimaryNameControlTxt must be 1–4 uppercase alphanumeric characters.' });
  }
  validateStateSpouse(input, issues);
  validateStateLinkedId(input.irsSubmissionId, issues);
}

/** Serialize StateSubmissionManifest XML, omitting all empty optional elements. */
export function buildStateSubmissionManifestXml(input: StateSubmissionManifestInput): string {
  const hasSpouse = Boolean(input.spouseSsn && input.spouseSsn.trim().length > 0);
  const root: XmlNode = {
    tag: 'StateSubmissionManifest',
    attrs: { xmlns: IRS_MEF_NAMESPACE },
    children: [
      xmlEl('SubmissionId', input.submissionId),
      xmlEl('EFIN', input.efin),
      xmlEl('TaxYr', input.taxYear),
      xmlEl('GovernmentCd', input.governmentCd),
      xmlEl('StateSubmissionTyp', input.stateSubmissionTyp),
      xmlEl('SubmissionCategoryCd', input.submissionCategoryCd),
      xmlEl('PrimarySSN', digitsOnly(input.primarySsn)),
      xmlEl('PrimaryNameControlTxt', input.primaryNameControlTxt),
      hasSpouse ? xmlEl('SpouseSSN', digitsOnly(input.spouseSsn ?? '')) : null,
      hasSpouse ? xmlEl('SpouseNameControlTxt', input.spouseNameControlTxt) : null,
      xmlEl('IRSSubmissionId', input.irsSubmissionId),
      xmlEl('StateSchemaVersionNum', input.stateSchemaVersionNum),
    ],
  };
  return serializeXmlDocument(root);
}
