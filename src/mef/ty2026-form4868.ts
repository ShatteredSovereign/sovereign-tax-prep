/**
 * Shared TY 2026 IRS MeF validation helpers, Form 4868 Extension (2026v4.0) generator,
 * and serialized MeF XML preflight string validator.
 */
import { createHash } from 'node:crypto';
import type { TaxpayerIdentity } from '../federal/types.ts';
import { buildFilingSecurityNode, isValidSystemTimestamp, validateFilingSecurity } from './filing-security.ts';
import { isValidSsn } from './generator.ts';
import { buildIrsSubmissionManifestXml, deriveNameControl, validateIrsManifest } from './manifest.ts';
import { buildMefSubmissionZip } from './package-zip.ts';
import { IRS_MEF_NAMESPACE, resolveTy2026ReturnVersion } from './schema-version.ts';
import { buildForm4868ReturnDataDocs } from './ty2026-forms.ts';
import type { Form4868PaymentInput, Ty2026Form4868MefInput, Ty2026MefSubmissionResult } from './ty2026-types.ts';
import type { MefSoftwareConfig, MefValidationIssue } from './types.ts';
import { containsUnsafeXmlCharacters, serializeXmlDocument, xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';

const TAX_YEAR_2026 = 2026 as const;
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const BANK_ACCT_RE = /^[A-Za-z0-9-]{4,17}$/;
const ABA_WEIGHTS: readonly number[] = [3, 7, 1, 3, 7, 1, 3, 7, 1];
const MIN_PHONE_DIGITS = 10;
const ASCII_ZERO = 48;
const CHECKSUM_MOD = 10;

/** Strip all non-digit characters from a TIN/phone string. */
export function digitsOnly(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[^0-9]/g, '');
}

/** Validate a 9-digit US ABA Routing Transit Number including standard weighted checksum. */
export function isValidAbaRoutingNumber(rtn: string): boolean {
  if (!/^[0-9]{9}$/.test(rtn)) return false;
  let sum = 0;
  for (let i = 0; i < ABA_WEIGHTS.length; i += 1) {
    sum += (rtn.charCodeAt(i) - ASCII_ZERO) * (ABA_WEIGHTS[i] ?? 0);
  }
  return sum % CHECKSUM_MOD === 0;
}

/** Check IRS Pub 1436 ATS SSN rule (R0000-129-01 / R0000-130-01): 4th and 5th digits must be "00". */
export function isAtsTestSsn(ssn: unknown): boolean {
  const d = digitsOnly(ssn);
  return isValidSsn(d) && d.slice(3, 5) === '00';
}

