/**
 * Sealed sovereign.tax-handoff.v1 Importer for sovereign-tax-prep.
 *
 * Maps verified 6-column trial balance rows and entity metadata from
 * sovereign-accounting directly into Form 1040 + Schedule C + State inputs.
 */
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type {
  FilingMode,
  Form1040Input,
  Form1040Result,
  ScheduleCInput,
  TaxpayerIdentity,
  W2Input,
} from '../federal/types.ts';
import { getStatePlugin } from '../states/catalog.ts';
import type { StateIndividualResult } from '../states/types.ts';
import { getFederalTaxPack, type TaxYear } from '../tax-packs/registry.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import {
  TAX_HANDOFF_SCHEMA_VERSION,
  decodeHandoffObject,
  parseMoneyStringToCents,
  requireRecord,
  verifySealStrict,
  verifyTaxHandoffSeal,
} from './seal.ts';
import {
  importLegacyTaxSummary,
  isLegacyTaxSummary,
  normalizeTaxHandoffV1,
  resolveHandoffSchemaVersion,
  unwrapAccountingEnvelope,
  unrecognizedHandoffMessage,
} from './normalize-handoff.ts';

export { TAX_HANDOFF_SCHEMA_VERSION, verifyTaxHandoffSeal };

/** Serialized 6-column trial balance row inside sovereign.tax-handoff.v1. */
export interface TaxHandoffTrialBalanceRow {
  readonly account: string;
  readonly name: string;
  readonly class: string;
  readonly unadjusted: string;
  readonly aje: string;
  readonly rje: string;
  readonly tje: string;
  readonly adjusted: string;
  readonly tax: string;
}

/** Account-to-tax-line mapping carried in sovereign.tax-handoff.v1. */
export interface TaxHandoffLineMapping {
  readonly account: string;
  readonly taxLine: string;
}

/** Validated shape of a sealed sovereign.tax-handoff.v1 contract. */
export interface SealedTaxHandoffContract {
  readonly schemaVersion: typeof TAX_HANDOFF_SCHEMA_VERSION;
  readonly tier: string;
  readonly entity: { readonly name: string; readonly ein?: string };
  readonly taxYear: TaxYear;
  readonly generatedAt: string;
  readonly booksHeadHash: string;
  readonly sixColumnTrialBalance: {
    readonly asOf: string | null;
    readonly unadjustedBalanced: boolean;
    readonly adjustedBalanced: boolean;
    readonly taxBalanced: boolean;
    readonly rows: readonly TaxHandoffTrialBalanceRow[];
  };
  readonly taxLineMappings: readonly TaxHandoffLineMapping[];
  readonly integrity: {
    readonly algorithm: 'rfc8785-sha256';
    readonly payloadSha256: string;
  };
}

/** Options for converting a verified tax handoff into a Form 1040 input. */
export interface TaxHandoffImportOptions {
  readonly filingStatus?: FilingStatus;
  readonly filingMode?: FilingMode;
  readonly taxpayer?: TaxpayerIdentity;
  readonly principalBusinessCode?: string;
  readonly isSstb?: boolean;
  readonly stateCode?: string;
  readonly w2s?: readonly W2Input[];
  readonly stateWithheldCents?: Cents;
}

/** Schedule C tie-out summary derived from the 6-column tax trial balance. */
export interface TaxHandoffScheduleCSummary {
  readonly businessName: string;
  readonly grossReceiptsCents: Cents;
  readonly returnsAndAllowancesCents: Cents;
  readonly costOfGoodsSoldCents: Cents;
  readonly operatingExpensesCents: Cents;
  readonly netProfitCents: Cents;
  readonly mappedLineCount: number;
}

/** Verified tax handoff mapped into sovereign-tax-prep Form 1040 input structures. */
export interface ImportedTaxHandoff {
  readonly schemaVersion: typeof TAX_HANDOFF_SCHEMA_VERSION;
  readonly verifiedSealSha256: string;
  readonly booksHeadHash: string;
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly scheduleCSummary: TaxHandoffScheduleCSummary;
  readonly form1040Input: Form1040Input;
}

/** Combined Federal Form 1040 + State return computed from a sealed tax handoff. */
export interface TaxHandoffReturnBundle {
  readonly handoff: ImportedTaxHandoff;
  readonly federal: Form1040Result;
  readonly state: StateIndividualResult | null;
}

function validateTrialBalanceField(obj: Record<string, unknown>): SealedTaxHandoffContract['sixColumnTrialBalance'] {
  const tbRec = requireRecord(obj['sixColumnTrialBalance'], 'Tax handoff is missing sixColumnTrialBalance');
  if (tbRec['taxBalanced'] !== true || tbRec['adjustedBalanced'] !== true) {
    fail('INVALID_INPUT', 'Tax handoff trial balance is not balanced across adjusted and tax columns');
  }
  if (!Array.isArray(tbRec['rows'])) {
    fail('INVALID_INPUT', 'Tax handoff sixColumnTrialBalance.rows must be an array');
  }
  return {
    asOf: typeof tbRec['asOf'] === 'string' ? tbRec['asOf'] : null,
    unadjustedBalanced: tbRec['unadjustedBalanced'] === true,
    adjustedBalanced: true,
    taxBalanced: true,
    rows: tbRec['rows'] as TaxHandoffTrialBalanceRow[],
  };
}

