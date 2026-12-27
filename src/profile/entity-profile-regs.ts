/**
 * Owners, state registrations, and account-id maps for entity profiles.
 */
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { optionalText, copyUnknownKeys, put, readUsState, requireRecord } from './entity-profile-fields.ts';
import { maskEntityTin } from './entity-profile-mask.ts';
import { recordFromEntries } from './entity-profile-safe.ts';
import type {
  EntityProfileOwner,
  EntityProfileRawDoc,
  EntityProfileStateRegistration,
} from './entity-profile-types.ts';

const MAX_OWNERS = 50;
const MAX_STATE_REGS = 51;
const EIN_HYPHEN = /^\d{2}-\d{7}$/;
const EIN_DIGITS = /^\d{9}$/;
const SSN_HYPHEN = /^\d{3}-\d{2}-\d{4}$/;
const OWNER_KEYS: ReadonlySet<string> = new Set(['name', 'tin', 'ssn', 'ein', 'ownershipPercent', 'role']);
const STATE_REG_KEYS: ReadonlySet<string> = new Set(['state', 'accountType', 'accountNumber', 'registrationId', 'effectiveDate']);

function normalizeTin(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (EIN_HYPHEN.test(trimmed)) return trimmed;
  if (EIN_DIGITS.test(trimmed)) return `${trimmed.slice(0, 2)}-${trimmed.slice(2)}`;
  fail('INVALID_INPUT', `${label} is invalid (${maskEntityTin(trimmed)})`);
}

function normalizeOwnerTin(raw: string): string {
  const trimmed = raw.trim();
  if (SSN_HYPHEN.test(trimmed)) return trimmed;
  if (EIN_HYPHEN.test(trimmed) || EIN_DIGITS.test(trimmed)) return normalizeTin(trimmed, 'owners tin');
  fail('INVALID_INPUT', `owners tin is invalid (${maskEntityTin(trimmed)})`);
}

function ownerTin(rec: EntityProfileRawDoc): string | undefined {
  const raw = rec['tin'] ?? rec['ssn'] ?? rec['ein'];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'owners tin must be a string');
  return normalizeOwnerTin(raw);
}

function readOwnershipPercent(value: unknown, index: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    fail('INVALID_INPUT', `owners[${index}].ownershipPercent must be a number from 0 to 100`);
  }
  return value;
}

function readOwner(value: unknown, index: number): EntityProfileOwner {
  const rec = requireRecord(value, `owners[${index}]`);
  const owner: EntityProfileOwner = { name: optionalText(rec, 'name', `owners[${index}].name`) ?? '' };
  if (owner.name.length === 0) fail('INVALID_INPUT', `owners[${index}].name is required`);
  put(owner, 'tin', ownerTin(rec));
  put(owner, 'ownershipPercent', readOwnershipPercent(rec['ownershipPercent'], index));
  put(owner, 'role', optionalText(rec, 'role', `owners[${index}].role`));
  copyUnknownKeys(owner, rec, OWNER_KEYS);
  return owner;
}

/** Optional owners array. Unknown nested keys are preserved. */
export function readOwners(value: unknown): readonly EntityProfileOwner[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail('INVALID_INPUT', 'owners must be an array');
  if (value.length > MAX_OWNERS) fail('INVALID_INPUT', `owners exceeds ${MAX_OWNERS} entries`);
  return value.map((item, i) => readOwner(item, i));
}

function requireRegText(rec: EntityProfileRawDoc, key: string, label: string): string {
  const text = optionalText(rec, key, label);
  if (text === undefined) fail('INVALID_INPUT', `${label} is required`);
  return text;
}