/** Validate IRS SoftwareId, EFIN, and ETIN formats. */
export function validateSoftwareConfig(software: MefSoftwareConfig, issues: MefValidationIssue[]): void {
  if (!/^[0-9]{8}$/.test(software.softwareId)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-001', field: 'software.softwareId', message: 'SoftwareId must be 8 digits.' });
  }
  if (!/^[0-9]{6}$/.test(software.efin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-002', field: 'software.efin', message: 'EFIN must be 6 digits.' });
  }
  if (!/^[0-9]{5}$/.test(software.etin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-003', field: 'software.etin', message: 'ETIN must be 5 digits.' });
  }
}

function taxpayerSsn(tp: unknown): unknown {
  if (tp === null || tp === undefined || typeof tp !== 'object') return undefined;
  return (tp as { readonly ssn?: unknown }).ssn;
}

function taxpayerTextField(tp: unknown, key: string): string {
  if (tp === null || tp === undefined || typeof tp !== 'object') return '';
  const value = (tp as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

function validateTaxpayerSsn(tp: unknown, prefix: string, mode: 'ATS' | 'PRODUCTION', issues: MefValidationIssue[]): void {
  const ssn = taxpayerSsn(tp);
  if (!isValidSsn(ssn)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-SSN-001', field: `${prefix}.ssn`, message: `${prefix}.ssn is required and must be a valid 9-digit SSN.` });
    return;
  }
  if (mode === 'ATS' && !isAtsTestSsn(ssn)) {
    issues.push({
      severity: 'error',
      ruleCode: 'R0000-129-01',
      field: `${prefix}.ssn`,
      message: 'ATS mode requires IRS test SSNs with "00" as the 4th and 5th digits (Pub 1436).',
    });
  }
}

/** Validate taxpayer identity block including ATS test SSN rule and XML safety. */
export function validateTaxpayerBlock(
  tp: TaxpayerIdentity,
  prefix: string,
  mode: 'ATS' | 'PRODUCTION',
  issues: MefValidationIssue[],
): void {
  validateTaxpayerSsn(tp, prefix, mode, issues);
  for (const name of ['firstName', 'lastName', 'streetAddress', 'city'] as const) {
    const val = taxpayerTextField(tp, name);
    if (val.trim().length === 0 || containsUnsafeXmlCharacters(val)) {
      issues.push({ severity: 'error', ruleCode: 'MEF-TXT-002', field: `${prefix}.${name}`, message: `Invalid or unsafe XML characters in ${prefix}.${name}.` });
    }
  }
}

/** Validate ABA routing transit number and bank account number. */
export function validateBankRouting(rtn: string, acct: string, fieldPrefix: string, issues: MefValidationIssue[]): void {
  if (!isValidAbaRoutingNumber(rtn)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-BANK-RTN-001', field: `${fieldPrefix}.routingTransitNum`, message: 'RoutingTransitNum failed 9-digit ABA checksum validation.' });
  }
  if (!BANK_ACCT_RE.test(acct)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-BANK-ACCT-001', field: `${fieldPrefix}.bankAccountNum`, message: 'BankAccountNum must be 4–17 alphanumeric/hyphen characters.' });
  }
}

/** Build the ReturnHeader Filer XML node. */
export function buildFilerNode(primary: TaxpayerIdentity, spouse?: TaxpayerIdentity): XmlNode {
  const fullName = spouse
    ? `${primary.firstName} & ${spouse.firstName} ${primary.lastName}`
    : `${primary.firstName} ${primary.lastName}`;
  return {
    tag: 'Filer',
    children: [
      xmlEl('PrimarySSN', digitsOnly(primary.ssn)),
      spouse ? xmlEl('SpouseSSN', digitsOnly(spouse.ssn)) : null,
      xmlEl('NameLine1Txt', fullName),
      xmlEl('PrimaryNameControlTxt', deriveNameControl(primary.lastName)),
      spouse ? xmlEl('SpouseNameControlTxt', deriveNameControl(spouse.lastName)) : null,
      xmlGroup('USAddress', [
        xmlEl('AddressLine1Txt', primary.streetAddress),
        xmlEl('CityNm', primary.city),
        xmlEl('StateAbbreviationCd', primary.state.toUpperCase()),
        xmlEl('ZIPCd', primary.zip),
      ]),
    ].filter((c): c is XmlNode => c !== null),
  };
}

function validate4868Payment(payment: Form4868PaymentInput | undefined, issues: MefValidationIssue[]): void {
  if (!payment) return;
  validateBankRouting(payment.routingTransitNum, payment.bankAccountNum, 'payment', issues);
  if (!DATE_RE.test(payment.requestedPaymentDt)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-4868-DT-001', field: 'payment.requestedPaymentDt', message: 'RequestedPaymentDt must be YYYY-MM-DD.' });
  }
  if (digitsOnly(payment.taxpayerDaytimePhoneNum).length < MIN_PHONE_DIGITS) {
    issues.push({ severity: 'error', ruleCode: 'MEF-4868-PH-001', field: 'payment.taxpayerDaytimePhoneNum', message: 'TaxpayerDaytimePhoneNum must contain at least 10 digits.' });
  }
}

function build4868HeaderNode(input: Ty2026Form4868MefInput): XmlNode {
  return {
    tag: 'ReturnHeader',
    attrs: { binaryAttachmentCnt: 0 },
    children: [
      xmlEl('ReturnTs', input.returnTimestamp),
      xmlEl('TaxYr', TAX_YEAR_2026),
      xmlEl('TaxPeriodBeginDt', '2026-01-01'),
      xmlEl('TaxPeriodEndDt', '2026-12-31'),
      xmlEl('SoftwareId', input.software.softwareId),
      xmlEl('SoftwareVersionNum', input.software.softwareVersion),
      xmlGroup('OriginatorGrp', [xmlEl('EFIN', input.software.efin), xmlEl('OriginatorTypeCd', input.originatorType)]),
      xmlEl('ReturnTypeCd', '4868'),
      buildFilerNode(input.primaryTaxpayer, input.spouse),
      buildFilingSecurityNode(input.filingSecurity),
    ].filter((c): c is XmlNode => c !== null),
  };
}

function invalid4868Result(submissionId: string, returnVersion: string, issues: MefValidationIssue[]): Ty2026MefSubmissionResult {
  return {
    valid: false, submissionId, formFamily: '4868', returnVersion, taxYear: TAX_YEAR_2026,
    documentCount: 0, binaryAttachmentCount: 0, manifestXml: '', submissionXml: '', submissionSha256: '', issues,
  };
}

/** Generate, preflight-validate, and ZIP-package a TY 2026 IRS Form 4868 Extension MeF submission (2026v4.0). */
export function generateTy2026Form4868Mef(input: Ty2026Form4868MefInput): Ty2026MefSubmissionResult {
  const returnVersion = resolveTy2026ReturnVersion('4868');
  const issues: MefValidationIssue[] = [];
  const manifestInput = {
    submissionId: input.submissionId, efin: input.software.efin, taxYear: TAX_YEAR_2026,
    federalSubmissionTypeCd: '4868' as const, taxPeriodBeginDt: '2026-01-01', taxPeriodEndDt: '2026-12-31',
    primarySsn: input.primaryTaxpayer.ssn,
  };
  validateIrsManifest(manifestInput, issues);
  validateSoftwareConfig(input.software, issues);
  validateFilingSecurity(input.filingSecurity, issues);
  if (!isValidSystemTimestamp(input.returnTimestamp)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-HDR-TS-001', field: 'returnTimestamp', message: 'ReturnTs must be ISO-8601 with explicit timezone offset.' });
  }
  validateTaxpayerBlock(input.primaryTaxpayer, 'primaryTaxpayer', input.software.mode, issues);
  if (input.spouse) validateTaxpayerBlock(input.spouse, 'spouse', input.software.mode, issues);
  validate4868Payment(input.payment, issues);
  if (issues.some((i) => i.severity === 'error')) return invalid4868Result(input.submissionId, returnVersion, issues);

  const docs = buildForm4868ReturnDataDocs(input);
  const root: XmlNode = {
    tag: 'Return',
    attrs: { xmlns: IRS_MEF_NAMESPACE, returnVersion },
    children: [build4868HeaderNode(input), { tag: 'ReturnData', attrs: { documentCnt: docs.length }, children: docs }],
  };
  const manifestXml = buildIrsSubmissionManifestXml(manifestInput);
  const submissionXml = serializeXmlDocument(root);
  const submissionSha256 = createHash('sha256').update(submissionXml, 'utf8').digest('hex');
  const zipPackage = buildMefSubmissionZip({ submissionId: input.submissionId, manifestXml, submissionXml });
  return {
    valid: true, submissionId: input.submissionId, formFamily: '4868', returnVersion, taxYear: TAX_YEAR_2026,
    documentCount: docs.length, binaryAttachmentCount: 0, manifestXml, submissionXml, submissionSha256, zipPackage, issues,
  };
}

/** Preflight-validate a serialized TY 2026 IRS MeF submission XML string (declaration, version, documentCnt, XXE). */
export function validateTy2026MefXmlString(xml: string): { valid: boolean; issues: readonly MefValidationIssue[] } {
  const issues: MefValidationIssue[] = [];
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    issues.push({ severity: 'error', ruleCode: 'MEF-XML-DECL', field: 'xml', message: 'XML must begin at byte 0 with <?xml version="1.0" encoding="UTF-8"?>.' });
  }
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-XML-XXE', field: 'xml', message: 'XML must not contain DOCTYPE or ENTITY declarations.' });
  }
  const docCntMatch = /<ReturnData\s+documentCnt="([0-9]+)">/.exec(xml);
  const docIdMatches = xml.match(/documentId="[^"]+"/g) ?? [];
  if (!docCntMatch) {
    issues.push({ severity: 'error', ruleCode: 'MEF-DOC-CNT-001', field: 'ReturnData', message: 'Missing <ReturnData documentCnt="..."> attribute.' });
  } else if (Number(docCntMatch[1]) !== docIdMatches.length) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-DOC-CNT-002',
      field: 'ReturnData.documentCnt',
      message: `documentCnt (${docCntMatch[1]}) does not match actual documentId count (${docIdMatches.length}).`,
    });
  }
  return { valid: issues.every((i) => i.severity !== 'error'), issues };
}
