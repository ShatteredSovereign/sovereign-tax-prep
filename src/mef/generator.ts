/**
 * Phase 1 IRS Software Developer MeF XML Generator, Validator & Transmitter Adapter Runner.
 */
import { createHash } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { digitsOnly, isValidSsn } from '../core/identity.ts';
import { toWholeDollars } from '../core/money.ts';
import type { BusinessReturnResult } from '../federal/business.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type {
  MefGenerationResult,
  MefSoftwareConfig,
  MefTransmissionReceipt,
  MefTransmitterAdapter,
  MefValidationIssue,
} from './types.ts';

const XML_ESCAPE_MAP: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'], ['<', '&lt;'], ['>', '&gt;'], ['"', '&quot;'], ["'", '&apos;'],
]);

const FILING_STATUS_CD: Readonly<Record<Form1040Input['filingStatus'], string>> = {
  single: '1', mfj: '2', mfs: '3', hoh: '4', qss: '5',
};

/** Escape XML 1.0 special characters safely. */
export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ESCAPE_MAP.get(ch) ?? ch);
}

function xmlTag(name: string, value: string | number): string {
  return `<${name}>${escapeXml(String(value))}</${name}>`;
}

export { digitsOnly, isValidSsn };

/** Validate a 9-digit Employer Identification Number format. */
export function isValidEin(ein: string): boolean {
  return digitsOnly(ein).length === 9;
}

/** Validate an IRS Preparer Tax Identification Number (P + 8 digits). */
export function isValidPtin(ptin: string): boolean {
  return /^P[0-9]{8}$/.test(ptin.trim().toUpperCase());
}

/** Validate a 5-digit non-zero IRS e-file PIN. */
export function isValidPin5(pin: string): boolean {
  return /^[0-9]{5}$/.test(pin) && pin !== '00000';
}

