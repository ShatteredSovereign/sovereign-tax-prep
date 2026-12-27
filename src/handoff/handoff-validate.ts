/**
 * Validate a normalized sovereign.tax-handoff.v1 packet and summarize Schedule C lines.
 */
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import type { ScheduleCInput } from '../federal/types.ts';
import { getFederalTaxPack, type TaxYear } from '../tax-packs/registry.ts';
import type {
  SealedTaxHandoffContract,
  TaxHandoffImportOptions,
  TaxHandoffLineMapping,
  TaxHandoffScheduleCSummary,
  TaxHandoffTrialBalanceRow,
} from './handoff-types.ts';
import {
  isLegacyTaxSummary,
  normalizeTaxHandoffV1,
  resolveHandoffSchemaVersion,
  unwrapAccountingEnvelope,
  unrecognizedHandoffMessage,
} from './normalize-handoff.ts';
import { parseMoneyStringToCents, requireRecord, TAX_HANDOFF_SCHEMA_VERSION, verifySealStrict } from './seal.ts';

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

function asHandoffRecord(payload: unknown): Record<string, unknown> {
  return requireRecord(payload, 'Tax handoff payload must be a JSON object');
}

/** Unwrap, version-check, seal-verify, and normalize a v1 handoff packet. */
export function prepareVerifiedV1(raw: unknown): { readonly obj: Record<string, unknown>; readonly payloadSha256: string } {
  const unwrapped = unwrapAccountingEnvelope(asHandoffRecord(raw));
  if (unwrapped['sixColumnTrialBalance'] === undefined && !Array.isArray(unwrapped['trialBalance']) && !isLegacyTaxSummary(unwrapped)) {
    fail('INVALID_INPUT', unrecognizedHandoffMessage(unwrapped));
  }
  resolveHandoffSchemaVersion(unwrapped);
  const payloadSha256 = verifySealStrict(unwrapped);
  return { obj: normalizeTaxHandoffV1(unwrapped), payloadSha256 };
}

/** Validate the sealed v1 structure after normalization. */
export function validateHandoffStructure(payload: unknown, payloadSha256: string): SealedTaxHandoffContract {
  const obj = asHandoffRecord(payload);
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

/** Summarize Schedule C receipts, COGS, and expenses from the tax trial balance. */
export function buildScheduleCSummary(contract: SealedTaxHandoffContract): TaxHandoffScheduleCSummary {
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

/** Build Form 1040 Schedule C input from a trial-balance summary. */
export function buildScheduleCInput(summary: TaxHandoffScheduleCSummary, options: TaxHandoffImportOptions): ScheduleCInput {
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
