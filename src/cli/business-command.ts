/**
 * CLI: stax 1120-s <input.json> and stax compute --form 1120-S <input.json>.
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { computeForm1120S, type BusinessIncomeInput } from '../federal/business.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';

function getFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

const FORM_1120S_USAGE = 'Usage: stax 1120-s <input.json> [--json]\nUsage: stax compute --form 1120-S <input.json> [--json]';

function isJsonPathToken(token: string, previous: string | undefined): boolean {
  if (token.startsWith('-')) return false;
  return previous !== '--form';
}

function findJsonPath(args: readonly string[]): string | undefined {
  for (let i = 1; i < args.length; i += 1) {
    const token = args[i];
    if (token !== undefined && isJsonPathToken(token, args[i - 1])) return token;
  }
  return undefined;
}

function loadBusinessJson(filePath: string): Record<string, unknown> {
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    fail('INVALID_INPUT', `Input file is not valid JSON: ${filePath}`);
  }
  assertSafeJsonObject(parsed);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('INVALID_INPUT', 'Form 1120-S input must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  if (typeof v !== 'string' || v.trim() === '') fail('INVALID_INPUT', `Form 1120-S input.${key} must be a non-empty string`);
  return v.trim();
}

function optionalIdentityString(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') fail('INVALID_INPUT', `Form 1120-S input.${key} must be a string`);
  return v.trim();
}

function requireCents(obj: Record<string, unknown>, key: string): number {
  const v = obj[key];
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    fail('INVALID_INPUT', `Form 1120-S input.${key} must be integer cents`);
  }
  return v;
}

function optionalCents(obj: Record<string, unknown>, key: string): number | undefined {
  if (obj[key] === undefined) return undefined;
  return requireCents(obj, key);
}

function parseOwners(raw: unknown): BusinessIncomeInput['owners'] {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) fail('INVALID_INPUT', 'Form 1120-S input.owners must be an array');
  return raw.map((item, i) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      fail('INVALID_INPUT', `Form 1120-S owners[${String(i)}] must be an object`);
    }
    const o = item as Record<string, unknown>;
    const ownershipBps = o['ownershipBps'];
    if (typeof ownershipBps !== 'number' || !Number.isSafeInteger(ownershipBps)) {
      fail('INVALID_INPUT', `Form 1120-S owners[${String(i)}].ownershipBps must be an integer`);
    }
    return {
      name: requireString(o, 'name'),
      tin: optionalIdentityString(o, 'tin'),
      ownershipBps,
    };
  });
}

const OPTIONAL_CENTS_KEYS = [
  'returnsAndAllowancesCents',
  'costOfGoodsSoldCents',
  'officerCompensationCents',
  'salariesAndWagesCents',
  'rentExpenseCents',
  'depreciationForm4562Cents',
  'otherDeductionsCents',
] as const;

function optionalCentsFields(obj: Record<string, unknown>): Partial<BusinessIncomeInput> {
  const extra: Record<string, number> = {};
  for (const key of OPTIONAL_CENTS_KEYS) {
    const value = optionalCents(obj, key);
    if (value !== undefined) extra[key] = value;
  }
  return extra;
}

function unwrapBusinessDocument(obj: Record<string, unknown>): Record<string, unknown> {
  const nested = obj['input'];
  if (nested !== null && typeof nested === 'object' && !Array.isArray(nested) && obj['form'] === '1120-S') {
    return nested as Record<string, unknown>;
  }
  return obj;
}

function parseBusinessInput(obj: Record<string, unknown>): BusinessIncomeInput {
  const rec = unwrapBusinessDocument(obj);
  const taxYear = rec['taxYear'];
  if (typeof taxYear !== 'number' || !Number.isSafeInteger(taxYear)) {
    fail('INVALID_INPUT', 'Form 1120-S input.taxYear must be an integer');
  }
  const owners = parseOwners(rec['owners']);
  return {
    taxYear: getFederalTaxPack(taxYear).meta.taxYear,
    entityName: requireString(rec, 'entityName'),
    ein: optionalIdentityString(rec, 'ein'),
    grossReceiptsCents: requireCents(rec, 'grossReceiptsCents'),
    ...optionalCentsFields(rec),
    ...(owners !== undefined ? { owners } : {}),
  };
}

/** True when compute was invoked for Form 1120-S. */
export function isForm1120SRequest(args: readonly string[]): boolean {
  const form = (getFlagValue(args, '--form') ?? '').replaceAll('-', '').toUpperCase();
  return form === '1120S';
}

/** Execute `stax 1120-s` / `stax compute --form 1120-S` and return JSON. */
export function execute1120SCommand(args: readonly string[]): string {
  const filePath = findJsonPath(args);
  if (!filePath) fail('INVALID_INPUT', FORM_1120S_USAGE);
  const result = computeForm1120S(parseBusinessInput(loadBusinessJson(filePath)));
  return JSON.stringify(result, null, 2);
}

