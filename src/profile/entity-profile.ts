/**
 * Fail-closed reader for the Sovereign Suite shared entity-profile.json
 * (`sovereign.entity-profile.v1`). Zero network I/O. EIN/SSN values are never
 * copied into error messages; callers that print identifiers must mask them.
 * Unknown root and nested keys are preserved (Version-Invariant Exchange).
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import {
  optionalText,
  put,
  readAccountingMethod,
  readAddress,
  readDbaName,
  readEinTin,
  readEmail,
  readEntityType,
  readFiscalYear,
  readLegalName,
  readNaics,
  readPhone,
  readSchema,
  readState,
  readTaxYear,
  requireRecord,
} from './entity-profile-fields.ts';
import { maskAccountNumber, maskEntityTin, redactTinText } from './entity-profile-mask.ts';
import { readAccountMaps, readOwners, readStateRegistrations } from './entity-profile-regs.ts';
import {
  ENTITY_PROFILE_SCHEMA_VERSION,
  MAX_ENTITY_PROFILE_BYTES,
  type EntityProfile,
  type EntityProfileRawDoc,
} from './entity-profile-types.ts';
import { rememberEntityProfileSource } from './entity-profile-write.ts';

export { maskAccountNumber, maskEntityTin, redactTinText };

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function overlayIdentity(profile: EntityProfile, rec: EntityProfileRawDoc): void {
  profile.schemaVersion = readSchema(rec);
  profile.schema = ENTITY_PROFILE_SCHEMA_VERSION;
  profile.legalName = readLegalName(rec);
  put(profile, 'dbaName', readDbaName(rec));
  put(profile, 'companyId', optionalText(rec, 'companyId', 'companyId'));
  put(profile, 'clientId', optionalText(rec, 'clientId', 'clientId'));
  const tins = readEinTin(rec);
  put(profile, 'ein', tins.ein);
  put(profile, 'tin', tins.tin);
  put(profile, 'entityType', readEntityType(rec));
}

function overlayBooks(profile: EntityProfile, rec: EntityProfileRawDoc): void {
  const address = readAddress(rec['address']);
  put(profile, 'address', address);
  put(profile, 'state', readState(rec, address));
  const fiscal = readFiscalYear(rec);
  profile.fiscalYearEnd = fiscal.fiscalYearEnd;
  put(profile, 'fiscalYearStart', fiscal.fiscalYearStart);
  profile.accountingMethod = readAccountingMethod(rec);
  put(profile, 'taxYear', readTaxYear(rec));
}

function overlayContacts(profile: EntityProfile, rec: EntityProfileRawDoc): void {
  put(profile, 'phone', readPhone(rec));
  put(profile, 'email', readEmail(rec));
  put(profile, 'naicsCode', readNaics(rec));
  put(profile, 'owners', readOwners(rec['owners']));
  const maps = readAccountMaps(rec);
  put(profile, 'stateTaxIds', maps.stateTaxIds);
  put(profile, 'payrollAccountIds', maps.payrollAccountIds);
  put(profile, 'stateRegistrations', readStateRegistrations(rec['stateRegistrations'], maps));
}

/** Parse and validate a decoded entity-profile JSON value. Fail-closed. */
export function parseEntityProfile(value: unknown): EntityProfile {
  if (value === null) fail('INVALID_INPUT', 'entity-profile.json must be a JSON object');
  assertSafeJsonObject(value);
  const rec = requireRecord(value, 'entity-profile.json');
  const profile = cloneJson(rec) as EntityProfile;
  overlayIdentity(profile, rec);
  overlayBooks(profile, rec);
  overlayContacts(profile, rec);
  rememberEntityProfileSource(profile, rec);
  return profile;
}

/** Parse entity-profile.json text. Invalid JSON fails closed without echoing file contents. */
export function parseEntityProfileText(raw: string): EntityProfile {
  if (Buffer.byteLength(raw, 'utf8') > MAX_ENTITY_PROFILE_BYTES) {
    fail('INVALID_INPUT', `entity-profile.json exceeds ${MAX_ENTITY_PROFILE_BYTES} bytes`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    fail('INVALID_INPUT', 'entity-profile.json is not valid JSON');
  }
  return parseEntityProfile(parsed);
}