function validateEntityAndYear(obj: Record<string, unknown>): { readonly entityName: string; readonly ein?: string; readonly taxYear: TaxYear } {
  const entRec = requireRecord(obj['entity'], 'Tax handoff is missing entity metadata');
  const entityName = entRec['name'];
  if (typeof entityName !== 'string' || entityName.trim().length === 0) {
    fail('INVALID_INPUT', 'Tax handoff entity.name must be a non-empty string');
  }
  const taxYear = obj['taxYear'];
  if (typeof taxYear !== 'number' || !Number.isSafeInteger(taxYear)) {
    fail('INVALID_INPUT', 'Tax handoff taxYear must be an integer');
  }
  const pack = getFederalTaxPack(taxYear);
  const ein = typeof entRec['ein'] === 'string' ? entRec['ein'] : undefined;
  return { entityName: entityName.trim(), ...(ein !== undefined ? { ein } : {}), taxYear: pack.meta.taxYear };
}

function prepareVerifiedV1(raw: Record<string, unknown>): { readonly obj: Record<string, unknown>; readonly payloadSha256: string } {
  const unwrapped = unwrapAccountingEnvelope(raw);
  if (unwrapped['sixColumnTrialBalance'] === undefined && !Array.isArray(unwrapped['trialBalance']) && !isLegacyTaxSummary(unwrapped)) {
    fail('INVALID_INPUT', unrecognizedHandoffMessage(unwrapped));
  }
  resolveHandoffSchemaVersion(unwrapped);
  const payloadSha256 = verifySealStrict(unwrapped);
  return { obj: normalizeTaxHandoffV1(unwrapped), payloadSha256 };
}

function validateHandoffStructure(obj: Record<string, unknown>, payloadSha256: string): SealedTaxHandoffContract {
  const sv = obj['schemaVersion'];
  if (sv !== TAX_HANDOFF_SCHEMA_VERSION) {
    const got = typeof sv === 'string' ? sv : 'missing';
    fail('INVALID_INPUT', `Unsupported tax handoff schemaVersion: expected "${TAX_HANDOFF_SCHEMA_VERSION}", got "${got}"`);
  }
  const sixColumnTrialBalance = validateTrialBalanceField(obj);
  const { entityName, ein, taxYear } = validateEntityAndYear(obj);
  const mappings = Array.isArray(obj['taxLineMappings']) ? (obj['taxLineMappings'] as TaxHandoffLineMapping[]) : [];
  return {
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    tier: typeof obj['tier'] === 'string' ? obj['tier'] : 'business',
    entity: { name: entityName, ...(ein !== undefined ? { ein } : {}) },
    taxYear,
    generatedAt: typeof obj['generatedAt'] === 'string' ? obj['generatedAt'] : '',
    booksHeadHash: typeof obj['booksHeadHash'] === 'string' ? obj['booksHeadHash'] : '',
    sixColumnTrialBalance,
    taxLineMappings: mappings,
    integrity: { algorithm: 'rfc8785-sha256', payloadSha256 },
  };
}

function isCogsAccount(row: TaxHandoffTrialBalanceRow, taxLine: string | undefined): boolean {
  if (taxLine !== undefined && /cogs|cost of goods|schedule c line 4\b/i.test(taxLine)) return true;
  return row.account.startsWith('5') && /cost of goods|cogs/i.test(row.name);
}

function isReturnsAccount(row: TaxHandoffTrialBalanceRow, taxLine: string | undefined): boolean {
  if (taxLine !== undefined && /returns|allowances|schedule c line 2\b/i.test(taxLine)) return true;
  return /returns|allowances|discounts/i.test(row.name);
}

interface ScheduleCAccumulator {
  grossReceiptsCents: number;
  returnsAndAllowancesCents: number;
  costOfGoodsSoldCents: number;
  operatingExpensesCents: number;
  mappedLineCount: number;
}

function accumulateExpenseRow(
  acc: ScheduleCAccumulator,
  row: TaxHandoffTrialBalanceRow,
  taxLine: string | undefined,
  taxCents: Cents,
): void {
  if (isReturnsAccount(row, taxLine) && taxCents > 0) acc.returnsAndAllowancesCents += taxCents;
  else if (isCogsAccount(row, taxLine)) acc.costOfGoodsSoldCents += taxCents;
  else acc.operatingExpensesCents += taxCents;
}

function accumulateRow(acc: ScheduleCAccumulator, row: TaxHandoffTrialBalanceRow, taxLine: string | undefined): void {
  const taxCents = parseMoneyStringToCents(row.tax, `row.${row.account}.tax`);
  if (taxLine !== undefined) acc.mappedLineCount += 1;
  if (row.class === 'R') {
    if (taxCents < 0) acc.grossReceiptsCents += -taxCents;
    else if (taxCents > 0) acc.returnsAndAllowancesCents += taxCents;
    return;
  }
  if (row.class === 'X') accumulateExpenseRow(acc, row, taxLine, taxCents);
}

