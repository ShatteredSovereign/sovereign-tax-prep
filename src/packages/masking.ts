/**
 * TIN masking, bank account masking, bare-domain normalization, and HTML escaping.
 */
import { assertCents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { BankAccountSummaryInput, FirmHeader, FirmHeaderInput, MaskedBankAccount } from './types.ts';

const DIGITS_ONLY = /\D/g;
const PROTOCOL_PREFIX = /^https?:\/\//i;
const TRAILING_SLASHES = /\/+$/;

const DEFAULT_FIRM: FirmHeader = {
  name: 'Infinite Systems LLC',
  addressLines: ['Tax & Advisory Practice'],
  phone: '',
  email: 'support@infinitesystems.org',
  domain: 'infinitesystems.org',
  preparerName: 'Certified Public Accountant',
};

/** Mask an SSN (***-**-1234) or EIN (**-***1234) to last-4 digits when enabled. */
export function maskTin(tin: string, enabled: boolean): string {
  const clean = sanitizeText(tin);
  if (!enabled) return clean;
  const digits = clean.replace(DIGITS_ONLY, '');
  if (digits.length < 4) return '****';
  const last4 = digits.slice(-4);
  if (/^\d{2}-\d{7}$/.test(clean)) return `**-***${last4}`;
  return `***-**-${last4}`;
}

/** Mask routing and account numbers so only the last 4 digits are retained. */
export function maskBankAccount(input: BankAccountSummaryInput): MaskedBankAccount {
  assertCents(input.amountCents, 'bankAccount.amountCents');
  const routingDigits = sanitizeText(input.routingNumber).replace(DIGITS_ONLY, '');
  const accountDigits = sanitizeText(input.accountNumber).replace(DIGITS_ONLY, '');
  const routingLast4 = routingDigits.length >= 4 ? routingDigits.slice(-4) : '****';
  const accountLast4 = accountDigits.length >= 4 ? accountDigits.slice(-4) : '****';
  return {
    routingMasked: `*****${routingLast4}`,
    accountMasked: `****${accountLast4}`,
    accountType: input.accountType,
    transferType: input.transferType,
    amountCents: input.amountCents,
  };
}

/** Strip http(s):// and trailing slashes so email/letter sign-offs use a bare domain. */
export function normalizeBareDomain(domain: string): string {
  return sanitizeText(domain).replace(PROTOCOL_PREFIX, '').replace(TRAILING_SLASHES, '');
}

/** Sanitize firm header fields and enforce bare-domain formatting. */
export function sanitizeFirmHeader(input?: FirmHeaderInput): FirmHeader {
  if (!input) return DEFAULT_FIRM;
  return {
    name: sanitizeText(input.name) || DEFAULT_FIRM.name,
    addressLines: input.addressLines.map((l) => sanitizeText(l)).filter((l) => l.length > 0),
    phone: sanitizeText(input.phone),
    email: sanitizeText(input.email),
    domain: normalizeBareDomain(input.domain) || DEFAULT_FIRM.domain,
    preparerName: sanitizeText(input.preparerName ?? '') || DEFAULT_FIRM.preparerName,
  };
}

/** Escape untrusted text for safe deterministic HTML output. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Format basis points (e.g. 2450 -> "24.50%") deterministically without float drift. */
export function formatBpsPercent(bps: number): string {
  const neg = bps < 0;
  const abs = Math.abs(Math.round(bps));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}%`;
}
