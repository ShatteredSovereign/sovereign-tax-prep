/**
 * Field readers for sovereign.entity-profile.v1. Normalize in memory only.
 */
import { fail } from '../core/errors.ts';
import { isCalendarDate, isUsStateCode } from '../core/identity.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { maskEntityTin } from './entity-profile-mask.ts';
import { assignOwn } from './entity-profile-safe.ts';
import {
  DEFAULT_ACCOUNTING_METHOD,
  DEFAULT_FISCAL_YEAR_END,
  ENTITY_PROFILE_SCHEMA_VERSION,
  type EntityProfileAccountingMethod,
  type EntityProfileAddress,
  type EntityProfileEntityType,
  type EntityProfileRawDoc,
} from './entity-profile-types.ts';

const MAX_TEXT = 200;
const EIN_HYPHEN = /^\d{2}-\d{7}$/;
const EIN_DIGITS = /^\d{9}$/;
const FISCAL_MM_DD = /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+0-9().\-\s]{7,32}$/;
const NAICS_RE = /^[0-9]{2,6}$/;
const TAX_YEAR_MIN = 1900;
const TAX_YEAR_MAX = 2100;

const ENTITY_TYPE_ALIASES: ReadonlyMap<string, EntityProfileEntityType> = new Map([
  ['smllc', 'smllc'], ['llc', 'smllc'], ['llc_single', 'smllc'], ['single_member_llc', 'smllc'],
  ['single_member', 'smllc'], ['disregarded_entity', 'smllc'],
  ['llc_multi', 'llc_multi'], ['multi_member_llc', 'llc_multi'], ['llc_partnership', 'llc_multi'],
  ['s_corp', 's_corp'], ['scorp', 's_corp'], ['s_corporation', 's_corp'],
  ['c_corp', 'c_corp'], ['ccorp', 'c_corp'], ['c_corporation', 'c_corp'], ['corporation', 'c_corp'],
  ['sole_prop', 'sole_prop'], ['sole_proprietor', 'sole_prop'], ['sole_proprietorship', 'sole_prop'],
  ['partnership', 'partnership'], ['nonprofit', 'nonprofit'], ['trust', 'trust'],
  ['individual', 'individual'], ['estate', 'estate'],
]);
const ACCOUNTING_METHODS: ReadonlySet<string> = new Set(['cash', 'accrual', 'hybrid']);
const ADDRESS_KEYS: ReadonlySet<string> = new Set(['line1', 'line2', 'city', 'state', 'postalCode', 'country', 'street', 'zip']);

/** Require a JSON object root or nested record. */
export function requireRecord(value: unknown, label: string): EntityProfileRawDoc {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail('INVALID_INPUT', `${label} must be a JSON object`);
  }
  return value as EntityProfileRawDoc;
}

/** Read an optional trimmed string field. */
export function optionalText(rec: EntityProfileRawDoc, key: string, label: string): string | undefined {
  const value = rec[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') fail('INVALID_INPUT', `${label} must be a string`);
  const clean = sanitizeText(value);
  if (clean.length === 0) return undefined;
  if (clean.length > MAX_TEXT) fail('INVALID_INPUT', `${label} exceeds ${MAX_TEXT} characters`);
  return clean;
}

function aliasedText(
  rec: EntityProfileRawDoc,
  canonical: string,
  alias: string,
  label: string,
): string | undefined {
  const primary = optionalText(rec, canonical, label);
  const secondary = optionalText(rec, alias, alias);
  if (primary !== undefined && secondary !== undefined && primary !== secondary) {
    fail('INVALID_INPUT', `${label} and ${alias} must match`);
  }
  return primary ?? secondary;
}

/** Copy a defined value onto a typed profile object. */
export function put<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | undefined): void {
  if (value !== undefined) target[key] = value;
}

/** Read schemaVersion, accepting schema as a read alias. */
export function readSchema(rec: EntityProfileRawDoc): typeof ENTITY_PROFILE_SCHEMA_VERSION {
  const schema = rec['schema'];
  const schemaVersion = rec['schemaVersion'];
  if (schema !== undefined && schemaVersion !== undefined && schema !== schemaVersion) {
    fail('INVALID_INPUT', 'schema and schemaVersion must match');
  }
  const value = schemaVersion ?? schema;
  if (value !== ENTITY_PROFILE_SCHEMA_VERSION) {
    fail('INVALID_INPUT', `Unsupported entity profile schema; expected ${ENTITY_PROFILE_SCHEMA_VERSION}`);
  }
  return ENTITY_PROFILE_SCHEMA_VERSION;
}

/** Required non-empty legalName, with entityName as a read alias. */
export function readLegalName(rec: EntityProfileRawDoc): string {
  const name = aliasedText(rec, 'legalName', 'entityName', 'legalName');
  if (name === undefined) fail('INVALID_INPUT', 'legalName is required');
  return name;
}

