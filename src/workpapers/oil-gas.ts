/**
 * Oil & Gas Lease Operating Statement mapping.
 * Royalty / ORRI -> Schedule E Part I; working interests -> Schedule C or E via K-1.
 * Percentage depletion uses the independent-producer 15% rate limited to property net.
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, type Cents } from '../core/money.ts';
import { crossFootColumns } from './crossfoot.ts';
import type { OilGasLosInput, OilGasLosResult } from './types.ts';

const PERCENTAGE_DEPLETION_BPS = 1_500;

function assertNonNeg(value: number, label: string): Cents {
  const cents = assertCents(value, label);
  if (cents < 0) fail('INVALID_INPUT', `${label} must be non-negative cents`);
  return cents;
}

function costDepletionCents(basisCents: Cents, unitsSold: number, remainingUnits: number): Cents {
  if (!Number.isFinite(unitsSold) || !Number.isFinite(remainingUnits) || unitsSold < 0 || remainingUnits < 0) {
    fail('INVALID_INPUT', 'Oil & gas units sold and remaining units must be finite and non-negative.');
  }
  const denom = unitsSold + remainingUnits;
  if (denom === 0 || unitsSold === 0 || basisCents === 0) return 0;
  return Math.round((basisCents * unitsSold) / denom);
}

function percentageDepletionCents(grossCents: Cents, netBeforeDepletionCents: Cents): Cents {
  const raw = applyRateBps(grossCents, PERCENTAGE_DEPLETION_BPS);
  return Math.min(raw, clampMinZero(netBeforeDepletionCents));
}

function depletionCents(input: OilGasLosInput, netBeforeDepletionCents: Cents): Cents {
  if (input.depletionMethod === 'cost') {
    return costDepletionCents(assertNonNeg(input.costBasisCents, 'costBasisCents'), input.unitsSold, input.remainingUnits);
  }
  return percentageDepletionCents(assertNonNeg(input.grossRoyaltyOrWorkingCents, 'grossRoyaltyOrWorkingCents'), netBeforeDepletionCents);
}

function workingInterestExpenses(input: OilGasLosInput): Cents {
  return assertNonNeg(input.leaseOperatingExpenseCents, 'leaseOperatingExpenseCents')
    + assertNonNeg(input.severanceTaxCents, 'severanceTaxCents')
    + assertNonNeg(input.idcCents, 'idcCents')
    + assertNonNeg(input.depreciationCents, 'depreciationCents');
}

function assertDestination(input: OilGasLosInput): void {
  if (input.interestKind === 'royalty' || input.interestKind === 'orri') {
    if (input.destination !== 'schedule-e') {
      fail('INVALID_INPUT', 'Royalty and ORRI Lease Operating Statements map to Schedule E Part I.');
    }
    return;
  }
  if (input.destination !== 'schedule-c' && input.destination !== 'k1') {
    fail('INVALID_INPUT', 'Direct working interests map to Schedule C or Schedule E via K-1.');
  }
}

/** Compute one LOS and its Schedule C / E / K-1 mapping. */
export function computeOilGasLos(input: OilGasLosInput): OilGasLosResult {
  assertDestination(input);
  const grossCents = assertNonNeg(input.grossRoyaltyOrWorkingCents, 'grossRoyaltyOrWorkingCents');
  const expensesCents = input.interestKind === 'working' ? workingInterestExpenses(input) : assertNonNeg(input.severanceTaxCents, 'severanceTaxCents');
  const netBeforeDepletion = grossCents - expensesCents;
  const depletion = depletionCents(input, netBeforeDepletion);
  const netCents = netBeforeDepletion - depletion;
  return {
    losId: input.losId,
    propertyName: input.propertyName,
    interestKind: input.interestKind,
    destination: input.destination,
    grossCents,
    expensesCents,
    depletionCents: depletion,
    netCents,
    columns: crossFootColumns(input.pyNetCents, netCents, null),
  };
}

/** Sum LOS nets destined for Schedule E Part I (royalty / ORRI / K-1 working interest). */
export function scheduleEOilGasNetCents(results: readonly OilGasLosResult[]): Cents {
  return results
    .filter((row) => row.destination === 'schedule-e' || row.destination === 'k1')
    .reduce((acc, row) => acc + row.netCents, 0);
}

/** Sum LOS nets destined for Schedule C working interests. */
export function scheduleCOilGasNetCents(results: readonly OilGasLosResult[]): Cents {
  return results.filter((row) => row.destination === 'schedule-c').reduce((acc, row) => acc + row.netCents, 0);
}
