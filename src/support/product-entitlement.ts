/**
 * Tax Prep SKU gating and the 2-year update window for a signature-verified
 * Sovereign license. Standalone `sovereign-tax-prep` and Full Scale Bundle keys
 * unlock this module. After the update window, perpetual offline fallback stays.
 */
import { isIsoDate } from './license-dates.ts';
import type { EntitlementTier, LicenseEntitlement } from './licensing.ts';

/** Standalone Sovereign Tax Prep product SKU. */
const TAX_PREP_SKU = 'sovereign-tax-prep';

/** Full Scale Bundle SKU that includes Tax Prep. */
const SUITE_SKU = 'sovereign-suite';

const EARLY_ADOPTER_MONTHS = 24;
const MS_PER_SECOND = 1000;
const MONTHS_PER_YEAR = 12;

const BUNDLE_SKUS: ReadonlySet<string> = new Set([
  SUITE_SKU,
  'sovereign-suite-standard',
  'sovereign-suite-complex',
  'sovereign-suite-practice',
  'sovereign-suite-firm',
]);

const PAID_TIERS: ReadonlySet<EntitlementTier> = new Set(['core', 'standard', 'complex', 'full_practice']);

/** Non-PII fields read from a key whose signature has already been checked. */
export interface VerifiedLicenseMeta {
  readonly productSku: string;
  readonly issuedAt: number;
  readonly updatesThrough: string | null;
}

/** Why a verified key does not entitle Sovereign Tax Prep. */
export type ProductGateFailure = 'sku_not_entitled' | 'tier_not_entitled';

interface LicensePayloadFields {
  readonly productSku: unknown;
  readonly issuedAt: unknown;
  readonly updatesThrough: unknown;
}

function payloadOf(key: string): unknown {
  const payloadPart = key.trim().split('.')[1] ?? '';
  try {
    return JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as unknown;
  } catch {
    // intentional-fallback: a verified key with unreadable JSON is treated as missing metadata.
    return null;
  }
}

function asPayload(value: unknown): LicensePayloadFields | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const rec = value as LicensePayloadFields;
  return rec;
}

function skuOf(payload: LicensePayloadFields): string {
  return typeof payload.productSku === 'string' ? payload.productSku.trim().toLowerCase() : '';
}

function issuedAtOf(payload: LicensePayloadFields): number {
  const issued = payload.issuedAt;
  return typeof issued === 'number' && Number.isSafeInteger(issued) && issued >= 0 ? issued : 0;
}

function updatesThroughOf(payload: LicensePayloadFields): string | null {
  const value = payload.updatesThrough;
  return typeof value === 'string' && isIsoDate(value) ? value : null;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addCalendarMonths(day: string, months: number): string | null {
  if (!isIsoDate(day)) return null;
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  const idx = year * MONTHS_PER_YEAR + (month - 1) + months;
  const nextYear = Math.floor(idx / MONTHS_PER_YEAR);
  const nextMonth = (idx % MONTHS_PER_YEAR) + 1;
  const nextDay = Math.min(date, daysInMonth(nextYear, nextMonth));
  return `${String(nextYear)}-${pad2(nextMonth)}-${pad2(nextDay)}`;
}

/** Reads SKU, issue time, and optional updates window from a signature-verified key. */
export function readVerifiedLicenseMeta(key: string): VerifiedLicenseMeta | null {
  const payload = asPayload(payloadOf(key));
  if (payload === null) return null;
  const productSku = skuOf(payload);
  if (productSku === '') return null;
  return { productSku, issuedAt: issuedAtOf(payload), updatesThrough: updatesThroughOf(payload) };
}

/** True when the SKU is the Tax Prep standalone edition or a Full Scale Bundle. */
export function skuCoversTaxPrep(productSku: string): boolean {
  const sku = productSku.trim().toLowerCase();
  return sku === TAX_PREP_SKU || BUNDLE_SKUS.has(sku);
}

/** Returns a gate failure, or null when the verified key entitles this module. */
export function taxPrepGateFailure(meta: VerifiedLicenseMeta, entitlement: LicenseEntitlement): ProductGateFailure | null {
  if (!skuCoversTaxPrep(meta.productSku)) return 'sku_not_entitled';
  if (!PAID_TIERS.has(entitlement.tier)) return 'tier_not_entitled';
  return null;
}

function laterDay(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return b > a ? b : a;
}

function issuedDay(issuedAt: number): string | null {
  const dt = new Date(issuedAt * MS_PER_SECOND);
  return Number.isFinite(dt.getTime()) ? dt.toISOString().slice(0, 10) : null;
}

function earlyAdopterThrough(issuedAt: number): string | null {
  const day = issuedDay(issuedAt);
  return day === null ? null : addCalendarMonths(day, EARLY_ADOPTER_MONTHS);
}

/**
 * Last calendar day of included updates. Perpetual snapshots include the
 * 2-Year Early Adopter Update Guarantee; subscriptions use the paid term.
 */
export function updateWindowThrough(entitlement: LicenseEntitlement, meta: VerifiedLicenseMeta): string | null {
  let window = entitlement.entitled_through;
  window = laterDay(window, meta.updatesThrough);
  if (entitlement.license_type !== 'perpetual_snapshot') return window;
  if (entitlement.entitled_through === null && meta.updatesThrough === null) return null;
  return laterDay(window, earlyAdopterThrough(meta.issuedAt));
}
