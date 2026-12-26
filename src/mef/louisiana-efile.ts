/**
 * Louisiana LDR TY 2026 IT-540 (Resident) & IT-540B (Nonresident/Part-Year)
 * State MeF XML Generator, StateSubmissionManifest Writer, Preflight Validator & ZIP Packager.
 */
import { createHash } from 'node:crypto';
import type { Cents } from '../core/money.ts';
import type { Form1040Result, TaxpayerIdentity } from '../federal/types.ts';
import { computeLaIt540B, type LaIt540BInput, type LaIt540BResult } from '../states/la-it540b.ts';
import { LOUISIANA_STATE_PLUGIN } from '../states/louisiana.ts';
import type { StateIndividualInput, StateIndividualResult } from '../states/types.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import { buildFormIt540BNode, buildFormIt540Node, buildLaReturnStateHeader } from './louisiana-efile-xml.ts';
import {
  IRS_MEF_NAMESPACE, LA_STATE_SCHEMA_VERSION, buildMefSubmissionZip, buildStateSubmissionManifestXml,
  deriveNameControl, isValidSystemTimestamp, resolveTy2026ReturnVersion, serializeXmlDocument,
  validateFilingSecurity, validateStateManifest, validateTaxpayerBlock,
  type FilingSecurityInput, type MefBinaryAttachment, type MefSoftwareConfig,
  type MefValidationIssue, type MefZipPackageResult, type XmlNode,
} from './ty2026-core-deps.ts';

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
  readonly linkedIrsSubmissionId?: string;
  readonly linkedIrsSubmissionXml?: string;
  readonly attachments?: readonly MefBinaryAttachment[];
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
      message: 'Official LDR TY 2026 ReturnState XSD is not loaded; PRODUCTION generation is blocked.',
    });
  }
  validateStateManifest(
    {
      submissionId: opts.submissionId, efin: opts.software.efin, taxYear: TAX_YEAR_2026,
      governmentCd: LA_GOVERNMENT_CD, stateSubmissionTyp: opts.stateSubmissionTyp, submissionCategoryCd: 'IND',
      primarySsn: opts.primaryTaxpayer.ssn, primaryNameControlTxt: deriveNameControl(opts.primaryTaxpayer.lastName),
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
  validateTaxpayerBlock(opts.primaryTaxpayer, 'primaryTaxpayer', opts.software.mode, issues);
  if (opts.spouse) validateTaxpayerBlock(opts.spouse, 'spouse', opts.software.mode, issues);
}

function invalidLaResult(p: {
  readonly submissionId: string;
  readonly formType: LouisianaEfileFormType;
  readonly stateSchemaVersionNum: string;
  readonly linked: boolean;
  readonly issues: readonly MefValidationIssue[];
}): LouisianaEfileSubmissionResult {
  return {
    valid: false, ...p, schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD', taxYear: TAX_YEAR_2026,
    manifestXml: '', submissionXml: '', submissionSha256: '',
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
    submissionId: opts.submissionId, efin: opts.software.efin, taxYear: TAX_YEAR_2026,
    governmentCd: LA_GOVERNMENT_CD, stateSubmissionTyp: opts.stateSubmissionTyp, submissionCategoryCd: 'IND',
    primarySsn: opts.primaryTaxpayer.ssn, primaryNameControlTxt: deriveNameControl(opts.primaryTaxpayer.lastName),
    ...(opts.spouse ? { spouseSsn: opts.spouse.ssn, spouseNameControlTxt: deriveNameControl(opts.spouse.lastName) } : {}),
    ...(opts.linkedIrsSubmissionId ? { irsSubmissionId: opts.linkedIrsSubmissionId } : {}),
    stateSchemaVersionNum: opts.stateSchemaVersionNum,
  });
  const root: XmlNode = {
    tag: 'ReturnState',
    attrs: { xmlns: IRS_MEF_NAMESPACE, stateSchemaVersion: opts.stateSchemaVersionNum, schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD' },
    children: [buildLaReturnStateHeader(opts), { tag: 'ReturnDataState', attrs: { documentCnt: 1 }, children: [opts.formDoc] }],
  };
  const submissionXml = serializeXmlDocument(root);
  const submissionSha256 = createHash('sha256').update(submissionXml, 'utf8').digest('hex');
  const zipPackage = buildMefSubmissionZip({
    submissionId: opts.submissionId, manifestXml, submissionXml,
    ...(opts.attachments ? { attachments: opts.attachments } : {}),
    ...(opts.linkedIrsSubmissionXml ? { linkedIrsSubmissionXml: opts.linkedIrsSubmissionXml } : {}),
  });
  return {
    valid: true, submissionId: opts.submissionId, formType: opts.formType, stateSchemaVersionNum: opts.stateSchemaVersionNum,
    schemaStatus: 'DRAFT_PENDING_LDR_TY2026_XSD', linked: Boolean(opts.linkedIrsSubmissionId), taxYear: TAX_YEAR_2026,
    stateResult: opts.stateResult, manifestXml, submissionXml, submissionSha256, zipPackage, issues: opts.issues,
  };
}

function buildIt540CalcInput(input: LouisianaIt540EfileInput): StateIndividualInput {
  return {
    taxYear: TAX_YEAR_2026, filingStatus: input.filingStatus, federal: input.federalResult,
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
    return invalidLaResult({ submissionId: input.submissionId, formType: 'IT-540', stateSchemaVersionNum, linked: Boolean(input.linkedIrsSubmissionId), issues });
  }
  const stateResult = LOUISIANA_STATE_PLUGIN.computeIndividual(buildIt540CalcInput(input));
  return packageLaReturnState({
    ...input, formType: 'IT-540', stateSubmissionTyp, stateSchemaVersionNum,
    formDoc: buildFormIt540Node(input.filingStatus, input.federalResult.agiCents, stateResult), stateResult, issues,
  });
}

/** Generate, preflight-validate, and ZIP-package a TY 2026 Louisiana IT-540B (Nonresident/Part-Year) state MeF submission. */
export function generateLouisianaIt540BMef(input: LouisianaIt540BEfileInput): LouisianaEfileSubmissionResult {
  const stateSchemaVersionNum = resolveTy2026ReturnVersion('IT-540B', input.stateSchemaVersionNum ?? LA_STATE_SCHEMA_VERSION);
  const stateSubmissionTyp = input.stateSubmissionTyp ?? 'LAIT540B';
  const issues: MefValidationIssue[] = [];
  validateCommonLaInput({ ...input, stateSubmissionTyp, stateSchemaVersionNum }, issues);
  if (issues.some((i) => i.severity === 'error')) {
    return invalidLaResult({ submissionId: input.submissionId, formType: 'IT-540B', stateSchemaVersionNum, linked: Boolean(input.linkedIrsSubmissionId), issues });
  }
  const stateResult = input.it540bResult ?? computeLaIt540B(input.it540bInput);
  return packageLaReturnState({
    ...input, formType: 'IT-540B', stateSubmissionTyp, stateSchemaVersionNum,
    formDoc: buildFormIt540BNode(input.it540bInput.filingStatus, stateResult), stateResult, issues,
  });
}
