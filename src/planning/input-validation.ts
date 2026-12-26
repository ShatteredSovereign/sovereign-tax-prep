/**
 * Fail-closed runtime schema validation for Quarterly Estimates and Tax Planning inputs (FM-001, FM-029).
 * Emits structured TaxPrepError('INVALID_INPUT', ...) with missing/invalid field names instead of
 * silently defaulting required fields to zero or crashing with raw JS TypeErrors.
 */
import { fail } from '../core/errors.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { EntityFlowThroughInput } from './flow-through-types.ts';
import type {
  BusinessExitInput,
  CompareScenariosInput,
  EntityComparisonInput,
  QuarterlyEstimatesInput,
  RothConversionInput,
} from './types.ts';

const MIN_TAX_YEAR = 2024;
const MAX_TAX_YEAR = 2030;
const VALID_FILING_STATUSES: ReadonlySet<string> = new Set<FilingStatus>(['single', 'mfj', 'mfs', 'hoh', 'qss']);
const VALID_ENTITY_TYPES: ReadonlySet<string> = new Set(['1120-S', '1065']);

type JsonObj = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is JsonObj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string, hint: string): JsonObj {
  if (!isRecord(value)) {
    fail('INVALID_INPUT', `${label} must be a JSON object. ${hint}`);
  }
  return value;
}

function requireNonEmptyString(obj: JsonObj, key: string, ctx: string): string {
  const val = obj[key];
  if (typeof val !== 'string' || val.trim().length === 0) {
    fail('INVALID_INPUT', `Missing or invalid required string "${ctx}.${key}".`);
  }
  return val;
}

function requireTaxYear(obj: JsonObj, key: string, ctx: string): number {
  const val = obj[key];
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < MIN_TAX_YEAR || val > MAX_TAX_YEAR) {
    fail(
      'INVALID_INPUT',
      `Missing or invalid required "${ctx}.${key}": expected integer between ${String(MIN_TAX_YEAR)} and ${String(MAX_TAX_YEAR)}, received ${String(val)}.`,
    );
  }
  return val;
}

function requireFilingStatus(obj: JsonObj, key: string, ctx: string): FilingStatus {
  const val = obj[key];
  if (typeof val !== 'string' || !VALID_FILING_STATUSES.has(val)) {
    fail(
      'INVALID_INPUT',
      `Missing or invalid required "${ctx}.${key}": expected one of single|mfj|mfs|hoh|qss, received ${String(val)}.`,
    );
  }
  return val as FilingStatus;
}

function requireSafeInt(obj: JsonObj, key: string, ctx: string, nonNegative: boolean): number {
  const val = obj[key];
  const badType = typeof val !== 'number' || !Number.isSafeInteger(val);
  if (badType || (nonNegative && val < 0)) {
    const kind = nonNegative ? 'non-negative finite safe integer cents' : 'finite safe integer cents';
    fail('INVALID_INPUT', `Missing or invalid required "${ctx}.${key}": expected ${kind}, received ${String(val)}.`);
  }
  return val;
}

function requireNonEmptyCentsArray(obj: JsonObj, key: string, ctx: string): readonly number[] {
  const val = obj[key];
  if (!Array.isArray(val) || val.length === 0) {
    fail('INVALID_INPUT', `Missing or invalid required "${ctx}.${key}": expected non-empty array of non-negative integer cents.`);
  }
  for (let i = 0; i < val.length; i++) {
    const item: unknown = val[i];
    if (typeof item !== 'number' || !Number.isSafeInteger(item) || item < 0) {
      fail('INVALID_INPUT', `Invalid "${ctx}.${key}[${String(i)}]": expected non-negative finite safe integer cents, received ${String(item)}.`);
    }
  }
  return val as number[];
}

function validateForm1040Baseline(raw: unknown, ctx: string): void {
  const hint = `Expected a Form1040Input object under "${ctx}" with top-level "taxYear" and "filingStatus".`;
  const obj = requireRecord(raw, ctx, hint);
  requireTaxYear(obj, 'taxYear', ctx);
  requireFilingStatus(obj, 'filingStatus', ctx);
}

/** Validate QuarterlyEstimatesInput fail-closed before computing safe harbor or due dates. */
export function validateQuarterlyEstimatesInput(raw: unknown): QuarterlyEstimatesInput {
  const hint = 'Expected top-level keys: { taxYear, filingStatus, priorYearAgiCents, priorYearTaxCents, currentYearProjectedTaxCents }.';
  const obj = requireRecord(raw, 'estimates input', hint);
  requireTaxYear(obj, 'taxYear', 'estimates');
  requireFilingStatus(obj, 'filingStatus', 'estimates');
  requireSafeInt(obj, 'priorYearAgiCents', 'estimates', false);
  requireSafeInt(obj, 'priorYearTaxCents', 'estimates', true);
  requireSafeInt(obj, 'currentYearProjectedTaxCents', 'estimates', true);
  return obj as unknown as QuarterlyEstimatesInput;
}

/** Validate CompareScenariosInput for "stax plan scenarios". */
export function validateCompareScenariosInput(raw: unknown): CompareScenariosInput {
  const hint = 'Expected top-level keys: { baseline: Form1040Input, scenarios: [{ id, name, input: Form1040Input }] }.';
  const obj = requireRecord(raw, 'plan scenarios input', hint);
  validateForm1040Baseline(obj['baseline'], 'scenarios.baseline');
  const scenarios = obj['scenarios'];
  if (!Array.isArray(scenarios) || scenarios.length === 0) {
    fail('INVALID_INPUT', `Missing or empty "scenarios" array. ${hint}`);
  }
  for (let i = 0; i < scenarios.length; i++) {
    const sc = requireRecord(scenarios[i], `scenarios[${String(i)}]`, hint);
    requireNonEmptyString(sc, 'id', `scenarios[${String(i)}]`);
    requireNonEmptyString(sc, 'name', `scenarios[${String(i)}]`);
    validateForm1040Baseline(sc['input'], `scenarios[${String(i)}].input`);
  }
  return obj as unknown as CompareScenariosInput;
}