/** Optional dbaName, with dba as a read alias. */
export function readDbaName(rec: EntityProfileRawDoc): string | undefined {
  return aliasedText(rec, 'dbaName', 'dba', 'dbaName');
}

function normalizeTin(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (EIN_HYPHEN.test(trimmed)) return trimmed;
  if (EIN_DIGITS.test(trimmed)) return `${trimmed.slice(0, 2)}-${trimmed.slice(2)}`;
  fail('INVALID_INPUT', `${label} is invalid (${maskEntityTin(trimmed)})`);
}

function readTinField(rec: EntityProfileRawDoc, key: 'ein' | 'tin'): string | undefined {
  const raw = rec[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') fail('INVALID_INPUT', `${key} must be a string`);
  return normalizeTin(raw, key);
}

function asProfileRecord(value: unknown): EntityProfileRawDoc | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as EntityProfileRawDoc;
}

function readTaxIdsRecord(rec: EntityProfileRawDoc): EntityProfileRawDoc | undefined {
  const taxIds = rec['taxIds'];
  if (taxIds === undefined || taxIds === null) return undefined;
  const nested = asProfileRecord(taxIds);
  if (nested === undefined) fail('INVALID_INPUT', 'taxIds must be a JSON object');
  return nested;
}

function readTaxIdsTin(rec: EntityProfileRawDoc, key: 'ein' | 'tin'): string | undefined {
  const taxIds = readTaxIdsRecord(rec);
  if (taxIds === undefined) return undefined;
  const direct = readTinField(taxIds, key);
  if (direct !== undefined) return direct;
  if (key !== 'ein') return undefined;
  const upper = taxIds['EIN'];
  if (upper === undefined || upper === null || upper === '') return undefined;
  if (typeof upper !== 'string') fail('INVALID_INPUT', 'taxIds.EIN must be a string');
  return normalizeTin(upper, 'taxIds.EIN');
}

function firstConsistentTin(values: readonly (string | undefined)[], label: string): string | undefined {
  let found: string | undefined;
  for (const value of values) {
    if (value === undefined) continue;
    if (found !== undefined && found !== value) {
      fail('INVALID_INPUT', `${label} values must match (${maskEntityTin(found)})`);
    }
    found = value;
  }
  return found;
}

/** Optional ein/tin, including nested taxIds.ein; sources must match after normalization. */
export function readEinTin(rec: EntityProfileRawDoc): { ein?: string; tin?: string } {
  const ein = firstConsistentTin(
    [readTaxIdsTin(rec, 'ein'), readTinField(rec, 'ein'), readTaxIdsTin(rec, 'tin'), readTinField(rec, 'tin')],
    'ein',
  );
  const tin = firstConsistentTin([readTinField(rec, 'tin'), readTaxIdsTin(rec, 'tin'), ein], 'tin');
  const out: { ein?: string; tin?: string } = {};
  put(out, 'ein', ein);
  put(out, 'tin', tin);
  return out;
}

function normalizeEntityTypeToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[-\s]+/g, '_');
}

/** Optional entityType with alias normalization. Unknown values fail closed. */
export function readEntityType(rec: EntityProfileRawDoc): EntityProfileEntityType | undefined {
  const raw = optionalText(rec, 'entityType', 'entityType');
  if (raw === undefined) return undefined;
  const mapped = ENTITY_TYPE_ALIASES.get(normalizeEntityTypeToken(raw));
  if (mapped === undefined) fail('INVALID_INPUT', `entityType is not a supported sovereign.entity-profile.v1 value: "${raw}"`);
  return mapped;
}

/** Validate a 2-letter US state or DC code. */
export function readUsState(value: string, label: string): string {
  if (!isUsStateCode(value)) fail('INVALID_INPUT', `${label} must be a 2-letter US state or DC code`);
  return value.trim().toUpperCase();
}

/** Copy unknown nested keys onto a typed object, skipping known keys. */
export function copyUnknownKeys(target: EntityProfileRawDoc, rec: EntityProfileRawDoc, known: ReadonlySet<string>): void {
  for (const [key, value] of Object.entries(rec)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      fail('INVALID_INPUT', `Rejected forbidden key "${key}" in input payload`);
    }
    if (!known.has(key)) assignOwn(target, key, value);
  }
}

function readAddressObject(rec: EntityProfileRawDoc): EntityProfileAddress {
  const address: EntityProfileAddress = {};
  put(address, 'line1', aliasedText(rec, 'line1', 'street', 'address.line1'));
  put(address, 'line2', optionalText(rec, 'line2', 'address.line2'));
  put(address, 'city', optionalText(rec, 'city', 'address.city'));
  const state = optionalText(rec, 'state', 'address.state');
  if (state !== undefined) address.state = readUsState(state, 'address.state');
  put(address, 'postalCode', aliasedText(rec, 'postalCode', 'zip', 'address.postalCode'));
  put(address, 'country', optionalText(rec, 'country', 'address.country'));
  copyUnknownKeys(address, rec, ADDRESS_KEYS);
  return address;
}

