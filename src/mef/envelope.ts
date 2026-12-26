/**
 * Deterministic, injection-safe IRS MeF XML Envelope Scaffolding (ty2026 default).
 * - Local-first default: manual office-IP configuration (IPv4 or IPv6), zero external IP-lookup calls.
 * - Strict XML injection & CDATA breakout blocking in structured identity fields + full XML escaping.
 * - Optional firm cryptographic sign-off gate (requires verified return_signoff or efile_release).
 * - Optional IRC section 7216 Consent7216Gate enforcement before envelope release.
 */
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { evaluateConsent7216Gate, type GateDecision } from '../compliance/consent/consent-gate.ts';
import { hasHiddenCharacters } from '../compliance/documents/canonical.ts';
import { toWholeDollars } from '../core/money.ts';
import type { MilestoneType, SignOffLedger, SignOffRecord } from '../signing/types.ts';
import { verifyMilestoneSignOff } from '../signing/verify.ts';
import { escapeXml, isValidEin, isValidPtin, isValidSsn } from './generator.ts';
import type {
  MefConsentGateInput,
  MefEnvelopeInput,
  MefEnvelopeResult,
  MefPreparerFirmInput,
  MefSchemaVersion,
  MefSignOffGateInput,
} from './envelope-types.ts';
import type { MefValidationIssue } from './types.ts';

export type {
  MefSchemaVersion,
  MefEnvelopeReturnType,
  MefPreparerFirmInput,
  MefFilerInput,
  MefReturnSummaryInput,
  MefSignOffGateInput,
  MefConsentGateInput,
  MefEnvelopeInput,
  MefEnvelopeResult,
} from './envelope-types.ts';

const SCHEMA_RETURN_VERSIONS: ReadonlyMap<MefSchemaVersion, string> = new Map([
  ['ty2024', '2024v5.0'],
  ['ty2025', '2025v5.0'],
  ['ty2026', '2026v1.0'],
]);

const DEVICE_ID_RE = /^[a-fA-F0-9]{40}$/;
const XML_INJECTION_RE = /<|>|\]\]>|<!|<\?/;
const DEFAULT_SIGNOFF_MILESTONES: readonly MilestoneType[] = ['efile_release', 'return_signoff'];

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

/** Validate a manual office IPv4 or IPv6 address strictly (zero network calls). */
export function isValidOfficeIp(ip: string): boolean {
  if (ip.length === 0 || ip !== ip.trim() || hasHiddenCharacters(ip)) return false;
  if (ip.includes('%') || /\s/.test(ip)) return false;
  return isIP(ip) === 4 || isIP(ip) === 6;
}

/** Check whether a structured XML text field contains injection/CDATA breakout tokens or hidden chars. */
export function hasUnsafeXmlText(value: string): boolean {
  return hasHiddenCharacters(value) || XML_INJECTION_RE.test(value);
}

function xmlTag(name: string, value: string | number): string {
  return `<${name}>${escapeXml(String(value))}</${name}>`;
}

function checkTextField(value: string, field: string, issues: MefValidationIssue[]): void {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    issues.push({ severity: 'error', ruleCode: 'MEF-TXT-001', field, message: `${field} must be non-empty.` });
    return;
  }
  if (hasUnsafeXmlText(value)) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-XML-INJECTION',
      field,
      message: `${field} contains disallowed XML markup, CDATA breakout sequence, or invisible/control characters.`,
    });
  }
}