/** Validate BusinessExitInput for "stax plan exit". */
export function validateBusinessExitInput(raw: unknown): BusinessExitInput {
  const hint = 'Expected top-level keys: { baseline: Form1040Input, salePricesCents: number[], stockBasisCents: number }.';
  const obj = requireRecord(raw, 'plan exit input', hint);
  validateForm1040Baseline(obj['baseline'], 'exit.baseline');
  requireNonEmptyCentsArray(obj, 'salePricesCents', 'exit');
  requireSafeInt(obj, 'stockBasisCents', 'exit', true);
  return obj as unknown as BusinessExitInput;
}

/** Validate RothConversionInput for "stax plan roth". */
export function validateRothConversionInput(raw: unknown): RothConversionInput {
  const hint = 'Expected top-level keys: { baseline: Form1040Input, customAmountsCents?: number[], targetBracketRatesBps?: number[] }.';
  const obj = requireRecord(raw, 'plan roth input', hint);
  validateForm1040Baseline(obj['baseline'], 'roth.baseline');
  if (obj['customAmountsCents'] !== undefined) {
    requireNonEmptyCentsArray(obj, 'customAmountsCents', 'roth');
  }
  return obj as unknown as RothConversionInput;
}

/** Validate EntityComparisonInput for "stax plan entity". */
export function validateEntityComparisonInput(raw: unknown): EntityComparisonInput {
  const hint = 'Expected top-level keys: { baseline: Form1040Input, netBusinessProfitCents: number, candidateSalariesCents: number[] }.';
  const obj = requireRecord(raw, 'plan entity input', hint);
  validateForm1040Baseline(obj['baseline'], 'entity.baseline');
  requireSafeInt(obj, 'netBusinessProfitCents', 'entity', false);
  requireNonEmptyCentsArray(obj, 'candidateSalariesCents', 'entity');
  return obj as unknown as EntityComparisonInput;
}

function validateFlowThroughOwner(raw: unknown, index: number, hint: string): void {
  const ctx = `flow-through.owners[${String(index)}]`;
  const owner = requireRecord(raw, ctx, hint);
  requireNonEmptyString(owner, 'ownerId', ctx);
  requireNonEmptyString(owner, 'ownerName', ctx);
  requireSafeInt(owner, 'ownershipBps', ctx, true);
  if (typeof owner['isActiveMaterialParticipant'] !== 'boolean') {
    fail('INVALID_INPUT', `Missing or invalid required boolean "${ctx}.isActiveMaterialParticipant".`);
  }
  validateForm1040Baseline(owner['individualBaseline'], `${ctx}.individualBaseline`);
  const est = requireRecord(owner['estimateProfile'], `${ctx}.estimateProfile`, hint);
  requireSafeInt(est, 'priorYearAgiCents', `${ctx}.estimateProfile`, false);
  requireSafeInt(est, 'priorYearTaxCents', `${ctx}.estimateProfile`, true);
}

function validateFlowThroughEntity(raw: unknown, hint: string): void {
  const entity = requireRecord(raw, 'flow-through.entity', hint);
  requireNonEmptyString(entity, 'entityId', 'flow-through.entity');
  requireNonEmptyString(entity, 'entityName', 'flow-through.entity');
  if (typeof entity['entityType'] !== 'string' || !VALID_ENTITY_TYPES.has(entity['entityType'])) {
    fail('INVALID_INPUT', `Missing or invalid "flow-through.entity.entityType": expected "1120-S" or "1065".`);
  }
  requireTaxYear(entity, 'taxYear', 'flow-through.entity');
  const base = requireRecord(entity['baseline'], 'flow-through.entity.baseline', hint);
  requireSafeInt(base, 'ordinaryBusinessIncomeCents', 'flow-through.entity.baseline', false);
}

/** Validate EntityFlowThroughInput for "stax plan flow-through". */
export function validateEntityFlowThroughInput(raw: unknown): EntityFlowThroughInput {
  const hint = 'Expected top-level keys: { entity: LinkedEntityProfile, owners: LinkedOwnerProfile[], scenarios: EntityWhatIfScenario[] }.';
  const obj = requireRecord(raw, 'plan flow-through input', hint);
  validateFlowThroughEntity(obj['entity'], hint);
  const owners = obj['owners'];
  if (!Array.isArray(owners) || owners.length === 0) {
    fail('INVALID_INPUT', `Missing or empty "flow-through.owners" array. ${hint}`);
  }
  for (let i = 0; i < owners.length; i++) validateFlowThroughOwner(owners[i], i, hint);
  const scenarios = obj['scenarios'];
  if (!Array.isArray(scenarios)) {
    fail('INVALID_INPUT', `Missing or invalid "flow-through.scenarios" array. ${hint}`);
  }
  for (let i = 0; i < scenarios.length; i++) {
    const sc = requireRecord(scenarios[i], `flow-through.scenarios[${String(i)}]`, hint);
    requireNonEmptyString(sc, 'id', `flow-through.scenarios[${String(i)}]`);
    requireNonEmptyString(sc, 'name', `flow-through.scenarios[${String(i)}]`);
  }
  return obj as unknown as EntityFlowThroughInput;
}
