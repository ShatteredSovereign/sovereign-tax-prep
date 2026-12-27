/**
 * Fail-closed reader for the Sovereign Suite shared entity-profile.json
 * (`sovereign.entity-profile.v1`). Zero network I/O. EIN/SSN values are never
 * copied into error messages; callers that print identifiers must mask them.
 */
import { fail } from '../core/errors.ts';
import { digitsOnly, isCalendarDate, isUsStateCode } from '../core/identity.ts';
import { assertSafeJsonObject, sanitizeText } from '../core/sanitizer.ts';
import {
  ENTITY_PROFILE_SCHEMA_VERSION,
  type EntityProfile,
  type EntityProfileAccountingMethod,
  type EntityProfileAddress,
  type EntityProfileEntityType,
  type EntityProfileOwner,
  type EntityProfileStateRegistration,
} from './entity-profile-types.ts';

const MAX_TEXT = 200;
const MAX_OWNERS = 50;
const MAX_STATE_REGS = 51;
const EIN_DIGITS = 9;
const NAICS_RE = /^[0-9]{2,6}$/;
const FISCAL_MM_DD = /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+0-9().\-\s]{7,32}$/;

const ENTITY_TYPES: ReadonlySet<string> = new Set([
  'sole_prop', 'llc_single', 'llc_multi', 'partnership', 's_corp', 'c_corp', 'nonprofit',
]);
const ACCOUNTING_METHODS: ReadonlySet<string> = new Set(['cash', 'accrual']);
const ROOT_KEYS: ReadonlySet<string> = new Set([
  'schema', 'schemaVersion', 'legalName', 'dbaName', 'ein', 'entityType', 'fiscalYearEnd',
  'accountingMethod', 'address', 'phone', 'email', 'naicsCode', 'stateRegistrations', 'owners',
]);
const ADDRESS_KEYS: ReadonlySet<string> = new Set(['line1', 'line2', 'city', 'state', 'postalCode']);
const OWNER_KEYS: ReadonlySet<string> = new Set(['name', 'tin', 'ssn', 'ein', 'ownershipPercent', 'role']);
const STATE_REG_KEYS: ReadonlySet<string> = new Set(['state', 'registrationId', 'accountNumber']);

/** Mask an EIN or SSN to `**-***XXXX` using only the last four digits. */
export function maskEntityTin(value: string): string {
  const digits = digitsOnly(value);
  if (digits.length < 4) return '**-***XXXX';
  return `**-***${digits.slice(-4)}`;
}

