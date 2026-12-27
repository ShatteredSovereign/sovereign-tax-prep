/**
 * Field readers for sovereign.entity-profile.v1. Normalize in memory only.
 */
import { fail } from '../core/errors.ts';
import { isCalendarDate, isUsStateCode } from '../core/identity.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import {
  DEFAULT_ACCOUNTING_METHOD,
  DEFAULT_FISCAL_YEAR_END,
  ENTITY_PROFILE_SCHEMA_VERSION,
  type EntityProfileAccountingMethod,
  type EntityProfileAddress,
  type EntityProfileEntityType,
  type EntityProfileOwner,
  type EntityProfileStateRegistration,
} from './entity-profile-types.ts';

const MAX_TEXT = 200;
const MAX_OWNERS = 50;
const MAX_STATE_REGS = 51;
const EIN_HYPHEN = /^\d{2}-\d{7}$/;
const EIN_DIGITS = /^\d{9}$/;
const SSN_HYPHEN = /^\d{3}-\d{2}-\d{4}$/;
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

/** Mask an EIN or SSN to `**-***XXXX` using only the last four digits. */
export function maskEntityTin(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.length < 4) return '**-***XXXX';
  return `**-***${digits.slice(-4)}`;
}

/** Mask a state or payroll account number to `****XXXX`. */
export function maskAccountNumber(value: string): string {
  const compact = value.replace(/[^A-Za-z0-9]/g, '');
  if (compact.length === 0) return '****';
  return `****${compact.slice(-4)}`;
}

/** Strip raw TINs and account-like tokens from free text. */
export function redactTinText(text: string): string {
  return text
    .replace(/\b\d{2}-?\d{7}\b/g, (m) => maskEntityTin(m))
    .replace(/\b\d{3}-?\d{2}-?\d{4}\b/g, (m) => maskEntityTin(m))
    .replace(/\b[A-Za-z]{2}-\d{6,}\b/g, (m) => maskAccountNumber(m));
}