function aliasedAccountNumber(rec: EntityProfileRawDoc, index: number): string {
  const primary = optionalText(rec, 'accountNumber', `stateRegistrations[${index}].accountNumber`);
  const secondary = optionalText(rec, 'registrationId', 'registrationId');
  if (primary !== undefined && secondary !== undefined && primary !== secondary) {
    fail('INVALID_INPUT', `stateRegistrations[${index}].accountNumber and registrationId must match`);
  }
  const accountNumber = primary ?? secondary;
  if (accountNumber === undefined) fail('INVALID_INPUT', `stateRegistrations[${index}].accountNumber is required`);
  return accountNumber;
}

function readStateReg(value: unknown, index: number): EntityProfileStateRegistration {
  const rec = requireRecord(value, `stateRegistrations[${index}]`);
  const row: EntityProfileStateRegistration = {
    state: readUsState(requireRegText(rec, 'state', `stateRegistrations[${index}].state`), `stateRegistrations[${index}].state`),
    accountType: optionalText(rec, 'accountType', `stateRegistrations[${index}].accountType`) ?? 'state_tax',
    accountNumber: aliasedAccountNumber(rec, index),
  };
  put(row, 'effectiveDate', optionalText(rec, 'effectiveDate', `stateRegistrations[${index}].effectiveDate`));
  copyUnknownKeys(row, rec, STATE_REG_KEYS);
  return row;
}

function cleanMapValue(item: unknown, label: string, key: string): string {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    fail('INVALID_INPUT', `Rejected forbidden key "${key}" in input payload`);
  }
  if (typeof item !== 'string') fail('INVALID_INPUT', `${label}.${key} must be a string`);
  const clean = sanitizeText(item);
  if (clean.length === 0) fail('INVALID_INPUT', `${label}.${key} must be a non-empty string`);
  return clean;
}

function readIdMap(value: unknown, label: string): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined;
  const rec = requireRecord(value, label);
  const entries: Array<readonly [string, string]> = [];
  for (const [key, item] of Object.entries(rec)) {
    entries.push([key, cleanMapValue(item, label, key)]);
  }
  return recordFromEntries(entries) as Record<string, string>;
}

function mapKeyState(key: string): string {
  const token = key.split(/[:_-]/)[0] ?? key;
  return readUsState(token, 'state registration map key');
}

function regsFromMap(
  map: Record<string, string> | undefined,
  accountType: string,
): EntityProfileStateRegistration[] {
  if (map === undefined) return [];
  return Object.entries(map).map(([key, accountNumber]) => ({
    state: mapKeyState(key),
    accountType,
    accountNumber,
  }));
}

/** Optional stateTaxIds / payrollAccountIds maps. */
export function readAccountMaps(rec: EntityProfileRawDoc): {
  stateTaxIds?: Record<string, string>;
  payrollAccountIds?: Record<string, string>;
} {
  const out: { stateTaxIds?: Record<string, string>; payrollAccountIds?: Record<string, string> } = {};
  put(out, 'stateTaxIds', readIdMap(rec['stateTaxIds'], 'stateTaxIds'));
  put(out, 'payrollAccountIds', readIdMap(rec['payrollAccountIds'], 'payrollAccountIds'));
  return out;
}

/** Optional stateRegistrations array, plus map aliases. */
export function readStateRegistrations(
  value: unknown,
  maps: { stateTaxIds?: Record<string, string>; payrollAccountIds?: Record<string, string> },
): readonly EntityProfileStateRegistration[] | undefined {
  const rows: EntityProfileStateRegistration[] = [];
  if (value !== undefined && value !== null) {
    if (!Array.isArray(value)) fail('INVALID_INPUT', 'stateRegistrations must be an array');
    if (value.length > MAX_STATE_REGS) fail('INVALID_INPUT', `stateRegistrations exceeds ${MAX_STATE_REGS} entries`);
    rows.push(...value.map((item, i) => readStateReg(item, i)));
  }
  rows.push(...regsFromMap(maps.stateTaxIds, 'state_tax'));
  rows.push(...regsFromMap(maps.payrollAccountIds, 'payroll'));
  return rows.length === 0 ? undefined : rows;
}