/** Strip raw 9-digit TINs from free text so logs and errors cannot leak them. */
export function redactTinText(text: string): string {
  return text
    .replace(/\b\d{2}-?\d{7}\b/g, (m) => maskEntityTin(m))
    .replace(/\b\d{3}-?\d{2}-?\d{4}\b/g, (m) => maskEntityTin(m));
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail('INVALID_INPUT', `${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function rejectUnknownKeys(rec: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(rec)) {
    if (!allowed.has(key)) fail('INVALID_INPUT', `${label} contains unknown field "${key}"`);
  }
}

function optionalText(rec: Record<string, unknown>, key: string, label: string): string | undefined {
  const value = rec[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') fail('INVALID_INPUT', `${label} must be a string`);
  const clean = sanitizeText(value);
  if (clean.length === 0) return undefined;
  if (clean.length > MAX_TEXT) fail('INVALID_INPUT', `${label} exceeds ${MAX_TEXT} characters`);
  return clean;
}

function requireText(rec: Record<string, unknown>, key: string, label: string): string {
  const text = optionalText(rec, key, label);
  if (text === undefined) fail('INVALID_INPUT', `${label} is required`);
  return text;
}

function put<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | undefined): void {
  if (value !== undefined) target[key] = value;
}

function readSchema(rec: Record<string, unknown>): typeof ENTITY_PROFILE_SCHEMA_VERSION {
  const schema = rec['schema'];
  const schemaVersion = rec['schemaVersion'];
  if (schema !== undefined && schemaVersion !== undefined && schema !== schemaVersion) {
    fail('INVALID_INPUT', 'schema and schemaVersion must match');
  }
  const value = schema ?? schemaVersion;
  if (value !== ENTITY_PROFILE_SCHEMA_VERSION) {
    fail('INVALID_INPUT', `Unsupported entity profile schema; expected ${ENTITY_PROFILE_SCHEMA_VERSION}`);
  }
  return ENTITY_PROFILE_SCHEMA_VERSION;
}

function readEin(rec: Record<string, unknown>): string | undefined {
  const raw = rec['ein'];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'ein must be a 9-digit EIN string');
  const digits = digitsOnly(raw);
  if (digits.length !== EIN_DIGITS) fail('INVALID_INPUT', `ein must be a 9-digit EIN (${maskEntityTin(raw)})`);
  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
}

function readEntityType(rec: Record<string, unknown>): EntityProfileEntityType | undefined {
  const raw = optionalText(rec, 'entityType', 'entityType');
  if (raw === undefined) return undefined;
  if (!ENTITY_TYPES.has(raw)) fail('INVALID_INPUT', 'entityType is not a supported sovereign.entity-profile.v1 value');
  return raw as EntityProfileEntityType;
}

function readAccountingMethod(rec: Record<string, unknown>): EntityProfileAccountingMethod | undefined {
  const raw = optionalText(rec, 'accountingMethod', 'accountingMethod');
  if (raw === undefined) return undefined;
  if (!ACCOUNTING_METHODS.has(raw)) fail('INVALID_INPUT', 'accountingMethod must be cash or accrual');
  return raw as EntityProfileAccountingMethod;
}

function readFiscalYearEnd(rec: Record<string, unknown>): string | undefined {
  const raw = optionalText(rec, 'fiscalYearEnd', 'fiscalYearEnd');
  if (raw === undefined) return undefined;
  if (FISCAL_MM_DD.test(raw) || isCalendarDate(raw)) return raw;
  fail('INVALID_INPUT', 'fiscalYearEnd must be MM-DD or a real YYYY-MM-DD calendar date');
}

function readNaics(rec: Record<string, unknown>): string | undefined {
  const raw = optionalText(rec, 'naicsCode', 'naicsCode');
  if (raw === undefined) return undefined;
  if (!NAICS_RE.test(raw)) fail('INVALID_INPUT', 'naicsCode must be 2 to 6 digits');
  return raw;
}

function readEmail(rec: Record<string, unknown>): string | undefined {
  const raw = optionalText(rec, 'email', 'email');
  if (raw === undefined) return undefined;
  if (!EMAIL_RE.test(raw)) fail('INVALID_INPUT', 'email is not a valid address');
  return raw;
}

function readPhone(rec: Record<string, unknown>): string | undefined {
  const raw = optionalText(rec, 'phone', 'phone');
  if (raw === undefined) return undefined;
  if (!PHONE_RE.test(raw)) fail('INVALID_INPUT', 'phone contains unsupported characters');
  return raw;
}

function readAddressState(rec: Record<string, unknown>): string | undefined {
  const state = optionalText(rec, 'state', 'address.state');
  if (state === undefined) return undefined;
  if (!isUsStateCode(state)) fail('INVALID_INPUT', 'address.state must be a 2-letter US state or DC code');
  return state.toUpperCase();
}

function readAddress(value: unknown): EntityProfileAddress | undefined {
  if (value === undefined || value === null) return undefined;
  const rec = requireRecord(value, 'address');
  rejectUnknownKeys(rec, ADDRESS_KEYS, 'address');
  const address: EntityProfileAddress = {};
  put(address, 'line1', optionalText(rec, 'line1', 'address.line1'));
  put(address, 'line2', optionalText(rec, 'line2', 'address.line2'));
  put(address, 'city', optionalText(rec, 'city', 'address.city'));
  put(address, 'state', readAddressState(rec));
  put(address, 'postalCode', optionalText(rec, 'postalCode', 'address.postalCode'));
  return address;
}

function ownerTin(rec: Record<string, unknown>): string | undefined {
  const raw = rec['tin'] ?? rec['ssn'] ?? rec['ein'];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'owners tin must be a string');
  const digits = digitsOnly(raw);
  if (digits.length !== EIN_DIGITS) fail('INVALID_INPUT', `owners tin must be 9 digits (${maskEntityTin(raw)})`);
  return digits;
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
  rejectUnknownKeys(rec, OWNER_KEYS, `owners[${index}]`);
  const owner: EntityProfileOwner = { name: requireText(rec, 'name', `owners[${index}].name`) };
  put(owner, 'tin', ownerTin(rec));
  put(owner, 'ownershipPercent', readOwnershipPercent(rec['ownershipPercent'], index));
  put(owner, 'role', optionalText(rec, 'role', `owners[${index}].role`));
  return owner;
}

function readOwners(value: unknown): readonly EntityProfileOwner[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail('INVALID_INPUT', 'owners must be an array');
  if (value.length > MAX_OWNERS) fail('INVALID_INPUT', `owners exceeds ${MAX_OWNERS} entries`);
  return value.map((item, i) => readOwner(item, i));
}

function readStateReg(value: unknown, index: number): EntityProfileStateRegistration {
  if (typeof value === 'string') {
    if (!isUsStateCode(value)) fail('INVALID_INPUT', `stateRegistrations[${index}] must be a US state or DC code`);
    return { state: value.trim().toUpperCase() };
  }
  const rec = requireRecord(value, `stateRegistrations[${index}]`);
  rejectUnknownKeys(rec, STATE_REG_KEYS, `stateRegistrations[${index}]`);
  const state = requireText(rec, 'state', `stateRegistrations[${index}].state`);
  if (!isUsStateCode(state)) fail('INVALID_INPUT', `stateRegistrations[${index}].state must be a US state or DC code`);
  const registrationId = optionalText(rec, 'registrationId', `stateRegistrations[${index}].registrationId`)
    ?? optionalText(rec, 'accountNumber', `stateRegistrations[${index}].accountNumber`);
  return { state: state.toUpperCase(), ...(registrationId !== undefined ? { registrationId } : {}) };
}

function readStateRegistrations(value: unknown): readonly EntityProfileStateRegistration[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail('INVALID_INPUT', 'stateRegistrations must be an array');
  if (value.length > MAX_STATE_REGS) fail('INVALID_INPUT', `stateRegistrations exceeds ${MAX_STATE_REGS} entries`);
  return value.map((item, i) => readStateReg(item, i));
}

/** Parse and validate a decoded entity-profile JSON value. Fail-closed. */
export function parseEntityProfile(value: unknown): EntityProfile {
  assertSafeJsonObject(value);
  const rec = requireRecord(value, 'entity-profile.json');
  rejectUnknownKeys(rec, ROOT_KEYS, 'entity-profile.json');
  const profile: EntityProfile = {
    schema: readSchema(rec),
    legalName: requireText(rec, 'legalName', 'legalName'),
  };
  put(profile, 'dbaName', optionalText(rec, 'dbaName', 'dbaName'));
  put(profile, 'ein', readEin(rec));
  put(profile, 'entityType', readEntityType(rec));
  put(profile, 'fiscalYearEnd', readFiscalYearEnd(rec));
  put(profile, 'accountingMethod', readAccountingMethod(rec));
  put(profile, 'address', readAddress(rec['address']));
  put(profile, 'phone', readPhone(rec));
  put(profile, 'email', readEmail(rec));
  put(profile, 'naicsCode', readNaics(rec));
  put(profile, 'stateRegistrations', readStateRegistrations(rec['stateRegistrations']));
  put(profile, 'owners', readOwners(rec['owners']));
  return profile;
}

/** Parse entity-profile.json text. Invalid JSON fails closed without echoing file contents. */
export function parseEntityProfileText(raw: string): EntityProfile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    fail('INVALID_INPUT', 'entity-profile.json is not valid JSON');
  }
  return parseEntityProfile(parsed);
}
