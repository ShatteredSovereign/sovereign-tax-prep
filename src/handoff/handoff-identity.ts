/**
 * Populate entity legal name, EIN, and structured address from a tax handoff
 * and optional sovereign.entity-profile.v1. Never fabricates IRS PII.
 */
import { digitsOnly } from '../core/identity.ts';
import type { TaxpayerIdentity } from '../federal/types.ts';
import type { EntityProfile } from '../profile/entity-profile-types.ts';

/** Structured postal address copied from a handoff or entity profile. */
export interface StructuredHandoffAddress {
  readonly line1?: string;
  readonly line2?: string;
  readonly city?: string;
  readonly state?: string;
  readonly postalCode?: string;
  readonly country?: string;
}

/** Identity fields resolved for a handoff import, with omitted IRS identifiers listed. */
export interface HandoffIdentity {
  readonly legalName: string;
  readonly ein: string;
  readonly address: StructuredHandoffAddress;
  readonly missingFields: readonly string[];
  readonly warnings: readonly string[];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function readText(obj: Record<string, unknown> | undefined, key: string): string | undefined {
  if (obj === undefined) return undefined;
  const value = obj[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function firstText(values: readonly (string | undefined)[]): string | undefined {
  for (const value of values) {
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

function readEinFromTaxIds(obj: Record<string, unknown>): string | undefined {
  const taxIds = asRecord(obj['taxIds']);
  return firstText([readText(taxIds, 'ein'), readText(taxIds, 'EIN')]);
}

function readHandoffEin(obj: Record<string, unknown>): string | undefined {
  const entity = asRecord(obj['entity']);
  return firstText([
    readEinFromTaxIds(obj),
    readText(entity, 'ein'),
    readText(obj, 'ein'),
    entity !== undefined ? readEinFromTaxIds(entity) : undefined,
  ]);
}

function readProfileEin(profile: EntityProfile | undefined): string | undefined {
  if (profile === undefined) return undefined;
  const taxIds = asRecord(profile['taxIds']);
  return firstText([readText(taxIds, 'ein'), readText(taxIds, 'EIN'), profile.ein]);
}

function readHandoffLegalName(obj: Record<string, unknown>): string | undefined {
  const entity = asRecord(obj['entity']);
  return firstText([
    readText(obj, 'legalName'),
    readText(entity, 'legalName'),
    readText(entity, 'name'),
    readText(obj, 'entityName'),
  ]);
}

function putAddressField(
  target: { -readonly [K in keyof StructuredHandoffAddress]?: string },
  key: keyof StructuredHandoffAddress,
  value: string | undefined,
): void {
  if (value !== undefined) target[key] = value;
}

function addressFromUnknown(value: unknown): StructuredHandoffAddress {
  if (typeof value === 'string' && value.trim() !== '') return { line1: value.trim() };
  const rec = asRecord(value);
  if (rec === undefined) return {};
  const address: { -readonly [K in keyof StructuredHandoffAddress]?: string } = {};
  putAddressField(address, 'line1', firstText([readText(rec, 'line1'), readText(rec, 'street'), readText(rec, 'streetAddress')]));
  putAddressField(address, 'line2', readText(rec, 'line2'));
  putAddressField(address, 'city', readText(rec, 'city'));
  putAddressField(address, 'state', firstText([readText(rec, 'state'), readText(rec, 'region')]));
  putAddressField(address, 'postalCode', firstText([readText(rec, 'postalCode'), readText(rec, 'zip')]));
  putAddressField(address, 'country', readText(rec, 'country'));
  return address;
}

function mergeAddress(primary: StructuredHandoffAddress, fallback: StructuredHandoffAddress): StructuredHandoffAddress {
  return {
    ...(firstText([primary.line1, fallback.line1]) !== undefined ? { line1: firstText([primary.line1, fallback.line1]) } : {}),
    ...(firstText([primary.line2, fallback.line2]) !== undefined ? { line2: firstText([primary.line2, fallback.line2]) } : {}),
    ...(firstText([primary.city, fallback.city]) !== undefined ? { city: firstText([primary.city, fallback.city]) } : {}),
    ...(firstText([primary.state, fallback.state]) !== undefined ? { state: firstText([primary.state, fallback.state]) } : {}),
    ...(firstText([primary.postalCode, fallback.postalCode]) !== undefined
      ? { postalCode: firstText([primary.postalCode, fallback.postalCode]) }
      : {}),
    ...(firstText([primary.country, fallback.country]) !== undefined ? { country: firstText([primary.country, fallback.country]) } : {}),
  };
}

function readHandoffAddress(obj: Record<string, unknown>): StructuredHandoffAddress {
  const entity = asRecord(obj['entity']);
  const profile = asRecord(obj['profile']);
  return mergeAddress(
    mergeAddress(addressFromUnknown(obj['address']), addressFromUnknown(entity?.['address'])),
    mergeAddress(addressFromUnknown(profile?.['address']), domicileAddress(profile)),
  );
}

function domicileAddress(source: EntityProfile | Record<string, unknown> | undefined): StructuredHandoffAddress {
  if (source === undefined) return {};
  const domicile = firstText([
    typeof source['domicile'] === 'string' ? source['domicile'].trim() : undefined,
    typeof source['state'] === 'string' ? source['state'].trim() : undefined,
  ]);
  return domicile === undefined || domicile === '' ? {} : { state: domicile };
}

function pushIfMissing(missingFields: string[], field: string, present: boolean): void {
  if (!present) missingFields.push(field);
}

function collectMissing(
  legalName: string,
  ein: string,
  address: StructuredHandoffAddress,
  formIsBusiness: boolean,
): { readonly missingFields: string[]; readonly warnings: string[] } {
  const missingFields: string[] = [];
  pushIfMissing(missingFields, 'legalName', legalName !== '');
  if (formIsBusiness) pushIfMissing(missingFields, 'ein', ein !== '');
  pushIfMissing(missingFields, 'address.line1', address.line1 !== undefined);
  pushIfMissing(missingFields, 'address.city', address.city !== undefined);
  pushIfMissing(missingFields, 'address.state', address.state !== undefined);
  pushIfMissing(missingFields, 'address.postalCode', address.postalCode !== undefined);
  const warnings = missingFields.length > 0
    ? [`Missing identity fields omitted rather than fabricated: ${missingFields.join(', ')}`]
    : [];
  return { missingFields, warnings };
}

function asHandoffRecord(payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return {};
  return payload as Record<string, unknown>;
}

/** Resolve legal name, EIN, and address. Profile values fill gaps; nothing is invented. */
export function resolveHandoffIdentity(
  payload: unknown,
  profile: EntityProfile | undefined,
  formIsBusiness: boolean,
): HandoffIdentity {
  const obj = asHandoffRecord(payload);
  const legalName = firstText([profile?.legalName, readHandoffLegalName(obj)]) ?? '';
  const ein = firstText([readProfileEin(profile), readHandoffEin(obj)]) ?? '';
  const address = mergeAddress(
    mergeAddress(addressFromUnknown(profile?.address), domicileAddress(profile)),
    readHandoffAddress(obj),
  );
  const missing = collectMissing(legalName, ein, address, formIsBusiness);
  return { legalName, ein, address, missingFields: missing.missingFields, warnings: missing.warnings };
}

function looksLikeSsn(tin: string): boolean {
  const digits = digitsOnly(tin);
  if (digits.length !== 9) return false;
  return !/^\d{2}-\d{7}$/.test(tin.trim());
}

function splitPersonName(legalName: string): { readonly firstName: string; readonly lastName: string } {
  const parts = legalName.split(/\s+/).filter((part) => part !== '');
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0] ?? '', lastName: '' };
  return { firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') };
}

function ssnFromProfile(profile: EntityProfile | undefined): string {
  const tin = profile?.tin;
  if (tin === undefined || tin === '') return '';
  if (profile?.ein !== undefined && digitsOnly(tin) === digitsOnly(profile.ein)) return '';
  return looksLikeSsn(tin) ? tin : '';
}

function taxpayerNameSource(identity: HandoffIdentity, profile: EntityProfile | undefined): string {
  return profile?.owners?.[0]?.name ?? identity.legalName;
}

/** Build a Form 1040 taxpayer block from resolved identity. Missing PII stays empty. */
export function taxpayerFromHandoffIdentity(
  identity: HandoffIdentity,
  profile: EntityProfile | undefined,
  supplied: TaxpayerIdentity | undefined,
): TaxpayerIdentity {
  if (supplied !== undefined) return supplied;
  const names = splitPersonName(taxpayerNameSource(identity, profile));
  return {
    firstName: names.firstName,
    lastName: names.lastName,
    ssn: ssnFromProfile(profile),
    dob: '',
    streetAddress: identity.address.line1 ?? '',
    city: identity.address.city ?? '',
    state: identity.address.state ?? '',
    zip: identity.address.postalCode ?? '',
  };
}

/** Collect Form 1040 identity gaps that are not already listed on the entity identity. */
export function missingForm1040IdentityFields(taxpayer: TaxpayerIdentity): readonly string[] {
  const missing: string[] = [];
  if (taxpayer.ssn.trim() === '') missing.push('taxpayer.ssn');
  if (taxpayer.dob.trim() === '') missing.push('taxpayer.dob');
  if (taxpayer.streetAddress.trim() === '') missing.push('taxpayer.streetAddress');
  if (taxpayer.city.trim() === '') missing.push('taxpayer.city');
  if (taxpayer.state.trim() === '') missing.push('taxpayer.state');
  if (taxpayer.zip.trim() === '') missing.push('taxpayer.zip');
  return missing;
}
