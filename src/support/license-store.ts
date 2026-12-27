/**
 * Offline Ed25519 license activation store for Sovereign Tax Prep.
 * Re-verifies the signature on every read, never returns the raw key or email,
 * and keeps perpetual fallback after the update window ends.
 */
import { createHash, type KeyObject } from 'node:crypto';
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { ensureSafeDir, readSafeTextOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
import { isIsoDate } from './license-dates.ts';
import {
  readVerifiedLicenseMeta,
  taxPrepGateFailure,
  updateWindowThrough,
  type VerifiedLicenseMeta,
} from './product-entitlement.ts';
import {
  verifyLicenseEntitlement,
  type EntitlementTier,
  type LicenseEntitlement,
  type LicenseType,
} from './licensing.ts';

/** Shown whenever a paid license remains usable offline after updates end. */
export const LICENSE_PERPETUAL_NOTICE =
  'This app never phones home. After the update window, the perpetual offline fallback stays active.';

const ACTIVATION_FILE = 'license-activation.json';
const FINGERPRINT_HEX_LEN = 16;
const MAX_ACTIVATION_BYTES = 16 * 1024;

/** PII-free license status returned to the CLI and local UI. */
export interface ActiveLicenseStatus {
  readonly status: 'community' | 'active' | 'perpetual-fallback' | 'tampered';
  readonly tier: EntitlementTier;
  readonly licenseType: LicenseType;
  readonly entitledThrough: string | null;
  readonly snapshotBranch: string | null;
  readonly productSku: string | null;
  readonly keyFingerprint: string | null;
  readonly activatedAt: string | null;
  readonly perpetualFallbackGuaranteed: true;
  readonly notice: string;
}

interface StoredActivation {
  readonly schemaVersion: '1.0.0';
  readonly licenseKey: string;
  readonly keyFingerprint: string;
  readonly tier: EntitlementTier;
  readonly licenseType: LicenseType;
  readonly entitledThrough: string | null;
  readonly snapshotBranch: string | null;
  readonly activatedAt: string;
  readonly perpetualFallbackGuaranteed: true;
}

interface StoredFields {
  readonly licenseKey: string;
  readonly activatedAt: string | null;
  readonly keyFingerprint: string | null;
  readonly tier: string | null;
  readonly licenseType: string | null;
  readonly entitledThrough: string | null | undefined;
  readonly snapshotBranch: string | null | undefined;
}

/** SHA-256 fingerprint of a license key, truncated for display. */
export function licenseKeyFingerprint(licenseKey: string): string {
  return createHash('sha256').update(licenseKey.trim(), 'utf8').digest('hex').slice(0, FINGERPRINT_HEX_LEN);
}

function communityStatus(notice: string): ActiveLicenseStatus {
  return {
    status: 'community', tier: 'free', licenseType: 'community', entitledThrough: null,
    snapshotBranch: null, productSku: null, keyFingerprint: null, activatedAt: null,
    perpetualFallbackGuaranteed: true, notice,
  };
}

function tamperedStatus(reason: string): ActiveLicenseStatus {
  return { ...communityStatus(reason), status: 'tampered' };
}

function activationPath(dataDir: string): string {
  return join(dataDir, ACTIVATION_FILE);
}

function todayIso(today: string | undefined): string {
  if (today !== undefined && isIsoDate(today)) return today;
  return new Date().toISOString().slice(0, 10);
}

function gateOrFail(key: string, entitlement: LicenseEntitlement): VerifiedLicenseMeta {
  const meta = readVerifiedLicenseMeta(key);
  if (meta === null) fail('INVALID_INPUT', 'Offline Ed25519 license verification failed: invalid_payload');
  const gate = taxPrepGateFailure(meta, entitlement);
  if (gate !== null) fail('INVALID_INPUT', `License key is not entitled for Sovereign Tax Prep (${gate}).`);
  return meta;
}

function verifiedKey(licenseKey: string, publicKey: string | KeyObject): {
  readonly entitlement: LicenseEntitlement;
  readonly meta: VerifiedLicenseMeta;
} {
  const trimmed = licenseKey.trim();
  if (trimmed === '') fail('INVALID_INPUT', 'License key must be a non-empty SOV1 string.');
  const verified = verifyLicenseEntitlement(trimmed, publicKey);
  if (!verified.ok) fail('INVALID_INPUT', `Offline Ed25519 license verification failed: ${verified.reason}`);
  return { entitlement: verified.entitlement, meta: gateOrFail(trimmed, verified.entitlement) };
}

function storedRecord(
  trimmed: string,
  entitlement: LicenseEntitlement,
  meta: VerifiedLicenseMeta,
): StoredActivation {
  return {
    schemaVersion: '1.0.0',
    licenseKey: trimmed,
    keyFingerprint: licenseKeyFingerprint(trimmed),
    tier: entitlement.tier,
    licenseType: entitlement.license_type,
    entitledThrough: updateWindowThrough(entitlement, meta),
    snapshotBranch: entitlement.snapshot_branch,
    activatedAt: new Date().toISOString(),
    perpetualFallbackGuaranteed: true,
  };
}

/** Verifies a signed key offline and writes the PII-free activation record. */
export function activateLicenseKey(
  dataDir: string,
  licenseKey: string,
  publicKey: string | KeyObject,
): ActiveLicenseStatus {
  const trimmed = licenseKey.trim();
  const verified = verifiedKey(trimmed, publicKey);
  ensureSafeDir(dataDir);
  writeJsonAtomic(activationPath(dataDir), storedRecord(trimmed, verified.entitlement, verified.meta));
  return getActiveLicenseStatus(dataDir, publicKey);
}

function ownString(obj: object, name: string): string | null {
  if (!Object.hasOwn(obj, name)) return null;
  const value = (obj as { readonly [key: string]: unknown })[name];
  return typeof value === 'string' ? value : null;
}

function ownNullableString(obj: object, name: string): string | null | undefined {
  if (!Object.hasOwn(obj, name)) return undefined;
  const value = (obj as { readonly [key: string]: unknown })[name];
  if (value === null) return null;
  return typeof value === 'string' ? value : undefined;
}

function storedKey(raw: unknown): StoredFields | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  assertSafeJsonObject(raw);
  const key = ownString(raw, 'licenseKey')?.trim() ?? '';
  if (key === '') return null;
  return {
    licenseKey: key,
    activatedAt: ownString(raw, 'activatedAt'),
    keyFingerprint: ownString(raw, 'keyFingerprint'),
    tier: ownString(raw, 'tier'),
    licenseType: ownString(raw, 'licenseType'),
    entitledThrough: ownNullableString(raw, 'entitledThrough'),
    snapshotBranch: ownNullableString(raw, 'snapshotBranch'),
  };
}

