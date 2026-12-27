/**
 * TIN and account-number masking for sovereign.entity-profile.v1.
 */
import type { EntityProfileAddress } from './entity-profile-types.ts';

/** Mask an EIN or SSN to `**-***XXXX` using only the last four digits. */
export function maskEntityTin(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.length < 4) return '**-***XXXX';
  return `**-***${digits.slice(-4)}`;
}

/** Mask a state or payroll account number to `****XXXX`. */
export function maskAccountNumber(value: string): string {
  const compact = value.replace(/[^A-Za-z0-9]/g, '');
  if (compact.length === 0) return '****';
  return `****${compact.slice(-4)}`;
}

/** Strip raw TINs and account-like tokens from free text. */
export function redactTinText(text: string): string {
  return text
    .replace(/\b\d{2}-?\d{7}\b/g, (m) => maskEntityTin(m))
    .replace(/\b\d{3}-?\d{2}-?\d{4}\b/g, (m) => maskEntityTin(m))
    .replace(/\b[A-Za-z]{2}-\d{6,}\b/g, (m) => maskAccountNumber(m));
}

/** Address line1 for consumers, including a plain-string address fallback. */
export function addressLine1(address: EntityProfileAddress | string | undefined): string | undefined {
  if (address === undefined) return undefined;
  if (typeof address === 'string') return address;
  return address.line1;
}
