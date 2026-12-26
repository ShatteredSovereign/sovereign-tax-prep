/**
 * Louisiana LDR TY 2026 IT-540 (Resident) & IT-540B (Nonresident/Part-Year)
 * State MeF XML Generator, StateSubmissionManifest Writer, Preflight Validator & ZIP Packager.
 * Uses exact-cent Act 11 (flat 3.0%) calculations from LOUISIANA_STATE_PLUGIN and computeLaIt540B.
 * Clearly flags ReturnState as draft until official LDR TY 2026 XSDs are received (spec §5.3).
 */
import { createHash } from 'node:crypto';
import { toWholeDollars, type Cents } from '../core/money.ts';
import type { Form1040Result, TaxpayerIdentity } from '../federal/types.ts';
import { computeLaIt540B, type LaIt540BInput, type LaIt540BResult } from '../states/la-it540b.ts';
import { LOUISIANA_STATE_PLUGIN } from '../states/louisiana.ts';
import type { StateIndividualInput, StateIndividualResult } from '../states/types.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import { buildFilingSecurityNode, isValidSystemTimestamp, validateFilingSecurity, type FilingSecurityInput } from './filing-security.ts';
import { isValidSsn } from './generator.ts';
import { buildStateSubmissionManifestXml, deriveNameControl, validateStateManifest } from './manifest.ts';
import { buildMefSubmissionZip, type MefBinaryAttachment, type MefZipPackageResult } from './package-zip.ts';
import { IRS_MEF_NAMESPACE, LA_STATE_SCHEMA_VERSION, resolveTy2026ReturnVersion } from './schema-version.ts';
import { isAtsTestSsn } from './ty2026-generator.ts';
import type { MefSoftwareConfig, MefValidationIssue } from './types.ts';
import { containsUnsafeXmlCharacters, serializeXmlDocument, xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';

const TAX_YEAR_2026 = 2026 as const;
const LA_GOVERNMENT_CD = 'LAST';

/** Louisiana individual form type supported by the state e-file generator. */
export type LouisianaEfileFormType = 'IT-540' | 'IT-540B';

/** Input for generating a TY 2026 Louisiana IT-540 (Resident) state MeF package. */
export interface LouisianaIt540EfileInput {
  readonly submissionId: string;
  readonly returnTimestamp: string;
  readonly software: MefSoftwareConfig;
  readonly filingSecurity: FilingSecurityInput;
  readonly primaryTaxpayer: TaxpayerIdentity;
  readonly spouse?: TaxpayerIdentity;
  readonly filingStatus: FilingStatus;
  readonly federalResult: Form1040Result;
  readonly stateAdditionsCents?: Cents;
  readonly stateSubtractionsCents?: Cents;
  readonly stateWithheldCents?: Cents;
  readonly stateEstimatedPaymentsCents?: Cents;
  readonly dependentsCount?: number;
  readonly stateSubmissionTyp?: string;
  readonly stateSchemaVersionNum?: string;
  /** Optional linked federal SubmissionId for linked Fed/State filing. */
  readonly linkedIrsSubmissionId?: string;
  /** Optional federal submission XML copy (irs/xml/submission.xml) for linked state ZIP. */
  readonly linkedIrsSubmissionXml?: string;
  readonly attachments?: readonly MefBinaryAttachment[];
  /** Explicit acknowledgement when generating draft ReturnState prior to official LDR TY 2026 XSD release. */
  readonly allowDraftStateSchema?: boolean;
}

/** Input for generating a TY 2026 Louisiana IT-540B (Nonresident/Part-Year) state MeF package. */
export interface LouisianaIt540BEfileInput {
  readonly submissionId: string;
  readonly returnTimestamp: string;
  readonly software: MefSoftwareConfig;
  readonly filingSecurity: FilingSecurityInput;
  readonly primaryTaxpayer: TaxpayerIdentity;
  readonly spouse?: TaxpayerIdentity;
  readonly it540bInput: LaIt540BInput;
  readonly it540bResult?: LaIt540BResult;
  readonly stateSubmissionTyp?: string;
  readonly stateSchemaVersionNum?: string;
  readonly linkedIrsSubmissionId?: string;
  readonly linkedIrsSubmissionXml?: string;
  readonly attachments?: readonly MefBinaryAttachment[];
  readonly allowDraftStateSchema?: boolean;
}

/** Generated TY 2026 Louisiana state MeF submission bundle. */
export interface LouisianaEfileSubmissionResult {
  readonly valid: boolean;
  readonly submissionId: string;
  readonly formType: LouisianaEfileFormType;
  readonly stateSchemaVersionNum: string;
  readonly schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD';
  readonly linked: boolean;
  readonly taxYear: 2026;
  readonly stateResult?: StateIndividualResult | LaIt540BResult;
  readonly manifestXml: string;
  readonly submissionXml: string;
  readonly submissionSha256: string;
  readonly zipPackage?: MefZipPackageResult;
  readonly issues: readonly MefValidationIssue[];
}

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

const LA_STATUS_CD: ReadonlyMap<FilingStatus, string> = new Map([
  ['single', '1'],
  ['mfj', '2'],
  ['mfs', '3'],
  ['hoh', '4'],
  ['qss', '5'],
]);

function validateLaTaxpayer(
  tp: TaxpayerIdentity,
  prefix: string,
  mode: 'ATS' | 'PRODUCTION',
  issues: MefValidationIssue[],
): void {
  if (!isValidSsn(tp.ssn)) {
    issues.push({ severity: 'error', ruleCode: 'LA-SSN-001', field: `${prefix}.ssn`, message: 'Invalid 9-digit SSN.' });
  } else if (mode === 'ATS' && !isAtsTestSsn(tp.ssn)) {
    issues.push({ severity: 'error', ruleCode: 'LA-ATS-SSN-001', field: `${prefix}.ssn`, message: 'Louisiana ATS mode requires test SSNs with "00" as 4th and 5th digits.' });
  }
  if (tp.firstName.trim().length === 0 || tp.lastName.trim().length === 0 || containsUnsafeXmlCharacters(tp.firstName) || containsUnsafeXmlCharacters(tp.lastName)) {
    issues.push({ severity: 'error', ruleCode: 'LA-TXT-001', field: prefix, message: 'Taxpayer name contains empty or disallowed XML characters.' });
  }
}

function validateCommonLaInput(
  opts: {
    readonly submissionId: string;
    readonly returnTimestamp: string;
    readonly software: MefSoftwareConfig;
    readonly filingSecurity: FilingSecurityInput;
    readonly primaryTaxpayer: TaxpayerIdentity;
    readonly spouse?: TaxpayerIdentity;
    readonly stateSubmissionTyp: string;
    readonly stateSchemaVersionNum: string;
    readonly linkedIrsSubmissionId?: string;
    readonly allowDraftStateSchema?: boolean;
  },
  issues: MefValidationIssue[],
): void {
  if (opts.software.mode === 'PRODUCTION' && opts.allowDraftStateSchema !== true) {
    issues.push({
      severity: 'error',
      ruleCode: 'LA-SCHEMA-NOT-LOADED',
      field: 'stateSchemaVersionNum',
      message: 'Official LDR TY 2026 ReturnState XSD is not loaded; PRODUCTION generation is blocked (pass allowDraftStateSchema: true only for local draft testing).',
    });
  }
  validateStateManifest(
    {
      submissionId: opts.submissionId,
      efin: opts.software.efin,
      taxYear: TAX_YEAR_2026,
      governmentCd: LA_GOVERNMENT_CD,
      stateSubmissionTyp: opts.stateSubmissionTyp,
      submissionCategoryCd: 'IND',
      primarySsn: opts.primaryTaxpayer.ssn,
      primaryNameControlTxt: deriveNameControl(opts.primaryTaxpayer.lastName),
      ...(opts.spouse ? { spouseSsn: opts.spouse.ssn, spouseNameControlTxt: deriveNameControl(opts.spouse.lastName) } : {}),
      ...(opts.linkedIrsSubmissionId ? { irsSubmissionId: opts.linkedIrsSubmissionId } : {}),
      stateSchemaVersionNum: opts.stateSchemaVersionNum,
    },
    issues,
  );
  validateFilingSecurity(opts.filingSecurity, issues);
  if (!isValidSystemTimestamp(opts.returnTimestamp)) {
    issues.push({ severity: 'error', ruleCode: 'LA-HDR-TS-001', field: 'returnTimestamp', message: 'ReturnTs must include an explicit timezone offset.' });
  }
  validateLaTaxpayer(opts.primaryTaxpayer, 'primaryTaxpayer', opts.software.mode, issues);
  if (opts.spouse) validateLaTaxpayer(opts.spouse, 'spouse', opts.software.mode, issues);
}

function buildLaFilerNode(primary: TaxpayerIdentity, spouse?: TaxpayerIdentity): XmlNode {
  return {
    tag: 'Filer',
    children: [
      xmlEl('PrimarySSN', digitsOnly(primary.ssn)),
      spouse ? xmlEl('SpouseSSN', digitsOnly(spouse.ssn)) : null,
      xmlEl('PrimaryNameControlTxt', deriveNameControl(primary.lastName)),
      spouse ? xmlEl('SpouseNameControlTxt', deriveNameControl(spouse.lastName)) : null,
      xmlEl('PrimaryFullNameTxt', `${primary.firstName} ${primary.lastName}`),
      spouse ? xmlEl('SpouseFullNameTxt', `${spouse.firstName} ${spouse.lastName}`) : null,
      xmlGroup('USAddress', [
        xmlEl('AddressLine1Txt', primary.streetAddress),
        xmlEl('CityNm', primary.city),
        xmlEl('StateAbbreviationCd', primary.state.toUpperCase()),
        xmlEl('ZIPCd', primary.zip),
      ]),
    ].filter((c): c is XmlNode => c !== null),
  };
}

function buildReturnStateHeader(opts: {
  readonly returnTimestamp: string;
  readonly software: MefSoftwareConfig;
  readonly formType: LouisianaEfileFormType;
  readonly primaryTaxpayer: TaxpayerIdentity;
  readonly spouse?: TaxpayerIdentity;
  readonly filingSecurity: FilingSecurityInput;
  readonly linkedIrsSubmissionId?: string;
}): XmlNode {
  return {
    tag: 'ReturnHeaderState',
    children: [
      xmlEl('JurisdictionCd', LA_GOVERNMENT_CD),
      xmlEl('ReturnTs', opts.returnTimestamp),
      xmlEl('TaxYr', TAX_YEAR_2026),
      xmlEl('TaxPeriodBeginDt', '2026-01-01'),
      xmlEl('TaxPeriodEndDt', '2026-12-31'),
      xmlEl('SoftwareId', opts.software.softwareId),
      xmlEl('SoftwareVersionNum', opts.software.softwareVersion),
      xmlGroup('OriginatorGrp', [xmlEl('EFIN', opts.software.efin), xmlEl('OriginatorTypeCd', 'ERO')]),
      xmlEl('StateReturnTypeCd', opts.formType),
      xmlEl('IRSSubmissionId', opts.linkedIrsSubmissionId),
      buildLaFilerNode(opts.primaryTaxpayer, opts.spouse),
      buildFilingSecurityNode(opts.filingSecurity),
    ].filter((c): c is XmlNode => c !== null),
  };
}

function buildFormIt540Node(filingStatus: FilingStatus, federalAgiCents: Cents, res: StateIndividualResult): XmlNode {
  return {
    tag: 'FormIT540',
    attrs: { documentId: 'FormIT540' },
    children: [
      xmlEl('FilingStatusCd', LA_STATUS_CD.get(filingStatus) ?? '1'),
      xmlEl('FederalAdjustedGrossIncomeAmt', toWholeDollars(federalAgiCents)),
      xmlEl('LouisianaAdjustedGrossIncomeAmt', toWholeDollars(res.stateAgiCents)),
      xmlEl('LouisianaStandardDeductionAmt', toWholeDollars(res.stateDeductionCents)),
      xmlEl('LouisianaTaxableIncomeAmt', toWholeDollars(res.stateTaxableIncomeCents)),
      xmlEl('LouisianaIncomeTaxAmt', toWholeDollars(res.stateTaxCents)),
      xmlEl('TotalPaymentsAndCreditsAmt', toWholeDollars(res.stateWithholdingAndPaymentsCents)),
      res.refundCents > 0 ? xmlEl('OverpaymentRefundAmt', toWholeDollars(res.refundCents)) : null,
      res.amountOwedCents > 0 ? xmlEl('AmountDueAmt', toWholeDollars(res.amountOwedCents)) : null,
    ].filter((c): c is XmlNode => c !== null),
  };
}

function buildFormIt540BNode(filingStatus: FilingStatus, res: LaIt540BResult): XmlNode {
  return {
    tag: 'FormIT540B',
    attrs: { documentId: 'FormIT540B' },
    children: [
      xmlEl('FilingStatusCd', LA_STATUS_CD.get(filingStatus) ?? '1'),
      xmlEl('ResidencyStatusCd', res.residencyStatus === 'part-year' ? 'PART_YEAR' : 'NONRESIDENT'),
      xmlEl('FederalAdjustedGrossIncomeAmt', toWholeDollars(res.federalAgiCents)),
      xmlEl('LouisianaSourceIncomeAmt', toWholeDollars(res.louisianaSourceAgiCents)),
      xmlEl('LouisianaAdjustedGrossIncomeAmt', toWholeDollars(res.stateAgiCents)),
      xmlEl('LouisianaApportionmentRatio', res.laRatio.toFixed(4)),
      xmlEl('FullYearStandardDeductionAmt', toWholeDollars(res.fullYearDeductionCents)),
      xmlEl('ProratedStandardDeductionAmt', toWholeDollars(res.proratedDeductionCents)),
      xmlEl('LouisianaTaxableIncomeAmt', toWholeDollars(res.stateTaxableIncomeCents)),
      xmlEl('LouisianaIncomeTaxAmt', toWholeDollars(res.stateTaxCents)),
      xmlEl('TotalPaymentsAndCreditsAmt', toWholeDollars(res.stateWithholdingAndPaymentsCents)),
      res.refundCents > 0 ? xmlEl('OverpaymentRefundAmt', toWholeDollars(res.refundCents)) : null,
      res.amountOwedCents > 0 ? xmlEl('AmountDueAmt', toWholeDollars(res.amountOwedCents)) : null,
    ].filter((c): c is XmlNode => c !== null),
  };
}

function packageLaReturnState(opts: {
  readonly submissionId: string;
  readonly formType: LouisianaEfileFormType;
  readonly stateSubmissionTyp: string;
  readonly stateSchemaVersionNum: string;
  readonly returnTimestamp: string;
  readonly software: MefSoftwareConfig;
  readonly filingSecurity: FilingSecurityInput;
  readonly primaryTaxpayer: TaxpayerIdentity;
  readonly spouse?: TaxpayerIdentity;
  readonly linkedIrsSubmissionId?: string;
  readonly linkedIrsSubmissionXml?: string;
  readonly attachments?: readonly MefBinaryAttachment[];
  readonly formDoc: XmlNode;
  readonly stateResult: StateIndividualResult | LaIt540BResult;
  readonly issues: readonly MefValidationIssue[];
}): LouisianaEfileSubmissionResult {
  const manifestXml = buildStateSubmissionManifestXml({
    submissionId: opts.submissionId,
    efin: opts.software.efin,
    taxYear: TAX_YEAR_2026,
    governmentCd: LA_GOVERNMENT_CD,
    stateSubmissionTyp: opts.stateSubmissionTyp,
    submissionCategoryCd: 'IND',
    primarySsn: opts.primaryTaxpayer.ssn,
    primaryNameControlTxt: deriveNameControl(opts.primaryTaxpayer.lastName),
    ...(opts.spouse ? { spouseSsn: opts.spouse.ssn, spouseNameControlTxt: deriveNameControl(opts.spouse.lastName) } : {}),
    ...(opts.linkedIrsSubmissionId ? { irsSubmissionId: opts.linkedIrsSubmissionId } : {}),
    stateSchemaVersionNum: opts.stateSchemaVersionNum,
  });
  const root: XmlNode = {
    tag: 'ReturnState',
    attrs: {
      xmlns: IRS_MEF_NAMESPACE,
      stateSchemaVersion: opts.stateSchemaVersionNum,
      schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD',
    },
    children: [
      buildReturnStateHeader(opts),
      { tag: 'ReturnDataState', attrs: { documentCnt: 1 }, children: [opts.formDoc] },
    ],
  };
  const submissionXml = serializeXmlDocument(root);
  const submissionSha256 = createHash('sha256').update(submissionXml, 'utf8').digest('hex');
  const zipPackage = buildMefSubmissionZip({
    submissionId: opts.submissionId,
    manifestXml,
    submissionXml,
    ...(opts.attachments ? { attachments: opts.attachments } : {}),
    ...(opts.linkedIrsSubmissionXml ? { linkedIrsSubmissionXml: opts.linkedIrsSubmissionXml } : {}),
  });
  return {
    valid: true,
    submissionId: opts.submissionId,
    formType: opts.formType,
    stateSchemaVersionNum: opts.stateSchemaVersionNum,
    schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD',
    linked: Boolean(opts.linkedIrsSubmissionId),
    taxYear: TAX_YEAR_2026,
    stateResult: opts.stateResult,
    manifestXml,
    submissionXml,
    submissionSha256,
    zipPackage,
    issues: opts.issues,
  };
}

function buildIt540CalcInput(input: LouisianaIt540EfileInput): StateIndividualInput {
  return {
    taxYear: TAX_YEAR_2026,
    filingStatus: input.filingStatus,
    federal: input.federalResult,
    ...(input.stateAdditionsCents !== undefined ? { stateAdditionsCents: input.stateAdditionsCents } : {}),
    ...(input.stateSubtractionsCents !== undefined ? { stateSubtractionsCents: input.stateSubtractionsCents } : {}),
    ...(input.stateWithheldCents !== undefined ? { stateWithheldCents: input.stateWithheldCents } : {}),
    ...(input.stateEstimatedPaymentsCents !== undefined ? { stateEstimatedPaymentsCents: input.stateEstimatedPaymentsCents } : {}),
    ...(input.dependentsCount !== undefined ? { dependentsCount: input.dependentsCount } : {}),
  };
}

/** Generate, preflight-validate, and ZIP-package a TY 2026 Louisiana IT-540 (Resident) state MeF submission. */
export function generateLouisianaIt540Mef(input: LouisianaIt540EfileInput): LouisianaEfileSubmissionResult {
  const stateSchemaVersionNum = resolveTy2026ReturnVersion('IT-540', input.stateSchemaVersionNum ?? LA_STATE_SCHEMA_VERSION);
  const stateSubmissionTyp = input.stateSubmissionTyp ?? 'LAIT540';
  const issues: MefValidationIssue[] = [];
  validateCommonLaInput({ ...input, stateSubmissionTyp, stateSchemaVersionNum }, issues);
  if (issues.some((i) => i.severity === 'error')) {
    return {
      valid: false,
      submissionId: input.submissionId,
      formType: 'IT-540',
      stateSchemaVersionNum,
      schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD',
      linked: Boolean(input.linkedIrsSubmissionId),
      taxYear: TAX_YEAR_2026,
      manifestXml: '',
      submissionXml: '',
      submissionSha256: '',
      issues,
    };
  }
  const calcInput = buildIt540CalcInput(input);
  const stateResult = LOUISIANA_STATE_PLUGIN.computeIndividual(calcInput);
  return packageLaReturnState({
    ...input,
    formType: 'IT-540',
    stateSubmissionTyp,
    stateSchemaVersionNum,
    formDoc: buildFormIt540Node(input.filingStatus, input.federalResult.agiCents, stateResult),
    stateResult,
    issues,
  });
}

/** Generate, preflight-validate, and ZIP-package a TY 2026 Louisiana IT-540B (Nonresident/Part-Year) state MeF submission. */
export function generateLouisianaIt540BMef(input: LouisianaIt540BEfileInput): LouisianaEfileSubmissionResult {
  const stateSchemaVersionNum = resolveTy2026ReturnVersion('IT-540B', input.stateSchemaVersionNum ?? LA_STATE_SCHEMA_VERSION);
  const stateSubmissionTyp = input.stateSubmissionTyp ?? 'LAIT540B';
  const issues: MefValidationIssue[] = [];
  validateCommonLaInput({ ...input, stateSubmissionTyp, stateSchemaVersionNum }, issues);
  if (issues.some((i) => i.severity === 'error')) {
    return {
      valid: false,
      submissionId: input.submissionId,
      formType: 'IT-540B',
      stateSchemaVersionNum,
      schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD',
      linked: Boolean(input.linkedIrsSubmissionId),
      taxYear: TAX_YEAR_2026,
      manifestXml: '',
      submissionXml: '',
      submissionSha256: '',
      issues,
    };
  }
  const stateResult = input.it540bResult ?? computeLaIt540B(input.it540bInput);
  return packageLaReturnState({
    ...input,
    formType: 'IT-540B',
    stateSubmissionTyp,
    stateSchemaVersionNum,
    formDoc: buildFormIt540BNode(input.it540bInput.filingStatus, stateResult),
    stateResult,
    issues,
  });
}
