/**
 * Multi-state computation for the Phase 4 LA resident + TX/CA/NY/CO nonresident pack.
 */
import { applyRateBps } from '../core/money.ts';
import { getStatePlugin, STATE_CATALOG } from '../states/catalog.ts';
import { computeLaApportionmentRatio } from '../states/la-it540b.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { StateIndividualResult } from '../states/types.ts';
import type { Phase4StateApportionment } from './phase4-types.ts';
import { PACK } from './phase4-seed.ts';

const CATALOG_RATE_BPS: Readonly<Record<string, number>> = {
  CA: PACK.caRateBps,
  NY: PACK.nyRateBps,
  CO: PACK.coRateBps,
};

function catalogRateLabel(stateCode: string): string {
  return STATE_CATALOG.find((row) => row.stateCode === stateCode)?.individualTopRate2025 ?? '0%';
}

function apportionCatalogState(
  stateCode: string,
  sourceIncomeCents: number,
  federalAgiCents: number,
): Phase4StateApportionment {
  const ratio = computeLaApportionmentRatio(sourceIncomeCents, federalAgiCents);
  const apportioned = Math.round(federalAgiCents * ratio);
  const rateBps = CATALOG_RATE_BPS[stateCode] ?? 0;
  return {
    stateCode, sourceIncomeCents, ratio, catalogTopRate: catalogRateLabel(stateCode),
    taxCents: applyRateBps(Math.max(0, apportioned), rateBps), method: 'catalog-apportionment',
  };
}

/** Compute Louisiana IT-540, Texas no-income-tax, and CA/NY/CO nonresident apportionment. */
export function computePhase4States(federal: Form1040Result, stateWithheldCents: number): {
  readonly louisiana: StateIndividualResult;
  readonly texas: StateIndividualResult;
  readonly apportionment: readonly Phase4StateApportionment[];
} {
  const louisiana = getStatePlugin('LA').computeIndividual({
    taxYear: federal.taxYear, filingStatus: federal.filingStatus, federal, stateWithheldCents,
  });
  const texas = getStatePlugin('TX').computeIndividual({
    taxYear: federal.taxYear, filingStatus: federal.filingStatus, federal,
  });
  const slices = [
    { stateCode: 'TX', sourceIncomeCents: Math.round(federal.agiCents * PACK.txSlice) },
    { stateCode: 'CA', sourceIncomeCents: Math.round(federal.agiCents * PACK.caSlice) },
    { stateCode: 'NY', sourceIncomeCents: Math.round(federal.agiCents * PACK.nySlice) },
    { stateCode: 'CO', sourceIncomeCents: Math.round(federal.agiCents * PACK.coSlice) },
  ];
  const apportionment = slices.map((slice) => {
    if (slice.stateCode === 'TX') {
      return {
        stateCode: 'TX', sourceIncomeCents: slice.sourceIncomeCents,
        ratio: computeLaApportionmentRatio(slice.sourceIncomeCents, federal.agiCents),
        catalogTopRate: catalogRateLabel('TX'), taxCents: texas.stateTaxCents, method: 'plugin' as const,
      };
    }
    return apportionCatalogState(slice.stateCode, slice.sourceIncomeCents, federal.agiCents);
  });
  return { louisiana, texas, apportionment };
}