function metadataMismatch(fields: StoredFields, entitlement: LicenseEntitlement, window: string | null): boolean {
  if (fields.tier !== null && fields.tier !== entitlement.tier) return true;
  if (fields.licenseType !== null && fields.licenseType !== entitlement.license_type) return true;
  if (fields.entitledThrough !== undefined && fields.entitledThrough !== window) return true;
  return fields.snapshotBranch !== undefined && fields.snapshotBranch !== entitlement.snapshot_branch;
}

function licensedStatus(
  fields: StoredFields,
  entitlement: LicenseEntitlement,
  meta: VerifiedLicenseMeta,
  today: string,
): ActiveLicenseStatus {
  const window = updateWindowThrough(entitlement, meta);
  const lapsed = window !== null && today > window;
  const notice = lapsed
    ? `Update window ended (${window}). Perpetual offline fallback remains active forever.`
    : LICENSE_PERPETUAL_NOTICE;
  return {
    status: lapsed ? 'perpetual-fallback' : 'active',
    tier: entitlement.tier,
    licenseType: entitlement.license_type,
    entitledThrough: window,
    snapshotBranch: entitlement.snapshot_branch,
    productSku: meta.productSku,
    keyFingerprint: licenseKeyFingerprint(fields.licenseKey),
    activatedAt: fields.activatedAt,
    perpetualFallbackGuaranteed: true,
    notice,
  };
}

function readActivation(dataDir: string): unknown {
  try {
    const raw = readSafeTextOrNull(activationPath(dataDir), MAX_ACTIVATION_BYTES);
    if (raw === null) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    // intentional-fallback: unreadable, oversized, or invalid JSON is treated as a tampered activation record.
    return { tampered: true };
  }
}

function verifiedStoredStatus(
  fields: StoredFields,
  publicKey: string | KeyObject | null,
  today?: string,
): ActiveLicenseStatus {
  if (fields.keyFingerprint !== null && fields.keyFingerprint !== licenseKeyFingerprint(fields.licenseKey)) {
    return tamperedStatus('Stored license activation fingerprint does not match the signed key.');
  }
  if (publicKey === null) return tamperedStatus('Ed25519 license public key is not configured.');
  const verified = verifyLicenseEntitlement(fields.licenseKey, publicKey);
  if (!verified.ok) return tamperedStatus(`Stored license key failed offline Ed25519 verification (${verified.reason}).`);
  const meta = readVerifiedLicenseMeta(fields.licenseKey);
  if (meta === null || taxPrepGateFailure(meta, verified.entitlement) !== null) {
    return tamperedStatus('Stored license key is not entitled for Sovereign Tax Prep.');
  }
  const window = updateWindowThrough(verified.entitlement, meta);
  if (metadataMismatch(fields, verified.entitlement, window)) {
    return tamperedStatus('Stored license activation metadata does not match the signed key.');
  }
  return licensedStatus(fields, verified.entitlement, meta, todayIso(today));
}

/** Loads and cryptographically re-verifies the locally activated license. */
export function getActiveLicenseStatus(
  dataDir: string,
  publicKey: string | KeyObject | null,
  today?: string,
): ActiveLicenseStatus {
  const raw = readActivation(dataDir);
  if (raw === null) return communityStatus(LICENSE_PERPETUAL_NOTICE);
  try {
    const fields = storedKey(raw);
    if (fields === null) return tamperedStatus('Stored license activation record is malformed; re-activate with a valid SOV1 key.');
    return verifiedStoredStatus(fields, publicKey, today);
  } catch {
    // intentional-fallback: prototype-pollution keys or unreadable fields are treated as tampering.
    return tamperedStatus('Stored license activation record is malformed; re-activate with a valid SOV1 key.');
  }
}