function validateConfig(config: MefSoftwareConfig, issues: MefValidationIssue[]): void {
  if (!/^[0-9]{8}$/.test(config.softwareId)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-001', field: 'softwareId', message: 'IRS SoftwareId must be an 8-digit string.' });
  }
  if (!/^[0-9]{6}$/.test(config.efin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-002', field: 'efin', message: 'Originator EFIN must be a 6-digit string.' });
  }
  if (!/^[0-9]{5}$/.test(config.etin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-003', field: 'etin', message: 'Software Developer ETIN must be a 5-digit string.' });
  }
}

function hasPriorYearVerifier(pin: Form1040Input['selfSelectPin']): boolean {
  if (!pin) return false;
  return pin.priorYearAgiCents !== undefined || Boolean(pin.priorYearPin) || Boolean(pin.identityProtectionPin);
}

function validateDiyFilingMode(input: Form1040Input, issues: MefValidationIssue[]): void {
  const pin = input.selfSelectPin;
  if (!pin || !isValidPin5(pin.taxpayerPin)) {
    issues.push({ severity: 'error', ruleCode: 'R0000-019', field: 'selfSelectPin.taxpayerPin', message: 'DIY mode requires a 5-digit non-zero Self-Select PIN.' });
  }
  if (!hasPriorYearVerifier(pin)) {
    issues.push({ severity: 'error', ruleCode: 'IND-031', field: 'selfSelectPin', message: 'Self-Select PIN requires prior-year AGI, prior-year PIN, or IRS IP PIN.' });
  }
}

function validateFilingMode(input: Form1040Input, issues: MefValidationIssue[]): void {
  if (input.filingMode === 'diy') {
    validateDiyFilingMode(input, issues);
    return;
  }
  const prep = input.paidPreparer;
  const ok = prep !== undefined && isValidPtin(prep.ptin) && /^[0-9]{6}$/.test(prep.efin) && isValidPin5(prep.practitionerPin);
  if (!ok) {
    issues.push({ severity: 'error', ruleCode: 'R0000-045', field: 'paidPreparer', message: 'CPA mode requires valid PTIN (P+8 digits), 6-digit EFIN, and 5-digit Practitioner PIN.' });
  }
}

function identitySsn(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== 'object') return undefined;
  return (value as { readonly ssn?: unknown }).ssn;
}

function hasValidIdentitySsn(value: unknown): boolean {
  return isValidSsn(identitySsn(value));
}

/** Validate Form 1040 input and MeF config against core IRS business rules. */
export function validateMef1040(input: Form1040Input, config: MefSoftwareConfig): readonly MefValidationIssue[] {
  const issues: MefValidationIssue[] = [];
  validateConfig(config, issues);
  if (!hasValidIdentitySsn(input.taxpayer)) {
    issues.push({ severity: 'error', ruleCode: 'IND-001', field: 'taxpayer.ssn', message: 'taxpayer.ssn is required and must be a valid 9-digit SSN.' });
  }
  if (input.filingStatus === 'mfj' && !hasValidIdentitySsn(input.spouse)) {
    issues.push({ severity: 'error', ruleCode: 'IND-002', field: 'spouse.ssn', message: 'MFJ return requires valid spouse identity and 9-digit SSN.' });
  }
  validateFilingMode(input, issues);
  return issues;
}

function buildSignatureHeaderXml(input: Form1040Input): string {
  if (input.filingMode === 'diy' && input.selfSelectPin) {
    return [
      '    <SelfSelectPINGrp>',
      `      ${xmlTag('PrimaryBirthDt', input.selfSelectPin.taxpayerDob)}`,
      `      ${xmlTag('PrimaryPriorYearAGIAmt', toWholeDollars(input.selfSelectPin.priorYearAgiCents ?? 0))}`,
      `      ${xmlTag('PrimarySignaturePIN', input.selfSelectPin.taxpayerPin)}`,
      '    </SelfSelectPINGrp>',
    ].join('\n');
  }
  if (input.paidPreparer) {
    const p = input.paidPreparer;
    return [
      '    <PractitionerPINGrp>', `      ${xmlTag('EFIN', p.efin)}`, `      ${xmlTag('PIN', p.practitionerPin)}`, '    </PractitionerPINGrp>',
      '    <PaidPreparerInformationGrp>', `      ${xmlTag('PreparerPersonNm', p.preparerName)}`,
      `      ${xmlTag('PTIN', p.ptin.toUpperCase())}`, `      ${xmlTag('PreparerFirmEIN', digitsOnly(p.firmEin))}`,
      `      ${xmlTag('PreparerFirmName', p.firmName)}`, '    </PaidPreparerInformationGrp>',
    ].join('\n');
  }
  return '';
}

function optionalTaxpayer(input: Form1040Input): Form1040Input['taxpayer'] | undefined {
  const raw: unknown = input.taxpayer;
  if (raw === null || raw === undefined || typeof raw !== 'object') return undefined;
  return input.taxpayer;
}

function taxpayerText(tp: Form1040Input['taxpayer'] | undefined, key: 'firstName' | 'lastName' | 'streetAddress' | 'city' | 'state' | 'zip' | 'ssn'): string {
  if (tp === undefined) return '';
  const value: unknown = tp[key];
  return typeof value === 'string' ? value : '';
}

function buildFilerXml(input: Form1040Input): string {
  const tp = optionalTaxpayer(input);
  const name = `${taxpayerText(tp, 'firstName')} ${taxpayerText(tp, 'lastName')}`.trim();
  return [
    '    <Filer>',
    `      ${xmlTag('PrimarySSN', digitsOnly(taxpayerText(tp, 'ssn')))}`,
    `      ${xmlTag('NameLine1Txt', name)}`,
    '      <USAddress>',
    `        ${xmlTag('AddressLine1Txt', taxpayerText(tp, 'streetAddress'))}`,
    `        ${xmlTag('CityNm', taxpayerText(tp, 'city'))}`,
    `        ${xmlTag('StateAbbreviationCd', taxpayerText(tp, 'state').toUpperCase())}`,
    `        ${xmlTag('ZIPCd', taxpayerText(tp, 'zip'))}`,
    '      </USAddress>',
    '    </Filer>',
  ].join('\n');
}

function build1040HeaderXml(input: Form1040Input, config: MefSoftwareConfig): string {
  return [
    '  <ReturnHeader binaryAttachmentCnt="0">',
    `    ${xmlTag('ReturnTs', new Date().toISOString())}`,
    `    ${xmlTag('TaxYr', input.taxYear)}`,
    `    ${xmlTag('SoftwareId', config.softwareId)}`,
    `    ${xmlTag('SoftwareVersionNum', config.softwareVersion)}`,
    '    <OriginatorGrp>',
    `      ${xmlTag('EFIN', config.efin)}`,
    `      ${xmlTag('OriginatorTypeCd', input.filingMode === 'diy' ? 'OnlineFiler' : 'ERO')}`,
    '    </OriginatorGrp>',
    `    ${xmlTag('ReturnTypeCd', '1040')}`,
    buildFilerXml(input),
    buildSignatureHeaderXml(input),
    '  </ReturnHeader>',
  ].filter((l) => l.length > 0).join('\n');
}

function build1040DataXml(input: Form1040Input, result: Form1040Result): string {
  return [
    '  <ReturnData documentCnt="1">',
    '    <IRS1040 documentId="IRS1040">',
    `      ${xmlTag('IndividualReturnFilingStatusCd', FILING_STATUS_CD[input.filingStatus])}`,
    `      ${xmlTag('WagesAmt', toWholeDollars(result.wagesCents))}`,
    `      ${xmlTag('TaxableInterestAmt', toWholeDollars(result.taxableInterestCents))}`,
    `      ${xmlTag('OrdinaryDividendsAmt', toWholeDollars(result.ordinaryDividendsCents))}`,
    `      ${xmlTag('QualifiedDividendsAmt', toWholeDollars(result.qualifiedDividendsCents))}`,
    `      ${xmlTag('CapitalGainLossAmt', toWholeDollars(result.capitalGainOrLossCents))}`,
    `      ${xmlTag('TotalIncomeAmt', toWholeDollars(result.totalIncomeCents))}`,
    `      ${xmlTag('AdjustedGrossIncomeAmt', toWholeDollars(result.agiCents))}`,
    `      ${xmlTag('TotalItemizedOrStandardDedAmt', toWholeDollars(result.deductionAmountCents))}`,
    `      ${xmlTag('QualifiedBusinessIncomeDedAmt', toWholeDollars(result.qbiDeductionCents))}`,
    `      ${xmlTag('TaxableIncomeAmt', toWholeDollars(result.taxableIncomeCents))}`,
    `      ${xmlTag('TaxAmt', toWholeDollars(result.regularAndLtcgTaxCents))}`,
    `      ${xmlTag('TotalOtherTaxesAmt', toWholeDollars(result.schedule2OtherTaxesCents))}`,
    `      ${xmlTag('TotalTaxAmt', toWholeDollars(result.totalTaxCents))}`,
    `      ${xmlTag('WithholdingTaxAmt', toWholeDollars(result.federalWithholdingCents))}`,
    `      ${xmlTag('TotalPaymentsAmt', toWholeDollars(result.totalPaymentsCents))}`,
    `      ${xmlTag('OverpaidAmt', toWholeDollars(result.refundCents))}`,
    `      ${xmlTag('OwedAmt', toWholeDollars(result.amountOwedCents))}`,
    '    </IRS1040>',
    '  </ReturnData>',
  ].join('\n');
}

/** Generate and validate a Phase 1 IRS MeF XML envelope for Form 1040. */
export function generateMef1040Xml(
  input: Form1040Input,
  result: Form1040Result,
  config: MefSoftwareConfig,
): MefGenerationResult {
  const issues = validateMef1040(input, config);
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Return xmlns="http://www.irs.gov/efile" returnVersion="${input.taxYear}v5.0">`,
    build1040HeaderXml(input, config),
    build1040DataXml(input, result),
    '</Return>',
  ].join('\n');
  const sha256 = createHash('sha256').update(xml, 'utf8').digest('hex');
  return { valid: issues.every((i) => i.severity !== 'error'), taxYear: input.taxYear, returnType: '1040', xml, sha256, issues };
}

/** Generate and validate a Phase 1 IRS MeF XML envelope for Form 1120-S, 1065, or 1120. */
export function generateMefBusinessXml(result: BusinessReturnResult, config: MefSoftwareConfig): MefGenerationResult {
  const issues: MefValidationIssue[] = [];
  validateConfig(config, issues);
  if (!isValidEin(result.ein)) {
    issues.push({ severity: 'error', ruleCode: 'BUS-001', field: 'ein', message: 'Business EIN must be 9 digits.' });
  }
  const tag = result.form === '1120-S' ? 'IRS1120S' : result.form === '1065' ? 'IRS1065' : 'IRS1120';
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Return xmlns="http://www.irs.gov/efile" returnVersion="${result.taxYear}v5.0">`,
    '  <ReturnHeader binaryAttachmentCnt="0">',
    `    ${xmlTag('ReturnTs', new Date().toISOString())}`,
    `    ${xmlTag('TaxYr', result.taxYear)}`,
    `    ${xmlTag('SoftwareId', config.softwareId)}`,
    `    ${xmlTag('SoftwareVersionNum', config.softwareVersion)}`,
    `    ${xmlTag('ReturnTypeCd', result.form)}`,
    '    <Filer>', `      ${xmlTag('EIN', digitsOnly(result.ein))}`, `      ${xmlTag('BusinessNameLine1Txt', result.entityName)}`, '    </Filer>',
    '  </ReturnHeader>',
    '  <ReturnData documentCnt="1">', `    <${tag} documentId="${tag}">`,
    `      ${xmlTag('GrossProfitAmt', toWholeDollars(result.grossProfitCents))}`,
    `      ${xmlTag('TotalDeductionsAmt', toWholeDollars(result.totalDeductionsCents))}`,
    `      ${xmlTag('OrdinaryBusinessIncomeAmt', toWholeDollars(result.ordinaryBusinessIncomeCents))}`,
    `      ${xmlTag('TotalTaxAmt', toWholeDollars(result.corporateTaxCents))}`,
    `    </${tag}>`, '  </ReturnData>', '</Return>',
  ].join('\n');
  const sha256 = createHash('sha256').update(xml, 'utf8').digest('hex');
  return { valid: issues.every((i) => i.severity !== 'error'), taxYear: result.taxYear, returnType: result.form, xml, sha256, issues };
}

/** Transmit a validated MeF envelope via a user-configured CPA firm or licensed 3rd-party MeF gateway. */
export async function transmitMefReturn(
  envelope: MefGenerationResult,
  adapter: MefTransmitterAdapter,
): Promise<MefTransmissionReceipt> {
  if (!envelope.valid) {
    fail('MEF_VALIDATION_FAILED', 'Cannot transmit MeF envelope with validation errors.');
  }
  return adapter.transmit(envelope);
}