function validateSoftwareAndOrigin(input: MefEnvelopeInput, issues: MefValidationIssue[]): void {
  if (!/^[0-9]{8}$/.test(input.software.softwareId)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-001', field: 'software.softwareId', message: 'SoftwareId must be 8 digits.' });
  }
  if (!/^[0-9]{6}$/.test(input.software.efin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-002', field: 'software.efin', message: 'EFIN must be 6 digits.' });
  }
  if (!/^[0-9]{5}$/.test(input.software.etin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-CFG-003', field: 'software.etin', message: 'ETIN must be 5 digits.' });
  }
  if (!DEVICE_ID_RE.test(input.deviceId)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-DEV-001', field: 'deviceId', message: 'DeviceId must be a 40-character hex string per IRS Pub 4164.' });
  }
  if (!isValidOfficeIp(input.manualOfficeIp)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-IP-001', field: 'manualOfficeIp', message: 'manualOfficeIp must be a valid IPv4 or IPv6 address (manual local-first setting).' });
  }
}

function validateFilerAndFirm(input: MefEnvelopeInput, issues: MefValidationIssue[]): void {
  const tinValid = input.filer.tinType === 'SSN' ? isValidSsn(input.filer.tin) : isValidEin(input.filer.tin);
  if (!tinValid) {
    issues.push({ severity: 'error', ruleCode: 'MEF-TIN-001', field: 'filer.tin', message: `Invalid ${input.filer.tinType} format.` });
  }
  checkTextField(input.filer.name, 'filer.name', issues);
  checkTextField(input.filer.addressLine1, 'filer.addressLine1', issues);
  checkTextField(input.filer.city, 'filer.city', issues);
  if (!/^[A-Z]{2}$/.test(input.filer.state.trim().toUpperCase())) {
    issues.push({ severity: 'error', ruleCode: 'MEF-ADDR-001', field: 'filer.state', message: 'State must be a 2-letter US postal code.' });
  }
  if (!/^[0-9]{5}(?:-[0-9]{4})?$/.test(input.filer.zip.trim())) {
    issues.push({ severity: 'error', ruleCode: 'MEF-ADDR-002', field: 'filer.zip', message: 'ZIP must be 5-digit or ZIP+4.' });
  }
  validatePreparerFirm(input.preparerFirm, issues);
}

function validatePreparerFirm(firm: MefPreparerFirmInput | undefined, issues: MefValidationIssue[]): void {
  if (firm === undefined) return;
  if (!isValidEin(firm.firmEin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-FIRM-001', field: 'preparerFirm.firmEin', message: 'PreparerFirmEIN must be 9 digits.' });
  }
  if (!isValidPtin(firm.ptin)) {
    issues.push({ severity: 'error', ruleCode: 'MEF-FIRM-002', field: 'preparerFirm.ptin', message: 'PTIN must match P + 8 digits.' });
  }
  checkTextField(firm.firmName, 'preparerFirm.firmName', issues);
  checkTextField(firm.preparerName, 'preparerFirm.preparerName', issues);
}

function findVerifiedMilestone(
  ledger: SignOffLedger,
  targetSha256: string,
  milestones: readonly MilestoneType[],
  issues: MefValidationIssue[],
): SignOffRecord | undefined {
  for (const milestoneType of milestones) {
    const check = verifyMilestoneSignOff(ledger, { milestoneType, targetSha256 });
    if (!check.chainValid) {
      issues.push({ severity: 'error', ruleCode: 'MEF-SIGNOFF-002', field: 'signOff.ledger', message: 'Sign-off ledger failed chain or signature verification.' });
      return undefined;
    }
    if (check.verified && check.matchingRecord !== undefined) return check.matchingRecord;
  }
  issues.push({
    severity: 'error',
    ruleCode: 'MEF-SIGNOFF-003',
    field: 'signOff.targetSha256',
    message: `Missing verified preparer sign-off (${milestones.join(' or ')}) for target digest.`,
  });
  return undefined;
}

function checkFirmSignOff(
  signOff: MefSignOffGateInput | undefined,
  issues: MefValidationIssue[],
): SignOffRecord | undefined {
  if (!signOff?.required) return undefined;
  if (!signOff.ledger) {
    issues.push({ severity: 'error', ruleCode: 'MEF-SIGNOFF-001', field: 'signOff.ledger', message: 'Firm sign-off mode requires a sign-off ledger.' });
    return undefined;
  }
  return findVerifiedMilestone(signOff.ledger, signOff.targetSha256, signOff.allowedMilestones ?? DEFAULT_SIGNOFF_MILESTONES, issues);
}

function checkConsentGate(
  consentGate: MefConsentGateInput | undefined,
  issues: MefValidationIssue[],
): GateDecision | undefined {
  if (consentGate === undefined) return undefined;
  const decision = evaluateConsent7216Gate(consentGate.request, consentGate.dataDir);
  if (!decision.allowed) {
    issues.push({
      severity: 'error',
      ruleCode: 'MEF-7216-DENIED',
      field: 'consentGate',
      message: `IRC section 7216 consent gate denied release: ${decision.reason}.`,
    });
  }
  return decision;
}

function buildPreparerFirmXml(firm: MefPreparerFirmInput | undefined): string {
  if (firm === undefined) return '';
  return [
    '    <PreparerFirmGrp>',
    `      ${xmlTag('PreparerFirmEIN', digitsOnly(firm.firmEin))}`,
    `      ${xmlTag('PreparerFirmName', firm.firmName.trim())}`,
    `      ${xmlTag('PreparerPersonNm', firm.preparerName.trim())}`,
    `      ${xmlTag('PTIN', firm.ptin.trim().toUpperCase())}`,
    '    </PreparerFirmGrp>',
  ].join('\n');
}

function buildEnvelopeHeaderXml(
  input: MefEnvelopeInput,
  schemaVersion: MefSchemaVersion,
  returnTs: string,
): string {
  const tinTag = input.filer.tinType === 'SSN' ? 'PrimarySSN' : 'EIN';
  return [
    '  <ReturnHeader binaryAttachmentCnt="0">',
    `    ${xmlTag('ReturnTs', returnTs)}`,
    `    ${xmlTag('TaxYr', input.taxYear)}`,
    `    ${xmlTag('SchemaVersion', schemaVersion)}`,
    `    ${xmlTag('SoftwareId', input.software.softwareId)}`,
    `    ${xmlTag('SoftwareVersionNum', input.software.softwareVersion)}`,
    '    <OriginatorGrp>',
    `      ${xmlTag('EFIN', input.software.efin)}`,
    `      ${xmlTag('OriginatorTypeCd', input.originatorType)}`,
    '    </OriginatorGrp>',
    buildPreparerFirmXml(input.preparerFirm),
    `    ${xmlTag('DeviceId', input.deviceId.toLowerCase())}`,
    `    ${xmlTag('IPAddress', input.manualOfficeIp)}`,
    `    ${xmlTag('ReturnTypeCd', input.returnType)}`,
    '    <Filer>',
    `      ${xmlTag(tinTag, digitsOnly(input.filer.tin))}`,
    `      ${xmlTag('NameLine1Txt', input.filer.name.trim())}`,
    '      <USAddress>',
    `        ${xmlTag('AddressLine1Txt', input.filer.addressLine1.trim())}`,
    `        ${xmlTag('CityNm', input.filer.city.trim())}`,
    `        ${xmlTag('StateAbbreviationCd', input.filer.state.trim().toUpperCase())}`,
    `        ${xmlTag('ZIPCd', input.filer.zip.trim())}`,
    '      </USAddress>',
    '    </Filer>',
    '  </ReturnHeader>',
  ].filter((line) => line.length > 0).join('\n');
}

function buildEnvelopeDataXml(input: MefEnvelopeInput): string {
  const docTag = `Return${input.returnType.replace(/[^A-Za-z0-9]/g, '')}`;
  const lines = [
    '  <ReturnData documentCnt="1">',
    `    <${docTag} documentId="${escapeXml(docTag)}">`,
    `      ${xmlTag('AdjustedGrossOrTotalIncomeAmt', toWholeDollars(input.summary.adjustedGrossOrTotalIncomeCents))}`,
    `      ${xmlTag('TaxableIncomeAmt', toWholeDollars(input.summary.taxableIncomeCents))}`,
    `      ${xmlTag('TotalTaxAmt', toWholeDollars(input.summary.totalTaxCents))}`,
    `      ${xmlTag('TotalPaymentsAmt', toWholeDollars(input.summary.totalPaymentsCents))}`,
    `      ${xmlTag('OverpaidAmt', toWholeDollars(input.summary.refundCents))}`,
    `      ${xmlTag('OwedAmt', toWholeDollars(input.summary.amountOwedCents))}`,
  ];
  if (input.summary.laRatio !== undefined && Number.isFinite(input.summary.laRatio) && input.summary.laRatio >= 0 && input.summary.laRatio <= 1) {
    lines.push(`      ${xmlTag('LouisianaApportionmentRatio', input.summary.laRatio.toFixed(4))}`);
  }
  lines.push(`    </${docTag}>`, '  </ReturnData>');
  return lines.join('\n');
}

/**
 * Build and validate a deterministic, injection-safe IRS MeF XML envelope.
 * Never performs external IP lookup; manual office IP is required and strictly validated.
 */
function serializeValidEnvelope(
  input: MefEnvelopeInput,
  schemaVersion: MefSchemaVersion,
  returnVersion: string,
  returnTs: string,
): { xml: string; sha256: string } {
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Return xmlns="http://www.irs.gov/efile" returnVersion="${escapeXml(returnVersion)}">`,
    buildEnvelopeHeaderXml(input, schemaVersion, returnTs),
    buildEnvelopeDataXml(input),
    '</Return>',
  ].join('\n');
  return { xml, sha256: createHash('sha256').update(xml, 'utf8').digest('hex') };
}

/** Build and validate a deterministic, injection-safe IRS MeF XML envelope (local-first manual office IP). */
export function buildMefEnvelopeXml(input: MefEnvelopeInput): MefEnvelopeResult {
  const schemaVersion: MefSchemaVersion = input.schemaVersion ?? 'ty2026';
  const returnVersion = SCHEMA_RETURN_VERSIONS.get(schemaVersion) ?? '2026v1.0';
  const returnTs = input.returnTimestamp ?? new Date().toISOString();
  const issues: MefValidationIssue[] = [];

  if (Number.isNaN(Date.parse(returnTs))) {
    issues.push({ severity: 'error', ruleCode: 'MEF-TS-001', field: 'returnTimestamp', message: 'returnTimestamp must be a valid ISO-8601 timestamp.' });
  }
  validateSoftwareAndOrigin(input, issues);
  validateFilerAndFirm(input, issues);
  const verifiedSignOff = checkFirmSignOff(input.signOff, issues);
  const consentDecision = checkConsentGate(input.consentGate, issues);

  const valid = issues.every((i) => i.severity !== 'error');
  const { xml, sha256 } = valid ? serializeValidEnvelope(input, schemaVersion, returnVersion, returnTs) : { xml: '', sha256: '' };

  return {
    valid,
    schemaVersion,
    returnVersion,
    taxYear: input.taxYear,
    returnType: input.returnType,
    ipSource: 'manual-office-ip',
    officeIp: input.manualOfficeIp,
    xml,
    sha256,
    ...(verifiedSignOff !== undefined ? { verifiedSignOff } : {}),
    ...(consentDecision !== undefined ? { consentDecision } : {}),
    issues,
  };
}
