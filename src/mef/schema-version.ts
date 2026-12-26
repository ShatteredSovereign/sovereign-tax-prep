/**
 * Single source of truth for TY 2026 IRS MeF and Louisiana LDR schema versions.
 * Keep returnVersion centralized here so moving from 2026v5.0 to 2026v5.1 is a single-line change.
 */
import { fail } from '../core/errors.ts';

/** Supported TY 2026 IRS Form 1040 MeF schema versions (ATS 2026v5.0 live 12/13/2026; 2026v5.1 live 1/3/2027). */
export const IRS_1040_SCHEMA_VERSIONS = ['2026v5.0', '2026v5.1'] as const;
export type Irs1040SchemaVersion = (typeof IRS_1040_SCHEMA_VERSIONS)[number];

/** Default TY 2026 Form 1040 MeF returnVersion. */
export const DEFAULT_IRS_1040_SCHEMA_VERSION: Irs1040SchemaVersion = '2026v5.0';

/** TY 2026 IRS Form 4868 MeF returnVersion (valid for ATS since 12/13/2026). */
export const IRS_4868_SCHEMA_VERSION = '2026v4.0' as const;
export type Irs4868SchemaVersion = typeof IRS_4868_SCHEMA_VERSION;

/** Louisiana LDR TY 2026 draft state schema version placeholder until official LDR XSDs are received. */
export const LA_STATE_SCHEMA_VERSION = 'LA2026v1.0-draft' as const;

/** IRS MeF XML namespace URI. */
export const IRS_MEF_NAMESPACE = 'http://www.irs.gov/efile' as const;

/** Supported TY 2026 e-file form families. */
export type Ty2026FormFamily = '1040' | '4868' | 'IT-540' | 'IT-540B';

const ALLOWED_1040_SET: ReadonlySet<string> = new Set(IRS_1040_SCHEMA_VERSIONS);
const LA_VERSION_RE = /^[A-Za-z0-9._-]{3,32}$/;

function resolve1040Version(overrideVersion?: string): string {
  const version = overrideVersion ?? DEFAULT_IRS_1040_SCHEMA_VERSION;
  if (!ALLOWED_1040_SET.has(version)) {
    fail('INVALID_INPUT', `Unsupported Form 1040 TY 2026 schema version "${version}". Allowed: ${IRS_1040_SCHEMA_VERSIONS.join(', ')}.`);
  }
  return version;
}

function resolve4868Version(overrideVersion?: string): string {
  const version = overrideVersion ?? IRS_4868_SCHEMA_VERSION;
  if (version !== IRS_4868_SCHEMA_VERSION) {
    fail('INVALID_INPUT', `Unsupported Form 4868 TY 2026 schema version "${version}". Expected ${IRS_4868_SCHEMA_VERSION}.`);
  }
  return version;
}

function resolveLaVersion(overrideVersion?: string): string {
  const version = overrideVersion ?? LA_STATE_SCHEMA_VERSION;
  if (!LA_VERSION_RE.test(version)) {
    fail('INVALID_INPUT', `Invalid Louisiana state schema version "${version}".`);
  }
  return version;
}

const VERSION_RESOLVERS: ReadonlyMap<Ty2026FormFamily, (override?: string) => string> = new Map([
  ['1040', resolve1040Version],
  ['4868', resolve4868Version],
  ['IT-540', resolveLaVersion],
  ['IT-540B', resolveLaVersion],
]);

/** Resolve and strictly validate the MeF returnVersion for a given TY 2026 form family. */
export function resolveTy2026ReturnVersion(
  formFamily: Ty2026FormFamily,
  overrideVersion?: string,
): string {
  const resolver = VERSION_RESOLVERS.get(formFamily);
  if (!resolver) fail('INVALID_INPUT', `Unsupported form family "${formFamily}".`);
  return resolver(overrideVersion);
}
