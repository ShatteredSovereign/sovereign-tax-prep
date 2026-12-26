/**
 * Versioned Federal Tax Pack Registry (2024 FINAL, 2025 FINAL, 2026 FINAL).
 * CPA REVIEW ITEM — statutory parameters must be reviewed by a licensed CPA before filing.
 */
import { fail } from '../core/errors.ts';
import data2024 from './2024/federal.json' with { type: 'json' };
import data2025 from './2025/federal.json' with { type: 'json' };
import data2026 from './2026/federal.json' with { type: 'json' };
import { buildFederalTaxPackFromJson } from './builder.ts';
import type { FederalTaxPack, FormPackMeta, TaxYear } from './types.ts';

const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2025 = 2025;
const TAX_YEAR_2026 = 2026;

/** Final statutory 2024 federal tax pack (IRS Rev. Proc. 2023-34). */
export const FEDERAL_TAX_PACK_2024: FederalTaxPack = buildFederalTaxPackFromJson(data2024);

/** Final statutory 2025 federal tax pack (IRS Rev. Proc. 2024-40 as amended by P.L. 119-21). */
export const FEDERAL_TAX_PACK_2025: FederalTaxPack = buildFederalTaxPackFromJson(data2025);

/** Final statutory 2026 federal tax pack (IRS Rev. Proc. 2025-32). CPA REVIEW ITEM. */
export const FEDERAL_TAX_PACK_2026: FederalTaxPack = buildFederalTaxPackFromJson(data2026);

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
