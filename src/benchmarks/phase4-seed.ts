/**
 * Deterministic Phase 4 seed helpers. No Math.random, no wall-clock inputs.
 */
import { type Cents } from '../core/money.ts';
import type { TaxpayerIdentity } from '../federal/types.ts';
const EIN_BASE = 1_000_000;
const EIN_PAD = 7;

/** Shared Phase 4 tax years, FTC vintages, and nonresident apportionment knobs. */
export const PACK = {
  priorTaxYear: 2024 as const, currentTaxYear: 2025 as const,
  ftcExpiredYear: 2_014, ftcExpiredCents: 12_500, ftcGeneralYear: 2_018, ftcGeneralCents: 8_400,
  ftcGiltiYear: 2_022, ftcGiltiCents: 6_100, caRateBps: 1_330, nyRateBps: 1_090, coRateBps: 440,
  txSlice: 0.08, caSlice: 0.11, nySlice: 0.07, coSlice: 0.05,
} as const;

export const PHASE4_K1_COUNT = 100;
export const PHASE4_1099_COUNT = 100;

const COUNTRY_CODES = ['JP', 'DE', 'IE', 'GB', 'FR', 'CA', 'KY', 'SG', 'NL', 'RIC'] as const;
const BASKETS = ['passive', 'general', 'branch', '951A'] as const;

/** Stable EIN for synthetic entities. */
export function seedEin(index: number): string {
  return `72-${String(EIN_BASE + index).padStart(EIN_PAD, '0')}`;
}

/** Cycle ISO-2 / RIC country codes. */
export function seedCountry(index: number): string {
  return COUNTRY_CODES[index % COUNTRY_CODES.length] ?? 'RIC';
}

/** Cycle Form 1116 baskets. */
export function seedBasket(index: number): (typeof BASKETS)[number] {
  return BASKETS[index % BASKETS.length] ?? 'passive';
}

/** MFJ Louisiana resident taxpayer fixture. */
export function phase4Taxpayer(): TaxpayerIdentity {
  return {
    firstName: 'Avery',
    lastName: 'Master',
    ssn: '400-00-1040',
    dob: '1978-04-12',
    streetAddress: '100 Ryan Street',
    city: 'Lake Charles',
    state: 'LA',
    zip: '70601',
  };
}

/** Spouse fixture for the Phase 4 MFJ return. */
export function phase4Spouse(): TaxpayerIdentity {
  return {
    firstName: 'Blair',
    lastName: 'Master',
    ssn: '400-00-1041',
    dob: '1979-08-03',
    streetAddress: '100 Ryan Street',
    city: 'Lake Charles',
    state: 'LA',
    zip: '70601',
  };
}

/** Apply basis and at-risk limitations to a signed K-1 ordinary amount. */
export function limitK1Ordinary(ordinaryCents: Cents, basisCents: Cents, atRiskCents: Cents): {
  readonly allowedOrdinaryCents: Cents;
  readonly suspendedBasisAtRiskCents: Cents;
} {
  if (ordinaryCents >= 0) {
    return { allowedOrdinaryCents: ordinaryCents, suspendedBasisAtRiskCents: 0 };
  }
  const loss = -ordinaryCents;
  const allowedLoss = Math.min(loss, Math.max(0, basisCents), Math.max(0, atRiskCents));
  return { allowedOrdinaryCents: -allowedLoss, suspendedBasisAtRiskCents: loss - allowedLoss };
}
