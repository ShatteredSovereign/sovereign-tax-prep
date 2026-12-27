/**
 * Masked display, UI autofill, and Form 1040 overlay helpers for entity profiles.
 */
import { fail } from '../core/errors.ts';
import type { Form1040Input, ScheduleCInput, TaxpayerIdentity } from '../federal/types.ts';
import { addressLine1, maskAccountNumber, maskEntityTin } from './entity-profile-mask.ts';
import { assignOwn, recordFromEntries } from './entity-profile-safe.ts';
import type {
  EntityProfile,
  EntityProfileAddress,
  EntityProfileAutofill,
  EntityProfileOwner,
  EntityProfileRawDoc,
  EntityProfileStateRegistration,
  MaskedEntityOwner,
  MaskedEntityProfile,
  MaskedEntityStateRegistration,
} from './entity-profile-types.ts';

const TIN_KEYS: ReadonlySet<string> = new Set(['ein', 'tin', 'ssn', 'ownerTin', 'taxpayerTin']);
const ACCOUNT_KEYS: ReadonlySet<string> = new Set(['accountNumber', 'registrationId']);
const ACCOUNT_MAPS: ReadonlySet<string> = new Set(['stateTaxIds', 'payrollAccountIds']);

function put<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | undefined): void {
  if (value !== undefined) target[key] = value;
}

function maskOwner(owner: EntityProfileOwner): MaskedEntityOwner {
  const masked: MaskedEntityOwner = { name: owner.name };
  if (owner.tin !== undefined) masked.tinMasked = maskEntityTin(owner.tin);
  put(masked, 'ownershipPercent', owner.ownershipPercent);
  put(masked, 'role', owner.role);
  return masked;
}

function maskRegistration(row: EntityProfileStateRegistration): MaskedEntityStateRegistration {
  const masked: MaskedEntityStateRegistration = {
    state: row.state,
    accountType: row.accountType,
    accountNumber: maskAccountNumber(row.accountNumber),
  };
  return row.effectiveDate === undefined ? masked : { ...masked, effectiveDate: row.effectiveDate };
}

function maskAccountMap(map: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(map).map(([key, value]) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        fail('INVALID_INPUT', `Rejected forbidden key "${key}" in input payload`);
      }
      return [key, maskAccountNumber(value)] as const;
    }),
  );
}

function isPlainRecord(value: unknown): value is EntityProfileRawDoc {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function maskUnknownValue(key: string, value: unknown): unknown {
  if (typeof value === 'string' && TIN_KEYS.has(key)) return maskEntityTin(value);
  if (typeof value === 'string' && ACCOUNT_KEYS.has(key)) return maskAccountNumber(value);
  if (ACCOUNT_MAPS.has(key) && isPlainRecord(value)) return maskAccountMap(value as Record<string, string>);
  return maskDeep(value);
}

function maskDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => maskDeep(item));
  if (value === null || typeof value !== 'object') return value;
  return recordFromEntries(
    Object.entries(value as EntityProfileRawDoc).map(([key, child]) => [key, maskUnknownValue(key, child)]),
  );
}

const MASKED_SKIP: ReadonlySet<string> = new Set([
  'ein', 'tin', 'owners', 'stateRegistrations', 'stateTaxIds', 'payrollAccountIds', 'schema',
]);

/** Return a display-safe copy of the profile with every TIN and account number masked. */
export function maskEntityProfile(profile: EntityProfile): MaskedEntityProfile {
  const masked: MaskedEntityProfile = {
    schemaVersion: profile.schemaVersion,
    schema: profile.schemaVersion,
    legalName: profile.legalName,
    fiscalYearEnd: profile.fiscalYearEnd,
    accountingMethod: profile.accountingMethod,
  };
  put(masked, 'dbaName', profile.dbaName);
  put(masked, 'companyId', profile.companyId);
  put(masked, 'clientId', profile.clientId);
  if (profile.ein !== undefined) masked.einMasked = maskEntityTin(profile.ein);
  if (profile.tin !== undefined) masked.tinMasked = maskEntityTin(profile.tin);
  put(masked, 'entityType', profile.entityType);
  put(masked, 'fiscalYearStart', profile.fiscalYearStart);
  put(masked, 'address', profile.address);
  put(masked, 'state', profile.state);
  put(masked, 'taxYear', profile.taxYear);
  put(masked, 'phone', profile.phone);
  put(masked, 'email', profile.email);
  put(masked, 'naicsCode', profile.naicsCode);
  if (profile.stateRegistrations !== undefined) masked.stateRegistrations = profile.stateRegistrations.map(maskRegistration);
  if (profile.stateTaxIds !== undefined) masked.stateTaxIds = maskAccountMap(profile.stateTaxIds);
  if (profile.payrollAccountIds !== undefined) masked.payrollAccountIds = maskAccountMap(profile.payrollAccountIds);
  if (profile.owners !== undefined) masked.owners = profile.owners.map(maskOwner);
  copyMaskedExtras(masked, profile);
  return masked;
}

