/**
 * Types and schema constants for sovereign.entity-profile.v1.
 * Unknown root and nested keys are preserved (Version-Invariant Exchange).
 */

/** Canonical schema identifier for the shared Sovereign Suite entity profile. */
export const ENTITY_PROFILE_SCHEMA_VERSION = 'sovereign.entity-profile.v1' as const;

/** Maximum accepted entity-profile.json size (64 KiB). */
export const MAX_ENTITY_PROFILE_BYTES = 65_536;

/** Default fiscal year end when the profile omits fiscalYearEnd and fiscalYearStart. */
export const DEFAULT_FISCAL_YEAR_END = '12-31';

/** Default books method when accountingMethod and accountingBasis are omitted. */
export const DEFAULT_ACCOUNTING_METHOD = 'accrual' as const;

/** Supported canonical entityType tokens on sovereign.entity-profile.v1. */
export type EntityProfileEntityType =
  | 'sole_prop' | 'smllc' | 'partnership' | 's_corp' | 'c_corp' | 'llc_multi'
  | 'nonprofit' | 'trust' | 'individual' | 'estate';

/** cash, accrual, or hybrid books. */
export type EntityProfileAccountingMethod = 'cash' | 'accrual' | 'hybrid';

/** Unvalidated or serialized entity-profile JSON object. Extra keys are allowed. */
export interface EntityProfileRawDoc {
  schemaVersion?: unknown;
  schema?: unknown;
  legalName?: unknown;
  entityName?: unknown;
  dbaName?: unknown;
  dba?: unknown;
  companyId?: unknown;
  clientId?: unknown;
  ein?: unknown;
  tin?: unknown;
  entityType?: unknown;
  fiscalYearEnd?: unknown;
  fiscalYearStart?: unknown;
  accountingMethod?: unknown;
  accountingBasis?: unknown;
  address?: unknown;
  state?: unknown;
  filingState?: unknown;
  taxYear?: unknown;
  phone?: unknown;
  email?: unknown;
  naicsCode?: unknown;
  stateRegistrations?: unknown;
  stateTaxIds?: unknown;
  payrollAccountIds?: unknown;
  owners?: unknown;
  [extra: string]: unknown;
}

/** Postal address block on the shared entity profile. */
export interface EntityProfileAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  [extra: string]: unknown;
}

/** Optional owner / member / shareholder row. TIN fields stay in-memory only. */
export interface EntityProfileOwner {
  name: string;
  tin?: string;
  ownershipPercent?: number;
  role?: string;
  [extra: string]: unknown;
}

/** Optional state registration row. */
export interface EntityProfileStateRegistration {
  state: string;
  accountType: string;
  accountNumber: string;
  effectiveDate?: string;
  [extra: string]: unknown;
}

/** Validated sovereign.entity-profile.v1 document. Extra keys are preserved. */
export interface EntityProfile {
  schemaVersion: typeof ENTITY_PROFILE_SCHEMA_VERSION;
  schema?: typeof ENTITY_PROFILE_SCHEMA_VERSION;
  legalName: string;
  dbaName?: string;
  companyId?: string;
  clientId?: string;
  ein?: string;
  tin?: string;
  entityType?: EntityProfileEntityType;
  fiscalYearEnd: string;
  fiscalYearStart?: string;
  accountingMethod: EntityProfileAccountingMethod;
  address?: EntityProfileAddress | string;
  state?: string;
  taxYear?: number;
  phone?: string;
  email?: string;
  naicsCode?: string;
  stateRegistrations?: readonly EntityProfileStateRegistration[];
  stateTaxIds?: Readonly<Record<string, string>>;
  payrollAccountIds?: Readonly<Record<string, string>>;
  owners?: readonly EntityProfileOwner[];
  [extra: string]: unknown;
}

/** Display-safe owner row. */
export interface MaskedEntityOwner {
  name: string;
  tinMasked?: string;
  ownershipPercent?: number;
  role?: string;
}

/** Display-safe registration row with the account number masked. */
export interface MaskedEntityStateRegistration {
  readonly state: string;
  readonly accountType: string;
  readonly accountNumber: string;
  readonly effectiveDate?: string;
}

/** Display-safe entity profile with TINs and account numbers masked. */
export interface MaskedEntityProfile {
  schemaVersion: typeof ENTITY_PROFILE_SCHEMA_VERSION;
  schema?: typeof ENTITY_PROFILE_SCHEMA_VERSION;
  legalName: string;
  dbaName?: string;
  companyId?: string;
  clientId?: string;
  einMasked?: string;
  tinMasked?: string;
  entityType?: EntityProfileEntityType;
  fiscalYearEnd: string;
  fiscalYearStart?: string;
  accountingMethod: EntityProfileAccountingMethod;
  address?: EntityProfileAddress | string;
  state?: string;
  taxYear?: number;
  phone?: string;
  email?: string;
  naicsCode?: string;
  stateRegistrations?: readonly MaskedEntityStateRegistration[];
  stateTaxIds?: Readonly<Record<string, string>>;
  payrollAccountIds?: Readonly<Record<string, string>>;
  owners?: readonly MaskedEntityOwner[];
  [extra: string]: unknown;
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
