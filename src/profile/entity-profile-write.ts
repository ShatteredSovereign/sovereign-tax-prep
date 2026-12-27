/**
 * Version-Invariant Exchange writer for sovereign.entity-profile.v1.
 * Emits schemaVersion and preserves unknown keys plus original disk spellings.
 */
import { writeJsonAtomic } from '../storage/fs-atomic.ts';
import { assignOwn } from './entity-profile-safe.ts';
import {
  ENTITY_PROFILE_SCHEMA_VERSION,
  type EntityProfile,
  type EntityProfileRawDoc,
} from './entity-profile-types.ts';

const SOURCE_DOCS = new WeakMap<object, EntityProfileRawDoc>();

const CANONICAL_WRITE_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion', 'legalName', 'dbaName', 'companyId', 'clientId', 'ein', 'tin',
  'entityType', 'fiscalYearEnd', 'accountingMethod', 'address', 'state', 'taxYear',
  'stateRegistrations',
]);

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Remember the original on-disk document so writers do not rewrite sibling spellings. */
export function rememberEntityProfileSource(profile: EntityProfile, source: EntityProfileRawDoc): void {
  SOURCE_DOCS.set(profile, cloneJson(source));
}

function overlayCanonical(target: EntityProfileRawDoc, profile: EntityProfile, source: EntityProfileRawDoc): void {
  target['schemaVersion'] = ENTITY_PROFILE_SCHEMA_VERSION;
  target['legalName'] = profile.legalName;
  overlayIfPresent(target, 'dbaName', profile.dbaName);
  overlayIfPresent(target, 'companyId', profile.companyId);
  overlayIfPresent(target, 'clientId', profile.clientId);
  overlayTin(target, source, profile);
  overlayEntityType(target, source, profile);
  overlayFiscal(target, source, profile);
  overlayAccounting(target, source, profile);
  if (profile.address !== undefined) target['address'] = cloneJson(profile.address);
  overlayIfPresent(target, 'state', profile.state);
  overlayIfPresent(target, 'taxYear', profile.taxYear);
}

function overlayIfPresent(target: EntityProfileRawDoc, key: string, value: unknown): void {
  if (value !== undefined) assignOwn(target, key, value);
}

function overlayTin(target: EntityProfileRawDoc, source: EntityProfileRawDoc, profile: EntityProfile): void {
  if (profile.ein === undefined) return;
  if (typeof source['ein'] === 'string') return;
  if (typeof source['tin'] === 'string') return;
  target['ein'] = profile.ein;
}

function overlayEntityType(
  target: EntityProfileRawDoc,
  source: EntityProfileRawDoc,
  profile: EntityProfile,
): void {
  if (typeof source['entityType'] === 'string') return;
  if (profile.entityType !== undefined) target['entityType'] = profile.entityType;
}

function overlayFiscal(target: EntityProfileRawDoc, source: EntityProfileRawDoc, profile: EntityProfile): void {
  if (typeof source['fiscalYearEnd'] === 'string' || typeof source['fiscalYearStart'] === 'string') return;
  target['fiscalYearEnd'] = profile.fiscalYearEnd;
}

function overlayAccounting(
  target: EntityProfileRawDoc,
  source: EntityProfileRawDoc,
  profile: EntityProfile,
): void {
  if (typeof source['accountingMethod'] === 'string' || typeof source['accountingBasis'] === 'string') return;
  target['accountingMethod'] = profile.accountingMethod;
}

function shouldCopyProfileKey(key: string, out: EntityProfileRawDoc): boolean {
  if (key === 'schema') return false;
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') return false;
  return CANONICAL_WRITE_KEYS.has(key) || out[key] === undefined;
}

function fromProfile(profile: EntityProfile): EntityProfileRawDoc {
  const out: EntityProfileRawDoc = {
    schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
    legalName: profile.legalName,
    fiscalYearEnd: profile.fiscalYearEnd,
    accountingMethod: profile.accountingMethod,
  };
  for (const key of Object.keys(profile)) {
    if (shouldCopyProfileKey(key, out)) assignOwn(out, key, cloneJson(profile[key]));
  }
  out['schemaVersion'] = ENTITY_PROFILE_SCHEMA_VERSION;
  return out;
}

/**
 * Serialize a parsed profile for disk. Unknown keys stay verbatim.
 * Original entityType / EIN / fiscal / accounting spellings are kept unless absent.
 */
export function serializeEntityProfile(profile: EntityProfile): EntityProfileRawDoc {
  const source = SOURCE_DOCS.get(profile);
  if (source === undefined) return fromProfile(profile);
  const out = cloneJson(source);
  overlayCanonical(out, profile, source);
  return out;
}

/** Apply a legalName edit and return a new serialized document. */
export function serializeEntityProfileEdit(
  profile: EntityProfile,
  edits: { readonly legalName?: string; readonly entityType?: string },
): EntityProfileRawDoc {
  const out = serializeEntityProfile(profile);
  if (edits.legalName !== undefined) out['legalName'] = edits.legalName;
  if (edits.entityType !== undefined) out['entityType'] = edits.entityType;
  out['schemaVersion'] = ENTITY_PROFILE_SCHEMA_VERSION;
  return out;
}

/** Atomically write a serialized entity profile. */
export function writeEntityProfileFile(filePath: string, profile: EntityProfile): void {
  writeJsonAtomic(filePath, serializeEntityProfile(profile));
}