function buildScheduleCSummary(contract: SealedTaxHandoffContract): TaxHandoffScheduleCSummary {
  const mappingLookup = new Map(contract.taxLineMappings.map((m) => [m.account, m.taxLine]));
  const acc: ScheduleCAccumulator = {
    grossReceiptsCents: 0,
    returnsAndAllowancesCents: 0,
    costOfGoodsSoldCents: 0,
    operatingExpensesCents: 0,
    mappedLineCount: 0,
  };
  for (const row of contract.sixColumnTrialBalance.rows) {
    accumulateRow(acc, row, mappingLookup.get(row.account));
  }
  const netProfitCents =
    acc.grossReceiptsCents - acc.returnsAndAllowancesCents - acc.costOfGoodsSoldCents - acc.operatingExpensesCents;
  return { businessName: contract.entity.name, ...acc, netProfitCents };
}

function defaultTaxpayerForEntity(entityName: string): TaxpayerIdentity {
  const parts = entityName.split(/\s+/);
  return {
    firstName: parts[0] ?? 'Taxpayer',
    lastName: parts.length > 1 ? parts.slice(1).join(' ') : 'Owner',
    ssn: '123-45-6789',
    dob: '1980-01-01',
    streetAddress: '100 Harbor Blvd',
    city: 'Lake Charles',
    state: 'LA',
    zip: '70601',
  };
}

function buildScheduleCInput(summary: TaxHandoffScheduleCSummary, options: TaxHandoffImportOptions): ScheduleCInput {
  return {
    businessName: summary.businessName,
    principalBusinessCode: options.principalBusinessCode ?? '541990',
    grossReceiptsCents: summary.grossReceiptsCents,
    ...(summary.returnsAndAllowancesCents > 0 ? { returnsAndAllowancesCents: summary.returnsAndAllowancesCents } : {}),
    ...(summary.costOfGoodsSoldCents > 0 ? { costOfGoodsSoldCents: summary.costOfGoodsSoldCents } : {}),
    operatingExpensesCents: Math.max(0, summary.operatingExpensesCents),
    ...(options.isSstb !== undefined ? { isSstb: options.isSstb } : {}),
  };
}

function importedFromLegacy(obj: Record<string, unknown>, options: TaxHandoffImportOptions): ImportedTaxHandoff {
  const legacy = importLegacyTaxSummary(obj, options);
  return {
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    verifiedSealSha256: legacy.verifiedSealSha256,
    booksHeadHash: legacy.booksHeadHash,
    taxYear: legacy.taxYear,
    entityName: legacy.entityName,
    scheduleCSummary: legacy.scheduleCSummary,
    form1040Input: legacy.form1040Input,
  };
}

/** Verifies a sealed `sovereign.tax-handoff.v1` JSON packet and maps it into Form 1040 + Schedule C input. */
export function importTaxHandoff(payload: unknown, options: TaxHandoffImportOptions = {}): ImportedTaxHandoff {
  const decoded = unwrapAccountingEnvelope(decodeHandoffObject(payload));
  if (isLegacyTaxSummary(decoded)) return importedFromLegacy(decoded, options);
  const prepared = prepareVerifiedV1(decoded);
  const contract = validateHandoffStructure(prepared.obj, prepared.payloadSha256);
  const scheduleCSummary = buildScheduleCSummary(contract);
  const form1040Input: Form1040Input = {
    taxYear: contract.taxYear,
    filingStatus: options.filingStatus ?? 'single',
    filingMode: options.filingMode ?? 'diy',
    taxpayer: options.taxpayer ?? defaultTaxpayerForEntity(contract.entity.name),
    ...(options.w2s !== undefined ? { w2s: options.w2s } : {}),
    scheduleC: [buildScheduleCInput(scheduleCSummary, options)],
  };
  return {
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    verifiedSealSha256: contract.integrity.payloadSha256,
    booksHeadHash: contract.booksHeadHash,
    taxYear: contract.taxYear,
    entityName: contract.entity.name,
    scheduleCSummary,
    form1040Input,
  };
}

/** Verifies a sealed `sovereign.tax-handoff.v1` packet and computes Federal Form 1040 + optional State return. */
export function computeReturnFromTaxHandoff(
  payload: unknown,
  options: TaxHandoffImportOptions = {},
): TaxHandoffReturnBundle {
  const handoff = importTaxHandoff(payload, options);
  const federal = computeForm1040(handoff.form1040Input);
  const stateCode = options.stateCode?.trim().toUpperCase();
  const state = stateCode
    ? getStatePlugin(stateCode).computeIndividual({
        taxYear: handoff.taxYear,
        filingStatus: handoff.form1040Input.filingStatus,
        federal,
        ...(options.stateWithheldCents !== undefined ? { stateWithheldCents: options.stateWithheldCents } : {}),
      })
    : null;
  return { handoff, federal, state };
}