function readAddressString(value: string): string | undefined {
  const clean = sanitizeText(value);
  if (clean.length === 0) return undefined;
  if (clean.length > MAX_TEXT) fail('INVALID_INPUT', `address exceeds ${MAX_TEXT} characters`);
  return clean;
}

/** Optional address object or plain string fallback. */
export function readAddress(value: unknown): EntityProfileAddress | string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return readAddressString(value);
  if (typeof value !== 'object' || Array.isArray(value)) fail('INVALID_INPUT', 'address must be an object or string');
  return readAddressObject(requireRecord(value, 'address'));
}

/** Optional 2-letter state from state, filingState, or address.state. */
export function readState(
  rec: EntityProfileRawDoc,
  address: EntityProfileAddress | string | undefined,
): string | undefined {
  const direct = aliasedText(rec, 'state', 'filingState', 'state');
  if (direct !== undefined) return readUsState(direct, 'state');
  if (address !== undefined && typeof address !== 'string' && address.state !== undefined) return address.state;
  return undefined;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function reduceFiscalToken(raw: string, label: string): string {
  if (FISCAL_MM_DD.test(raw)) return raw;
  if (isCalendarDate(raw)) return raw.slice(5);
  fail('INVALID_INPUT', `${label} must be MM-DD or a real YYYY-MM-DD calendar date`);
}

function dayBeforeMmDd(mmDd: string): string {
  const month = Number(mmDd.slice(0, 2));
  const day = Number(mmDd.slice(3, 5));
  const dt = new Date(Date.UTC(2001, month - 1, day));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return `${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** Optional fiscalYearEnd MM-DD; fiscalYearStart maps to the day before start. */
export function readFiscalYear(rec: EntityProfileRawDoc): { fiscalYearEnd: string; fiscalYearStart?: string } {
  const endRaw = optionalText(rec, 'fiscalYearEnd', 'fiscalYearEnd');
  const startRaw = optionalText(rec, 'fiscalYearStart', 'fiscalYearStart');
  const start = startRaw === undefined ? undefined : reduceFiscalToken(startRaw, 'fiscalYearStart');
  if (endRaw !== undefined) {
    const out: { fiscalYearEnd: string; fiscalYearStart?: string } = { fiscalYearEnd: reduceFiscalToken(endRaw, 'fiscalYearEnd') };
    put(out, 'fiscalYearStart', start);
    return out;
  }
  if (start !== undefined) return { fiscalYearEnd: dayBeforeMmDd(start), fiscalYearStart: start };
  return { fiscalYearEnd: DEFAULT_FISCAL_YEAR_END };
}

/** Optional accountingMethod with accountingBasis alias; default accrual. */
export function readAccountingMethod(rec: EntityProfileRawDoc): EntityProfileAccountingMethod {
  const raw = aliasedText(rec, 'accountingMethod', 'accountingBasis', 'accountingMethod');
  if (raw === undefined) return DEFAULT_ACCOUNTING_METHOD;
  const token = raw.trim().toLowerCase();
  if (!ACCOUNTING_METHODS.has(token)) fail('INVALID_INPUT', 'accountingMethod must be cash, accrual, or hybrid');
  return token as EntityProfileAccountingMethod;
}

/** Optional taxYear integer 1900-2100. */
export function readTaxYear(rec: EntityProfileRawDoc): number | undefined {
  const raw = rec['taxYear'];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < TAX_YEAR_MIN || raw > TAX_YEAR_MAX) {
    fail('INVALID_INPUT', 'taxYear must be an integer from 1900 to 2100');
  }
  return raw;
}

/** Optional NAICS code. */
export function readNaics(rec: EntityProfileRawDoc): string | undefined {
  const raw = optionalText(rec, 'naicsCode', 'naicsCode');
  if (raw === undefined) return undefined;
  if (!NAICS_RE.test(raw)) fail('INVALID_INPUT', 'naicsCode must be 2 to 6 digits');
  return raw;
}

/** Optional email. */
export function readEmail(rec: EntityProfileRawDoc): string | undefined {
  const raw = optionalText(rec, 'email', 'email');
  if (raw === undefined) return undefined;
  if (!EMAIL_RE.test(raw)) fail('INVALID_INPUT', 'email is not a valid address');
  return raw;
}

/** Optional phone. */
export function readPhone(rec: EntityProfileRawDoc): string | undefined {
  const raw = optionalText(rec, 'phone', 'phone');
  if (raw === undefined) return undefined;
  if (!PHONE_RE.test(raw)) fail('INVALID_INPUT', 'phone contains unsupported characters');
  return raw;
}