/** Require a JSON object root or nested record. */
export function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail('INVALID_INPUT', `${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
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

function aliasedText(
  rec: Record<string, unknown>,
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

function put<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | undefined): void {
  if (value !== undefined) target[key] = value;
}

/** Read schemaVersion, accepting schema as a read alias. */
export function readSchema(rec: Record<string, unknown>): typeof ENTITY_PROFILE_SCHEMA_VERSION {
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
export function readLegalName(rec: Record<string, unknown>): string {
  const name = aliasedText(rec, 'legalName', 'entityName', 'legalName');
  if (name === undefined) fail('INVALID_INPUT', 'legalName is required');
  return name;
}

/** Optional dbaName, with dba as a read alias. */
export function readDbaName(rec: Record<string, unknown>): string | undefined {
  return aliasedText(rec, 'dbaName', 'dba', 'dbaName');
}

/** Optional companyId or clientId string. */
export function readOptionalId(rec: Record<string, unknown>, key: 'companyId' | 'clientId'): string | undefined {
  return optionalText(rec, key, key);
}

function normalizeTin(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (EIN_HYPHEN.test(trimmed)) return trimmed;
  if (EIN_DIGITS.test(trimmed)) return `${trimmed.slice(0, 2)}-${trimmed.slice(2)}`;
  fail('INVALID_INPUT', `${label} is invalid (${maskEntityTin(trimmed)})`);
}

function readTinField(rec: Record<string, unknown>, key: 'ein' | 'tin'): string | undefined {
  const raw = rec[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') fail('INVALID_INPUT', `${key} must be a string`);
  return normalizeTin(raw, key);
}

/** Optional ein/tin; both accepted and required to match after normalization. */
export function readEinTin(rec: Record<string, unknown>): { ein?: string; tin?: string } {
  const ein = readTinField(rec, 'ein');
  const tin = readTinField(rec, 'tin');
  if (ein !== undefined && tin !== undefined && ein !== tin) {
    fail('INVALID_INPUT', `ein and tin must match (${maskEntityTin(ein)})`);
  }
  const out: { ein?: string; tin?: string } = {};
  put(out, 'ein', ein ?? tin);
  put(out, 'tin', tin ?? ein);
  return out;
}

function normalizeEntityTypeToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[-\s]+/g, '_');
}

/** Optional entityType with alias normalization. Unknown values fail closed. */
export function readEntityType(rec: Record<string, unknown>): EntityProfileEntityType | undefined {
  const raw = optionalText(rec, 'entityType', 'entityType');
  if (raw === undefined) return undefined;
  const mapped = ENTITY_TYPE_ALIASES.get(normalizeEntityTypeToken(raw));
  if (mapped === undefined) fail('INVALID_INPUT', `entityType is not a supported sovereign.entity-profile.v1 value: "${raw}"`);
  return mapped;
}

function readUsState(value: string, label: string): string {
  if (!isUsStateCode(value)) fail('INVALID_INPUT', `${label} must be a 2-letter US state or DC code`);
  return value.trim().toUpperCase();
}

function copyUnknownKeys(target: Record<string, unknown>, rec: Record<string, unknown>, known: ReadonlySet<string>): void {
  for (const [key, value] of Object.entries(rec)) {
    if (!known.has(key)) target[key] = value;
  }
}

const ADDRESS_KEYS: ReadonlySet<string> = new Set(['line1', 'line2', 'city', 'state', 'postalCode', 'country', 'street', 'zip']);
const OWNER_KEYS: ReadonlySet<string> = new Set(['name', 'tin', 'ssn', 'ein', 'ownershipPercent', 'role']);
const STATE_REG_KEYS: ReadonlySet<string> = new Set(['state', 'accountType', 'accountNumber', 'registrationId', 'effectiveDate']);

function readAddressObject(rec: Record<string, unknown>): EntityProfileAddress {
  const address: EntityProfileAddress = {};
  put(address, 'line1', aliasedText(rec, 'line1', 'street', 'address.line1'));
  put(address, 'line2', optionalText(rec, 'line2', 'address.line2'));
  put(address, 'city', optionalText(rec, 'city', 'address.city'));
  const state = optionalText(rec, 'state', 'address.state');
  if (state !== undefined) address.state = readUsState(state, 'address.state');
  put(address, 'postalCode', aliasedText(rec, 'postalCode', 'zip', 'address.postalCode'));
  put(address, 'country', optionalText(rec, 'country', 'address.country'));
  copyUnknownKeys(address as unknown as Record<string, unknown>, rec, ADDRESS_KEYS);
  return address;
}

/** Optional address object or plain string fallback. */
export function readAddress(value: unknown): EntityProfileAddress | string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const clean = sanitizeText(value);
    if (clean.length === 0) return undefined;
    if (clean.length > MAX_TEXT) fail('INVALID_INPUT', `address exceeds ${MAX_TEXT} characters`);
    return clean;
  }
  if (typeof value !== 'object' || Array.isArray(value)) fail('INVALID_INPUT', 'address must be an object or string');
  return readAddressObject(value as Record<string, unknown>);
}

/** Optional 2-letter state from state, filingState, or address.state. */
export function readState(
  rec: Record<string, unknown>,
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
export function readFiscalYear(rec: Record<string, unknown>): { fiscalYearEnd: string; fiscalYearStart?: string } {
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
export function readAccountingMethod(rec: Record<string, unknown>): EntityProfileAccountingMethod {
  const raw = aliasedText(rec, 'accountingMethod', 'accountingBasis', 'accountingMethod');
  if (raw === undefined) return DEFAULT_ACCOUNTING_METHOD;
  const token = raw.trim().toLowerCase();
  if (!ACCOUNTING_METHODS.has(token)) fail('INVALID_INPUT', 'accountingMethod must be cash, accrual, or hybrid');
  return token as EntityProfileAccountingMethod;
}

/** Optional taxYear integer 1900-2100. */
export function readTaxYear(rec: Record<string, unknown>): number | undefined {
  const raw = rec['taxYear'];
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < TAX_YEAR_MIN || raw > TAX_YEAR_MAX) {
    fail('INVALID_INPUT', 'taxYear must be an integer from 1900 to 2100');
  }
  return raw;
}

/** Optional NAICS code. */
export function readNaics(rec: Record<string, unknown>): string | undefined {
  const raw = optionalText(rec, 'naicsCode', 'naicsCode');
  if (raw === undefined) return undefined;
  if (!NAICS_RE.test(raw)) fail('INVALID_INPUT', 'naicsCode must be 2 to 6 digits');
  return raw;
}

/** Optional email. */
export function readEmail(rec: Record<string, unknown>): string | undefined {
  const raw = optionalText(rec, 'email', 'email');
  if (raw === undefined) return undefined;
  if (!EMAIL_RE.test(raw)) fail('INVALID_INPUT', 'email is not a valid address');
  return raw;
}

/** Optional phone. */
export function readPhone(rec: Record<string, unknown>): string | undefined {
  const raw = optionalText(rec, 'phone', 'phone');
  if (raw === undefined) return undefined;
  if (!PHONE_RE.test(raw)) fail('INVALID_INPUT', 'phone contains unsupported characters');
  return raw;
}

function normalizeOwnerTin(raw: string): string {
  const trimmed = raw.trim();
  if (SSN_HYPHEN.test(trimmed)) return trimmed;
  if (EIN_HYPHEN.test(trimmed) || EIN_DIGITS.test(trimmed)) return normalizeTin(trimmed, 'owners tin');
  fail('INVALID_INPUT', `owners tin is invalid (${maskEntityTin(trimmed)})`);
}

function ownerTin(rec: Record<string, unknown>): string | undefined {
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
  copyUnknownKeys(owner as unknown as Record<string, unknown>, rec, OWNER_KEYS);
  return owner;
}

/** Optional owners array. Unknown nested keys are ignored for validation and preserved by the caller. */
export function readOwners(value: unknown): readonly EntityProfileOwner[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail('INVALID_INPUT', 'owners must be an array');
  if (value.length > MAX_OWNERS) fail('INVALID_INPUT', `owners exceeds ${MAX_OWNERS} entries`);
  return value.map((item, i) => readOwner(item, i));
}

function requireRegText(rec: Record<string, unknown>, key: string, label: string): string {
  const text = optionalText(rec, key, label);
  if (text === undefined) fail('INVALID_INPUT', `${label} is required`);
  return text;
}

function readStateReg(value: unknown, index: number): EntityProfileStateRegistration {
  const rec = requireRecord(value, `stateRegistrations[${index}]`);
  const state = requireRegText(rec, 'state', `stateRegistrations[${index}].state`);
  const accountType = optionalText(rec, 'accountType', `stateRegistrations[${index}].accountType`) ?? 'state_tax';
  const accountNumber = aliasedText(rec, 'accountNumber', 'registrationId', `stateRegistrations[${index}].accountNumber`);
  if (accountNumber === undefined) fail('INVALID_INPUT', `stateRegistrations[${index}].accountNumber is required`);
  const row: EntityProfileStateRegistration = {
    state: readUsState(state, `stateRegistrations[${index}].state`),
    accountType,
    accountNumber,
  };
  const effectiveDate = optionalText(rec, 'effectiveDate', `stateRegistrations[${index}].effectiveDate`);
  const withDate = effectiveDate === undefined ? row : { ...row, effectiveDate };
  copyUnknownKeys(withDate as unknown as Record<string, unknown>, rec, STATE_REG_KEYS);
  return withDate;
}

function readIdMap(value: unknown, label: string): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined;
  const rec = requireRecord(value, label);
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(rec)) {
    if (typeof item !== 'string') fail('INVALID_INPUT', `${label}.${key} must be a string`);
    const clean = sanitizeText(item);
    if (clean.length === 0) fail('INVALID_INPUT', `${label}.${key} must be a non-empty string`);
    out[key] = clean;
  }
  return out;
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
export function readAccountMaps(rec: Record<string, unknown>): {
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

/** Address line1 for consumers, including a plain-string address fallback. */
export function addressLine1(address: EntityProfileAddress | string | undefined): string | undefined {
  if (address === undefined) return undefined;
  if (typeof address === 'string') return address;
  return address.line1;
}

export { optionalText, put };
