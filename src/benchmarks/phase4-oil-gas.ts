/**
 * Deterministic Oil & Gas Lease Operating Statements for the Phase 4 pack.
 */
import { dollars } from '../core/money.ts';
import type { OilGasLosInput } from '../workpapers/types.ts';
const LOS = {
  royaltyPriorGross: 6_000, royaltyCurrentGross: 8_000, royaltyGrossStep: 250, royaltySevBase: 240, royaltySevStep: 12,
  royaltyBasisBase: 18_000, royaltyBasisStep: 500, royaltyUnitsSold: 800, royaltyUnitsStep: 10, royaltyUnitsRemain: 7_200,
  royaltyPyNet: 5_400, royaltyPyStep: 180, wiPriorGross: 14_000, wiCurrentGross: 18_000, wiGrossStep: 400,
  wiLoeBase: 3_200, wiLoeStep: 80, wiSevBase: 510, wiSevStep: 15, wiIdc: 1_200, wiDeprBase: 900, wiDeprStep: 25,
  wiBasisBase: 42_000, wiBasisStep: 800, wiUnitsSold: 1_000, wiUnitsStep: 20, wiUnitsRemain: 9_000, wiPyNet: 7_800,
  wiPyStep: 210, royaltyCount: 8, workingCount: 6, idPad: 2,
} as const;

function royaltyLos(index: number, priorYear: boolean): OilGasLosInput {
  const orri = index % 2 === 1;
  return {
    losId: `los-royalty-${String(index).padStart(LOS.idPad, '0')}`,
    propertyName: `${orri ? 'ORRI' : 'Royalty'} Haynesville ${String(index)}`,
    interestKind: orri ? 'orri' : 'royalty',
    destination: 'schedule-e',
    grossRoyaltyOrWorkingCents: dollars((priorYear ? LOS.royaltyPriorGross : LOS.royaltyCurrentGross) + index * LOS.royaltyGrossStep),
    leaseOperatingExpenseCents: 0,
    severanceTaxCents: dollars(LOS.royaltySevBase + index * LOS.royaltySevStep),
    idcCents: 0,
    depreciationCents: 0,
    depletionMethod: index % 2 === 0 ? 'percentage' : 'cost',
    costBasisCents: dollars(LOS.royaltyBasisBase + index * LOS.royaltyBasisStep),
    unitsSold: LOS.royaltyUnitsSold + index * LOS.royaltyUnitsStep,
    remainingUnits: LOS.royaltyUnitsRemain - index * LOS.royaltyUnitsStep,
    pyNetCents: priorYear ? null : dollars(LOS.royaltyPyNet + index * LOS.royaltyPyStep),
  };
}

function workingLos(index: number, priorYear: boolean): OilGasLosInput {
  return {
    losId: `los-wi-${String(index).padStart(LOS.idPad, '0')}`,
    propertyName: `WI Cotton Valley ${String(index)}`,
    interestKind: 'working',
    destination: 'schedule-c',
    grossRoyaltyOrWorkingCents: dollars((priorYear ? LOS.wiPriorGross : LOS.wiCurrentGross) + index * LOS.wiGrossStep),
    leaseOperatingExpenseCents: dollars(LOS.wiLoeBase + index * LOS.wiLoeStep),
    severanceTaxCents: dollars(LOS.wiSevBase + index * LOS.wiSevStep),
    idcCents: dollars(index % 2 === 0 ? LOS.wiIdc : 0),
    depreciationCents: dollars(LOS.wiDeprBase + index * LOS.wiDeprStep),
    depletionMethod: index % 2 === 0 ? 'cost' : 'percentage',
    costBasisCents: dollars(LOS.wiBasisBase + index * LOS.wiBasisStep),
    unitsSold: LOS.wiUnitsSold + index * LOS.wiUnitsStep,
    remainingUnits: LOS.wiUnitsRemain - index * LOS.wiUnitsStep,
    pyNetCents: priorYear ? null : dollars(LOS.wiPyNet + index * LOS.wiPyStep),
  };
}

/** Eight royalty/ORRI plus six working-interest LOS rows. */
export function generatePhase4OilGasLos(priorYear: boolean): readonly OilGasLosInput[] {
  const rows: OilGasLosInput[] = [];
  for (let i = 0; i < LOS.royaltyCount; i += 1) rows.push(royaltyLos(i, priorYear));
  for (let i = 0; i < LOS.workingCount; i += 1) rows.push(workingLos(i, priorYear));
  return rows;
}

/** IDC currently deducted under §263(c) plus current-year §59(e) amortization. */
export function oilGasAmtPreferenceCents(rows: readonly OilGasLosInput[]): number {
  return rows.reduce((acc, row) => acc + row.idcCents, 0);
}
