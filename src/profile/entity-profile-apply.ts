/**
 * Masked display, UI autofill, and Form 1040 overlay helpers for entity profiles.
 */
import type { Form1040Input, ScheduleCInput, TaxpayerIdentity } from '../federal/types.ts';
import type {
  EntityProfile,
  EntityProfileAddress,
  EntityProfileAutofill,
  EntityProfileOwner,
  MaskedEntityOwner,
  MaskedEntityProfile,
} from './entity-profile-types.ts';
import { maskEntityTin } from './entity-profile.ts';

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

/** Return a display-safe copy of the profile with every TIN masked. */
export function maskEntityProfile(profile: EntityProfile): MaskedEntityProfile {
  const masked: MaskedEntityProfile = { schema: profile.schema, legalName: profile.legalName };
  put(masked, 'dbaName', profile.dbaName);
  if (profile.ein !== undefined) masked.einMasked = maskEntityTin(profile.ein);
  put(masked, 'entityType', profile.entityType);
  put(masked, 'fiscalYearEnd', profile.fiscalYearEnd);
  put(masked, 'accountingMethod', profile.accountingMethod);
  put(masked, 'address', profile.address);
  put(masked, 'phone', profile.phone);
  put(masked, 'email', profile.email);
  put(masked, 'naicsCode', profile.naicsCode);
  put(masked, 'stateRegistrations', profile.stateRegistrations);
  if (profile.owners !== undefined) masked.owners = profile.owners.map(maskOwner);
  return masked;
}

function streetFromAddress(address: EntityProfileAddress | undefined): string | undefined {
  if (!address) return undefined;
  const parts = [address.line1, address.line2].filter((p): p is string => typeof p === 'string' && p.length > 0);
  return parts.length > 0 ? parts.join(', ') : undefined;
}

/** Build UI autofill fields from a validated profile. EIN is masked. */
export function entityProfileAutofill(profile: EntityProfile): EntityProfileAutofill {
  const fill: EntityProfileAutofill = { legalName: profile.legalName };
  put(fill, 'dbaName', profile.dbaName);
  if (profile.ein !== undefined) fill.einMasked = maskEntityTin(profile.ein);
  put(fill, 'entityType', profile.entityType);
  put(fill, 'accountingMethod', profile.accountingMethod);
  put(fill, 'streetAddress', streetFromAddress(profile.address));
  put(fill, 'city', profile.address?.city);
  put(fill, 'state', profile.address?.state);
  put(fill, 'postalCode', profile.address?.postalCode);
  put(fill, 'naicsCode', profile.naicsCode);
  return fill;
}

function fillBlank(current: string, fallback: string | undefined): string {
  return current.trim() === '' && fallback !== undefined ? fallback : current;
}

function overlayTaxpayer(taxpayer: TaxpayerIdentity, profile: EntityProfile): TaxpayerIdentity {
  const street = streetFromAddress(profile.address);
  return {
    ...taxpayer,
    streetAddress: fillBlank(taxpayer.streetAddress, street),
    city: fillBlank(taxpayer.city, profile.address?.city),
    state: fillBlank(taxpayer.state, profile.address?.state),
    zip: fillBlank(taxpayer.zip, profile.address?.postalCode),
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
