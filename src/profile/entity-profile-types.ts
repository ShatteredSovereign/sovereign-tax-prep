/**
 * Types and schema constants for sovereign.entity-profile.v1.
 */

/** Canonical schema identifier for the shared Sovereign Suite entity profile. */
export const ENTITY_PROFILE_SCHEMA_VERSION = 'sovereign.entity-profile.v1' as const;

/** Maximum accepted entity-profile.json size (64 KiB). */
export const MAX_ENTITY_PROFILE_BYTES = 65_536;

/** Supported entityType tokens on sovereign.entity-profile.v1. */
export type EntityProfileEntityType =
  | 'sole_prop' | 'llc_single' | 'llc_multi' | 'partnership' | 's_corp' | 'c_corp' | 'nonprofit';

/** cash or accrual books. */
export type EntityProfileAccountingMethod = 'cash' | 'accrual';

/** Postal address block on the shared entity profile. */
export interface EntityProfileAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

/** Optional owner / member / shareholder row. TIN fields stay in-memory only. */
export interface EntityProfileOwner {
  name: string;
  tin?: string;
  ownershipPercent?: number;
  role?: string;
}

/** Optional state registration row. */
export interface EntityProfileStateRegistration {
  readonly state: string;
  readonly registrationId?: string;
}

/** Validated sovereign.entity-profile.v1 document. */
export interface EntityProfile {
  schema: typeof ENTITY_PROFILE_SCHEMA_VERSION;
  legalName: string;
  dbaName?: string;
  ein?: string;
  entityType?: EntityProfileEntityType;
  fiscalYearEnd?: string;
  accountingMethod?: EntityProfileAccountingMethod;
  address?: EntityProfileAddress;
  phone?: string;
  email?: string;
  naicsCode?: string;
  stateRegistrations?: readonly EntityProfileStateRegistration[];
  owners?: readonly EntityProfileOwner[];
}

/** Display-safe owner row. */
export interface MaskedEntityOwner {
  name: string;
  tinMasked?: string;
  ownershipPercent?: number;
  role?: string;
}

/** Display-safe entity profile with EIN/SSN values masked to `**-***XXXX`. */
export interface MaskedEntityProfile {
  schema: typeof ENTITY_PROFILE_SCHEMA_VERSION;
  legalName: string;
  dbaName?: string;
  einMasked?: string;
  entityType?: EntityProfileEntityType;
  fiscalYearEnd?: string;
  accountingMethod?: EntityProfileAccountingMethod;
  address?: EntityProfileAddress;
  phone?: string;
  email?: string;
  naicsCode?: string;
  stateRegistrations?: readonly EntityProfileStateRegistration[];
  owners?: readonly MaskedEntityOwner[];
}

/** UI autofill payload derived from a validated entity profile (EIN remains masked). */
export interface EntityProfileAutofill {
  legalName: string;
  dbaName?: string;
  einMasked?: string;
  entityType?: EntityProfileEntityType;
  accountingMethod?: EntityProfileAccountingMethod;
  streetAddress?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  naicsCode?: string;
}
