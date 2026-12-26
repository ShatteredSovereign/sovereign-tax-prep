/**
 * Full TY 2026 IRS MeF Form 1040 (2026v5.0 / 2026v5.1) and Form 4868 (2026v4.0)
 * XML Generator, Local Preflight Business-Rule Validator, and Submission ZIP Packager.
 * Zero network calls, zero live filing, deterministic byte-for-byte output.
 */
import { createHash } from 'node:crypto';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input, TaxpayerIdentity } from '../federal/types.ts';
import { buildFilingSecurityNode, isValidSystemTimestamp, validateFilingSecurity } from './filing-security.ts';
import { isValidEin, isValidPin5, isValidPtin, isValidSsn } from './generator.ts';
import { buildIrsSubmissionManifestXml, deriveNameControl, validateIrsManifest } from './manifest.ts';
import { buildMefSubmissionZip } from './package-zip.ts';
import { IRS_MEF_NAMESPACE, resolveTy2026ReturnVersion } from './schema-version.ts';
import { buildForm1040ReturnDataDocs, buildForm4868ReturnDataDocs } from './ty2026-forms.ts';
import type {
  Form4868PaymentInput,
  Ty2026Form1040MefInput,
  Ty2026Form4868MefInput,
  Ty2026MefSubmissionResult,
} from './ty2026-types.ts';
import type { MefSoftwareConfig, MefValidationIssue } from './types.ts';
import { containsUnsafeXmlCharacters, serializeXmlDocument, xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';

const TAX_YEAR_2026 = 2026 as const;
const IP_PIN_RE = /^[0-9]{6}$/;
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const BANK_ACCT_RE = /^[A-Za-z0-9-]{4,17}$/;

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

const ABA_WEIGHTS: readonly number[] = [3, 7, 1, 3, 7, 1, 3, 7, 1];

/** Validate a 9-digit US ABA Routing Transit Number including standard weighted checksum. */
export function isValidAbaRoutingNumber(rtn: string): boolean {
  if (!/^[0-9]{9}$/.test(rtn)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += (rtn.charCodeAt(i) - 48) * (ABA_WEIGHTS[i] ?? 0);
  }
  return sum % 10 === 0;
}

/** Check IRS Pub 1436 ATS SSN rule (R0000-129-01 / R0000-130-01): 4th and 5th digits must be "00". */
export function isAtsTestSsn(ssn: string): boolean {
  const d = digitsOnly(ssn);
  return isValidSsn(d) && d.slice(3, 5) === '00';
}

function validateSoftwareConfig(software: MefSoftwareConfig, issues: MefValidationIssue[]): void {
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

function validateTaxpayerBlock(
  tp: TaxpayerIdentity,
  prefix: string,
  mode: 'ATS' | 'PRODUCTION',
  issues: MefValidationIssue[],
): void {
  if (!isValidSsn(tp.ssn)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-SSN-001', field: `${prefix}.ssn`, message: 'Invalid 9-digit SSN.' });
  } else if (mode === 'ATS' && !isAtsTestSsn(tp.ssn)) {
    issues.push({
      severity: 'error',
      ruleCode: 'R0000-129-01',
      field: `${prefix}.ssn`,
      message: 'ATS mode requires IRS test SSNs with "00" as the 4th and 5th digits (Pub 1436).',
    });
  }
  for (const [name, val] of [['firstName', tp.firstName], ['lastName', tp.lastName], ['streetAddress', tp.streetAddress], ['city', tp.city]] as const) {
    if (val.trim().length === 0 || containsUnsafeXmlCharacters(val)) {
      issues.push({ severity: 'error', ruleCode: 'MEF-TXT-002', field: `${prefix}.${name}`, message: `Invalid or unsafe XML characters in ${prefix}.${name}.` });
    }
  }
}

function hasValidPreparerCreds(prep: Form1040Input['paidPreparer']): boolean {
  return Boolean(prep && isValidPtin(prep.ptin) && isValidPin5(prep.practitionerPin) && isValidEin(prep.firmEin));
}

function validateSignatureRules(returnInput: Form1040Input, software: MefSoftwareConfig, issues: MefValidationIssue[]): void {
  if (returnInput.filingMode === 'cpa') {
    const prep = returnInput.paidPreparer;
    if (!hasValidPreparerCreds(prep)) {
      issues.push({ severity: 'error', ruleCode: 'MEF-SIG-CPA-001', field: 'paidPreparer', message: 'CPA Practitioner PIN filing requires valid PTIN, Firm EIN, and 5-digit Practitioner PIN.' });
      return;
    }
    if (prep && prep.efin !== software.efin) {
      issues.push({ severity: 'error', ruleCode: 'MEF-SIG-EFIN-001', field: 'paidPreparer.efin', message: 'Paid preparer EFIN must match OriginatorGrp/Manifest EFIN.' });
    }
    return;
  }
  const pin = returnInput.selfSelectPin;
  if (!pin || !isValidPin5(pin.taxpayerPin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-SIG-DIY-001', field: 'selfSelectPin', message: 'Self-Select PIN filing requires a valid 5-digit non-zero taxpayerPin.' });
  }
}

function checkIpPin(pin: string | undefined, ruleCode: string, field: string, issues: MefValidationIssue[]): void {
  if (pin !== undefined && !IP_PIN_RE.test(pin)) {
    issues.push({ severity: 'error', ruleCode, field, message: `${field} must be 6 digits.` });
  }
}

function validateIpPins(input: Ty2026Form1040MefInput, issues: MefValidationIssue[]): void {
  const primaryPin = input.supplemental?.primaryIpPin ?? input.returnInput.selfSelectPin?.identityProtectionPin;
  checkIpPin(primaryPin, 'MEF-IPPIN-001', 'primaryIpPin', issues);
  checkIpPin(input.supplemental?.spouseIpPin, 'MEF-IPPIN-002', 'spouseIpPin', issues);
}

function validateBankRouting(rtn: string, acct: string, fieldPrefix: string, issues: MefValidationIssue[]): void {
  if (!isValidAbaRoutingNumber(rtn)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-BANK-RTN-001', field: `${fieldPrefix}.routingTransitNum`, message: 'RoutingTransitNum failed 9-digit ABA checksum validation.' });
  }
  if (!BANK_ACCT_RE.test(acct)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-BANK-ACCT-001', field: `${fieldPrefix}.bankAccountNum`, message: 'BankAccountNum must be 4–17 alphanumeric/hyphen characters.' });
  }
}

function validate1040Supplemental(input: Ty2026Form1040MefInput, issues: MefValidationIssue[]): void {
  validateIpPins(input, issues);
  for (const [idx, alloc] of (input.supplemental?.form8888 ?? []).entries()) {
    validateBankRouting(alloc.routingTransitNum, alloc.bankAccountNum, `form8888[${idx}]`, issues);
  }
  const f1062 = input.supplemental?.form1062;
  if (f1062?.mode === 'pdf-attachment' && !f1062.pdfFileName) {
    issues.push({ severity: 'error', ruleCode: 'MEF-1062-001', field: 'supplemental.form1062', message: 'Form 1062 pdf-attachment mode requires pdfFileName.' });
  }
}

function buildFilerNode(primary: TaxpayerIdentity, spouse?: TaxpayerIdentity): XmlNode {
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

function buildSelfSelectGroup(selfPin: Form1040Input['selfSelectPin']): XmlNode | null {
  if (!selfPin) return null;
  return xmlGroup('SelfSelectPINGrp', [
    xmlEl('PrimaryBirthDt', selfPin.taxpayerDob),
    xmlEl('SpouseBirthDt', selfPin.spouseDob),
    xmlEl('PrimaryPriorYearPIN', selfPin.priorYearPin),
  ]);
}

function resolvePrimaryIpPin(input: Ty2026Form1040MefInput): string | undefined {
  return input.supplemental?.primaryIpPin ?? input.returnInput.selfSelectPin?.identityProtectionPin;
}

function buildSignatureHeaderNodes(input: Ty2026Form1040MefInput): (XmlNode | null)[] {
  const r = input.returnInput;
  const prep = r.filingMode === 'cpa' ? r.paidPreparer : undefined;
  const selfPin = prep ? undefined : r.selfSelectPin;
  const primaryIpPin = resolvePrimaryIpPin(input);
  const pinMeta = prep
    ? { typeCd: 'Practitioner', jurat: 'Practitioner PIN', enteredBy: 'ERO', sigPin: prep.practitionerPin }
    : { typeCd: 'Self-Select On-Line', jurat: 'Self-Select PIN By Taxpayer', enteredBy: undefined, sigPin: selfPin?.taxpayerPin };
  return [
    buildSelfSelectGroup(selfPin),
    xmlEl('IdentityProtectionPIN', primaryIpPin),
    xmlEl('SpouseIdentityProtectionPIN', input.supplemental?.spouseIpPin),
    xmlEl('PINTypeCd', pinMeta.typeCd),
    xmlEl('JuratDisclosureCd', pinMeta.jurat),
    xmlEl('PINEnteredByCd', pinMeta.enteredBy),
    xmlEl('PrimarySignaturePIN', pinMeta.sigPin),
    xmlEl('PrimarySignatureDt', input.signatureDate),
  ];
}

function buildPreparerHeaderNode(prep: Form1040Input['paidPreparer'], filingMode: Form1040Input['filingMode']): XmlNode | null {
  if (filingMode !== 'cpa' || !prep) return null;
  return xmlGroup('PaidPreparerInformationGrp', [
    xmlEl('PreparerPersonNm', prep.preparerName),
    xmlEl('PTIN', prep.ptin.toUpperCase()),
    xmlEl('PreparerFirmEIN', digitsOnly(prep.firmEin)),
    xmlGroup('PreparerFirmName', [xmlEl('BusinessNameLine1Txt', prep.firmName)]),
  ]);
}

function build1040HeaderNode(input: Ty2026Form1040MefInput, binaryAttachmentCnt: number): XmlNode {
  const r = input.returnInput;
  const prep = r.filingMode === 'cpa' ? r.paidPreparer : undefined;
  return {
    tag: 'ReturnHeader',
    attrs: { binaryAttachmentCnt },
    children: [
      xmlEl('ReturnTs', input.returnTimestamp),
      xmlEl('TaxYr', TAX_YEAR_2026),
      xmlEl('TaxPeriodBeginDt', '2026-01-01'),
      xmlEl('TaxPeriodEndDt', '2026-12-31'),
      xmlEl('SoftwareId', input.software.softwareId),
      xmlEl('SoftwareVersionNum', input.software.softwareVersion),
      xmlGroup('OriginatorGrp', [
        xmlEl('EFIN', input.software.efin),
        xmlEl('OriginatorTypeCd', input.originatorType),
        prep ? xmlGroup('PractitionerPINGrp', [xmlEl('EFIN', prep.efin), xmlEl('PIN', prep.practitionerPin)]) : null,
      ]),
      ...buildSignatureHeaderNodes(input),
      xmlEl('ReturnTypeCd', '1040'),
      buildFilerNode(r.taxpayer, r.spouse),
      buildPreparerHeaderNode(r.paidPreparer, r.filingMode),
      buildFilingSecurityNode(input.filingSecurity),
    ].filter((c): c is XmlNode => c !== null),
  };
}

/** Generate, preflight-validate, and ZIP-package a TY 2026 IRS Form 1040 MeF submission (2026v5.0 / 2026v5.1). */
export function generateTy2026Form1040Mef(input: Ty2026Form1040MefInput): Ty2026MefSubmissionResult {
  const returnVersion = resolveTy2026ReturnVersion('1040', input.schemaVersion);
  const issues: MefValidationIssue[] = [];
  const manifestInput = {
    submissionId: input.submissionId,
    efin: input.software.efin,
    taxYear: TAX_YEAR_2026,
    federalSubmissionTypeCd: '1040' as const,
    taxPeriodBeginDt: '2026-01-01',
    taxPeriodEndDt: '2026-12-31',
    primarySsn: input.returnInput.taxpayer.ssn,
  };
  validateIrsManifest(manifestInput, issues);
  validateSoftwareConfig(input.software, issues);
  validateFilingSecurity(input.filingSecurity, issues);
  if (!isValidSystemTimestamp(input.returnTimestamp)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-HDR-TS-001', field: 'returnTimestamp', message: 'ReturnTs must be ISO-8601 with explicit timezone offset.' });
  }
  if (!DATE_RE.test(input.signatureDate)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-HDR-DT-001', field: 'signatureDate', message: 'signatureDate must be YYYY-MM-DD.' });
  }
  validateTaxpayerBlock(input.returnInput.taxpayer, 'primaryTaxpayer', input.software.mode, issues);
  if (input.returnInput.spouse) {
    validateTaxpayerBlock(input.returnInput.spouse, 'spouse', input.software.mode, issues);
  }
  validateSignatureRules(input.returnInput, input.software, issues);
  validate1040Supplemental(input, issues);

  const valid = issues.every((i) => i.severity !== 'error');
  const attachments = input.attachments ?? [];
  if (!valid) {
    return {
      valid: false,
      submissionId: input.submissionId,
      formFamily: '1040',
      returnVersion,
      taxYear: TAX_YEAR_2026,
      documentCount: 0,
      binaryAttachmentCount: attachments.length,
      manifestXml: '',
      submissionXml: '',
      submissionSha256: '',
      issues,
    };
  }

  const computed = input.returnResult ?? computeForm1040(input.returnInput);
  const docs = buildForm1040ReturnDataDocs(input.returnInput, computed, input.supplemental);
  const root: XmlNode = {
    tag: 'Return',
    attrs: { xmlns: IRS_MEF_NAMESPACE, returnVersion },
    children: [
      build1040HeaderNode(input, attachments.length),
      { tag: 'ReturnData', attrs: { documentCnt: docs.length }, children: docs },
    ],
  };
  const manifestXml = buildIrsSubmissionManifestXml(manifestInput);
  const submissionXml = serializeXmlDocument(root);
  const submissionSha256 = createHash('sha256').update(submissionXml, 'utf8').digest('hex');
  const zipPackage = buildMefSubmissionZip({ submissionId: input.submissionId, manifestXml, submissionXml, attachments });

  return {
    valid: true,
    submissionId: input.submissionId,
    formFamily: '1040',
    returnVersion,
    taxYear: TAX_YEAR_2026,
    documentCount: docs.length,
    binaryAttachmentCount: attachments.length,
    manifestXml,
    submissionXml,
    submissionSha256,
    zipPackage,
    issues,
  };
}

function validate4868Payment(payment: Form4868PaymentInput | undefined, issues: MefValidationIssue[]): void {
  if (!payment) return;
  validateBankRouting(payment.routingTransitNum, payment.bankAccountNum, 'payment', issues);
  if (!DATE_RE.test(payment.requestedPaymentDt)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-4868-DT-001', field: 'payment.requestedPaymentDt', message: 'RequestedPaymentDt must be YYYY-MM-DD.' });
  }
  if (digitsOnly(payment.taxpayerDaytimePhoneNum).length < 10) {
    issues.push({ severity: 'error', ruleCode: 'MEF-4868-PH-001', field: 'payment.taxpayerDaytimePhoneNum', message: 'TaxpayerDaytimePhoneNum must contain at least 10 digits.' });
  }
}

/** Generate, preflight-validate, and ZIP-package a TY 2026 IRS Form 4868 Extension MeF submission (2026v4.0). */
export function generateTy2026Form4868Mef(input: Ty2026Form4868MefInput): Ty2026MefSubmissionResult {
  const returnVersion = resolveTy2026ReturnVersion('4868');
  const issues: MefValidationIssue[] = [];
  const manifestInput = {
    submissionId: input.submissionId,
    efin: input.software.efin,
    taxYear: TAX_YEAR_2026,
    federalSubmissionTypeCd: '4868' as const,
    taxPeriodBeginDt: '2026-01-01',
    taxPeriodEndDt: '2026-12-31',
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

  const valid = issues.every((i) => i.severity !== 'error');
  if (!valid) {
    return {
      valid: false,
      submissionId: input.submissionId,
      formFamily: '4868',
      returnVersion,
      taxYear: TAX_YEAR_2026,
      documentCount: 0,
      binaryAttachmentCount: 0,
      manifestXml: '',
      submissionXml: '',
      submissionSha256: '',
      issues,
    };
  }

  const docs = buildForm4868ReturnDataDocs(input);
  const header: XmlNode = {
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
  const root: XmlNode = {
    tag: 'Return',
    attrs: { xmlns: IRS_MEF_NAMESPACE, returnVersion },
    children: [header, { tag: 'ReturnData', attrs: { documentCnt: docs.length }, children: docs }],
  };
  const manifestXml = buildIrsSubmissionManifestXml(manifestInput);
  const submissionXml = serializeXmlDocument(root);
  const submissionSha256 = createHash('sha256').update(submissionXml, 'utf8').digest('hex');
  const zipPackage = buildMefSubmissionZip({ submissionId: input.submissionId, manifestXml, submissionXml });

  return {
    valid: true,
    submissionId: input.submissionId,
    formFamily: '4868',
    returnVersion,
    taxYear: TAX_YEAR_2026,
    documentCount: docs.length,
    binaryAttachmentCount: 0,
    manifestXml,
    submissionXml,
    submissionSha256,
    zipPackage,
    issues,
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
