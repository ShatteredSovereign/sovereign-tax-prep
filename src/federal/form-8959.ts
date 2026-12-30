/** Additional Medicare Tax on W-2 wages and Schedule SE earnings, with W-2 withholding reconciliation. */
import { applyRateBps, clampMinZero, sumCents, type Cents } from '../core/money.ts';
import type { FederalTaxPack, FilingStatus } from '../tax-packs/types.ts';

const ADDITIONAL_RATE_BPS = 90;
const REGULAR_RATE_BPS = 145;

/** Medicare wage evidence. A provisional wage can support a draft tax but never a withholding credit. */
export interface MedicareWages {
  readonly medicareWagesCents: Cents;
  readonly medicareWagesFromBox1?: boolean;
  readonly medicareWithheldCents?: Cents;
}

/** Preserve the single-base calculator for existing integrations. */
export function computeAdditionalMedicareTax(baseCents: Cents, status: FilingStatus, pack: FederalTaxPack): Cents {
  return applyRateBps(clampMinZero(baseCents - pack.additionalMedicareThreshold[status]), ADDITIONAL_RATE_BPS);
}

/** Part V works from total Medicare tax withheld, never an estimate of employer withholding. */
function withholding(rows: readonly MedicareWages[], wages: Cents) {
  const missingWages = rows.some(row => row.medicareWagesFromBox1);
  const missingTax = rows.some(row => row.medicareWithheldCents === undefined);
  const withheld = missingTax ? undefined : sumCents(rows.map(row => row.medicareWithheldCents ?? 0));
  const regular = applyRateBps(wages, REGULAR_RATE_BPS);
  const credit = missingWages || withheld === undefined ? undefined : clampMinZero(withheld - regular);
  return { missingWages, missingTax, withheld, regular, credit };
}

/** Compute wage and self-employment amounts separately, as required on both editions of Form 8959. */
export function computeForm8959(
  rows: readonly MedicareWages[], earnings: Cents, status: FilingStatus, pack: FederalTaxPack,
) {
  const wages = sumCents(rows.map(row => row.medicareWagesCents));
  const threshold = pack.additionalMedicareThreshold[status];
  const excessWages = clampMinZero(wages - threshold);
  const wageTax = computeAdditionalMedicareTax(wages, status, pack);
  const se = clampMinZero(earnings);
  const remaining = clampMinZero(threshold - wages);
  const excessSe = clampMinZero(se - remaining);
  const seTax = applyRateBps(excessSe, ADDITIONAL_RATE_BPS);
  return {
    wages, threshold, excessWages, wageTax, se, remaining, excessSe, seTax,
    total: sumCents([wageTax, seTax]),
    ...withholding(rows, wages),
  };
}

/** All monetary values are in cents. Missing W-2 evidence leaves Part V open for review. */
export type Form8959Result = ReturnType<typeof computeForm8959>;
