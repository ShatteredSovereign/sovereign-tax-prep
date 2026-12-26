/**
 * Versioned Federal Tax Pack Registry (2024 FINAL, 2025 FINAL, 2026 DRAFT).
 */
import { fail } from '../core/errors.ts';
import data2024 from './2024/federal.json' with { type: 'json' };
import data2025 from './2025/federal.json' with { type: 'json' };
import { buildFederalTaxPackFromJson } from './builder.ts';
import type { FederalTaxPack, FormPackMeta, TaxYear } from './types.ts';
import { dollars } from '../core/money.ts';

const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2025 = 2025;
const TAX_YEAR_2026 = 2026;
const STD_2026_SINGLE = 15_450;
const STD_2026_MFJ = 30_900;
const STD_2026_HOH = 23_150;
const SS_BASE_2026 = 184_500;

/** Final statutory 2024 federal tax pack (IRS Rev. Proc. 2023-34). */
export const FEDERAL_TAX_PACK_2024: FederalTaxPack = buildFederalTaxPackFromJson(data2024);

/** Final statutory 2025 federal tax pack (IRS Rev. Proc. 2024-40). */
export const FEDERAL_TAX_PACK_2025: FederalTaxPack = buildFederalTaxPackFromJson(data2025);

/** Draft 2026 federal planning pack (subject to final IRS publication). */
export const FEDERAL_TAX_PACK_2026: FederalTaxPack = {
  ...FEDERAL_TAX_PACK_2025,
  meta: {
    taxYear: TAX_YEAR_2026,
    status: 'DRAFT',
    sourceAuthority: 'IRS 2026 Inflation Adjustments (Draft Planning Pack — Subject to Final IRS Publication)',
    sourceUrl: 'https://www.irs.gov/forms-instructions',
    revisionDate: '2026-12-25',
    notes: 'DRAFT planning pack for tax year 2026. Flip to FINAL once IRS publishes final 2026 Form 1040 instructions and MeF XML schemas.',
  },
  standardDeduction: {
    single: dollars(STD_2026_SINGLE),
    mfj: dollars(STD_2026_MFJ),
    mfs: dollars(STD_2026_SINGLE),
    hoh: dollars(STD_2026_HOH),
    qss: dollars(STD_2026_MFJ),
  },
  socialSecurityWageBaseCents: dollars(SS_BASE_2026),
};

const PACKS: ReadonlyMap<number, FederalTaxPack> = new Map<number, FederalTaxPack>([
  [TAX_YEAR_2024, FEDERAL_TAX_PACK_2024],
  [TAX_YEAR_2025, FEDERAL_TAX_PACK_2025],
  [TAX_YEAR_2026, FEDERAL_TAX_PACK_2026],
]);

/** Retrieve the versioned federal tax pack for a supported tax year. */
export function getFederalTaxPack(taxYear: number): FederalTaxPack {
  const pack = PACKS.get(taxYear);
  if (!pack) {
    fail('UNSUPPORTED_TAX_YEAR', `Unsupported federal tax year: ${String(taxYear)}. Supported years: 2024, 2025, 2026.`);
  }
  return pack;
}

/** List metadata (status, IRS authority, revision date) for all available federal tax packs. */
export function listFederalTaxPacks(): readonly FormPackMeta[] {
  return [...PACKS.values()].map((p) => p.meta);
}

export type { FederalTaxPack, FormPackMeta, TaxYear };
