/**
 * Full TY 2026 IRS MeF Form 1040 (2026v5.0 / 2026v5.1) XML Generator & Preflight Validator.
 * Re-exports Form 4868 (2026v4.0) and XML string validator from ty2026-form4868.ts.
 */
import { createHash } from 'node:crypto';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input } from '../federal/types.ts';
import { isValidEin, isValidPin5, isValidPtin } from './generator.ts';
import {
  IRS_MEF_NAMESPACE, buildFilingSecurityNode, buildIrsSubmissionManifestXml, buildMefSubmissionZip,
  digitsOnly, isValidSystemTimestamp, resolveTy2026ReturnVersion, serializeXmlDocument,
  validateFilingSecurity, validateIrsManifest, validateTaxpayerBlock, xmlEl, xmlGroup,
  type MefSoftwareConfig, type MefValidationIssue, type XmlNode,
} from './ty2026-core-deps.ts';
import {
  buildFilerNode, generateTy2026Form4868Mef, isAtsTestSsn, isValidAbaRoutingNumber,
  validateBankRouting, validateSoftwareConfig, validateTy2026MefXmlString,
} from './ty2026-form4868.ts';
import { buildForm1040ReturnDataDocs } from './ty2026-forms.ts';
import type { Ty2026Form1040MefInput, Ty2026MefSubmissionResult } from './ty2026-types.ts';

export { generateTy2026Form4868Mef, isAtsTestSsn, isValidAbaRoutingNumber, validateTy2026MefXmlString };

const TAX_YEAR_2026 = 2026 as const;
const IP_PIN_RE = /^[0-9]{6}$/;
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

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

function resolvePrimaryIpPin(input: Ty2026Form1040MefInput): string | undefined {
  return input.supplemental?.primaryIpPin ?? input.returnInput.selfSelectPin?.identityProtectionPin;
}

function validateForm8888And1062(sup: Ty2026Form1040MefInput['supplemental'], issues: MefValidationIssue[]): void {
  if (!sup) return;
  for (const [idx, alloc] of (sup.form8888 ?? []).entries()) {
    validateBankRouting(alloc.routingTransitNum, alloc.bankAccountNum, `form8888[${idx}]`, issues);
  }
  if (sup.form1062?.mode === 'pdf-attachment' && !sup.form1062.pdfFileName) {
    issues.push({ severity: 'error', ruleCode: 'MEF-1062-001', field: 'supplemental.form1062', message: 'Form 1062 pdf-attachment mode requires pdfFileName.' });
  }
}

function validate1040Supplemental(input: Ty2026Form1040MefInput, issues: MefValidationIssue[]): void {
  checkIpPin(resolvePrimaryIpPin(input), 'MEF-IPPIN-001', 'primaryIpPin', issues);
  checkIpPin(input.supplemental?.spouseIpPin, 'MEF-IPPIN-002', 'spouseIpPin', issues);
  validateForm8888And1062(input.supplemental, issues);
}

function buildSelfSelectGroup(selfPin: Form1040Input['selfSelectPin']): XmlNode | null {
  if (!selfPin) return null;
  return xmlGroup('SelfSelectPINGrp', [
    xmlEl('PrimaryBirthDt', selfPin.taxpayerDob),
    xmlEl('SpouseBirthDt', selfPin.spouseDob),
    xmlEl('PrimaryPriorYearPIN', selfPin.priorYearPin),
  ]);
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

function validate1040Inputs(input: Ty2026Form1040MefInput, issues: MefValidationIssue[]): void {
  validateSoftwareConfig(input.software, issues);
  validateFilingSecurity(input.filingSecurity, issues);
  if (!isValidSystemTimestamp(input.returnTimestamp)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-HDR-TS-001', field: 'returnTimestamp', message: 'ReturnTs must be ISO-8601 with explicit timezone offset.' });
  }
  if (!DATE_RE.test(input.signatureDate)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-HDR-DT-001', field: 'signatureDate', message: 'signatureDate must be YYYY-MM-DD.' });
  }
  validateTaxpayerBlock(input.returnInput.taxpayer, 'primaryTaxpayer', input.software.mode, issues);
  if (input.returnInput.spouse) validateTaxpayerBlock(input.returnInput.spouse, 'spouse', input.software.mode, issues);
  validateSignatureRules(input.returnInput, input.software, issues);
  validate1040Supplemental(input, issues);
}

/** Generate, preflight-validate, and ZIP-package a TY 2026 IRS Form 1040 MeF submission (2026v5.0 / 2026v5.1). */
export function generateTy2026Form1040Mef(input: Ty2026Form1040MefInput): Ty2026MefSubmissionResult {
  const returnVersion = resolveTy2026ReturnVersion('1040', input.schemaVersion);
  const issues: MefValidationIssue[] = [];
  const manifestInput = {
    submissionId: input.submissionId, efin: input.software.efin, taxYear: TAX_YEAR_2026,
    federalSubmissionTypeCd: '1040' as const, taxPeriodBeginDt: '2026-01-01', taxPeriodEndDt: '2026-12-31',
    primarySsn: input.returnInput.taxpayer.ssn,
  };
  validateIrsManifest(manifestInput, issues);
  validate1040Inputs(input, issues);

  const attachments = input.attachments ?? [];
  if (issues.some((i) => i.severity === 'error')) {
    return {
      valid: false, submissionId: input.submissionId, formFamily: '1040', returnVersion, taxYear: TAX_YEAR_2026,
      documentCount: 0, binaryAttachmentCount: attachments.length, manifestXml: '', submissionXml: '', submissionSha256: '', issues,
    };
  }

  const computed = input.returnResult ?? computeForm1040(input.returnInput);
  const docs = buildForm1040ReturnDataDocs(input.returnInput, computed, input.supplemental);
  const root: XmlNode = {
    tag: 'Return',
    attrs: { xmlns: IRS_MEF_NAMESPACE, returnVersion },
    children: [build1040HeaderNode(input, attachments.length), { tag: 'ReturnData', attrs: { documentCnt: docs.length }, children: docs }],
  };
  const manifestXml = buildIrsSubmissionManifestXml(manifestInput);
  const submissionXml = serializeXmlDocument(root);
  const submissionSha256 = createHash('sha256').update(submissionXml, 'utf8').digest('hex');
  const zipPackage = buildMefSubmissionZip({ submissionId: input.submissionId, manifestXml, submissionXml, attachments });
  return {
    valid: true, submissionId: input.submissionId, formFamily: '1040', returnVersion, taxYear: TAX_YEAR_2026,
    documentCount: docs.length, binaryAttachmentCount: attachments.length, manifestXml, submissionXml, submissionSha256, zipPackage, issues,
  };
}