function copyMaskedExtras(masked: MaskedEntityProfile, profile: EntityProfile): void {
  for (const [key, value] of Object.entries(profile)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      fail('INVALID_INPUT', `Rejected forbidden key "${key}" in input payload`);
    }
    if (MASKED_SKIP.has(key) || key in masked) continue;
    assignOwn(masked, key, maskDeep(value));
  }
}

function asAddress(address: EntityProfileAddress | string | undefined): EntityProfileAddress | undefined {
  if (address === undefined) return undefined;
  if (typeof address === 'string') return { line1: address };
  return address;
}

function streetFromAddress(address: EntityProfileAddress | string | undefined): string | undefined {
  const rec = asAddress(address);
  if (!rec) return undefined;
  const parts = [rec.line1, rec.line2].filter((p): p is string => typeof p === 'string' && p.length > 0);
  return parts.length > 0 ? parts.join(', ') : addressLine1(address);
}

function profileState(profile: EntityProfile): string | undefined {
  if (profile.state !== undefined) return profile.state;
  const rec = asAddress(profile.address);
  return rec?.state;
}

/** Build UI autofill fields from a validated profile. EIN is masked. */
export function entityProfileAutofill(profile: EntityProfile): EntityProfileAutofill {
  const fill: EntityProfileAutofill = { legalName: profile.legalName };
  const address = asAddress(profile.address);
  put(fill, 'dbaName', profile.dbaName);
  if (profile.ein !== undefined) fill.einMasked = maskEntityTin(profile.ein);
  put(fill, 'entityType', profile.entityType);
  put(fill, 'accountingMethod', profile.accountingMethod);
  put(fill, 'streetAddress', streetFromAddress(profile.address));
  put(fill, 'city', address?.city);
  put(fill, 'state', profileState(profile));
  put(fill, 'postalCode', address?.postalCode);
  put(fill, 'naicsCode', profile.naicsCode);
  return fill;
}

function fillBlank(current: string, fallback: string | undefined): string {
  return current.trim() === '' && fallback !== undefined ? fallback : current;
}

function overlayTaxpayer(taxpayer: TaxpayerIdentity, profile: EntityProfile): TaxpayerIdentity {
  const address = asAddress(profile.address);
  const street = streetFromAddress(profile.address);
  return {
    ...taxpayer,
    streetAddress: fillBlank(taxpayer.streetAddress, street),
    city: fillBlank(taxpayer.city, address?.city),
    state: fillBlank(taxpayer.state, profileState(profile)),
    zip: fillBlank(taxpayer.zip, address?.postalCode),
  };
}

function overlayScheduleC(rows: readonly ScheduleCInput[] | undefined, profile: EntityProfile): readonly ScheduleCInput[] | undefined {
  if (rows === undefined) return undefined;
  return rows.map((row) => ({
    ...row,
    businessName: fillBlank(row.businessName, profile.dbaName ?? profile.legalName),
    principalBusinessCode: fillBlank(row.principalBusinessCode, profile.naicsCode),
  }));
}

/** Fill blank Form 1040 address / Schedule C identity fields from an entity profile. */
export function overlayForm1040FromEntityProfile(input: Form1040Input, profile: EntityProfile): Form1040Input {
  return {
    ...input,
    taxpayer: overlayTaxpayer(input.taxpayer, profile),
    ...(input.scheduleC !== undefined ? { scheduleC: overlayScheduleC(input.scheduleC, profile) } : {}),
  };
}

/** Mask a serialized profile document for archives and exports. */
export function maskEntityProfileDocument(doc: EntityProfileRawDoc): EntityProfileRawDoc {
  return maskDeep(doc) as EntityProfileRawDoc;
}
