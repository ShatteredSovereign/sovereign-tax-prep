/**
 * Statutory Medicare Part B & Part D IRMAA (Income-Related Monthly Adjustment Amount)
 * cliff tables for 2024, 2025, and 2026 (2-year lookback MAGI thresholds).
 * IRMAA is a hard cliff: exceeding a tier threshold by $0.01 triggers the full annual surcharge.
 */
import { assertCents, dollars, type Cents } from '../core/money.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';
import rawTables from './irmaa-tables.json' with { type: 'json' };
import type { IrmaaAssessment, IrmaaTier } from './types.ts';

const MONTHS_PER_YEAR = 12;
const CENTS_PER_DOLLAR = 100;
const YEAR_2026 = 2026;
const JOINT_SPOUSE_COUNT = 2;

interface RawTierRow {
  readonly tier: number;
  readonly label: string;
  readonly threshold: number;
  readonly partB: number;
  readonly partD: number;
}

function parseTiers(rows: readonly RawTierRow[]): readonly IrmaaTier[] {
  return rows.map((r) => ({
    tier: r.tier,
    label: r.label,
    thresholdCents: dollars(r.threshold),
    partBAnnualPerPersonCents: Math.round(r.partB * MONTHS_PER_YEAR * CENTS_PER_DOLLAR),
    partDAnnualPerPersonCents: Math.round(r.partD * MONTHS_PER_YEAR * CENTS_PER_DOLLAR),
  }));
}

const TABLES_2025 = {
  single: parseTiers(rawTables['2025'].single),
  mfj: parseTiers(rawTables['2025'].mfj),
  mfs: parseTiers(rawTables['2025'].mfs),
};

const TABLES_2026 = {
  single: parseTiers(rawTables['2026'].single),
  mfj: parseTiers(rawTables['2026'].mfj),
  mfs: parseTiers(rawTables['2026'].mfs),
};

function findIrmaaTierIndex(magi: Cents, table: readonly IrmaaTier[]): number {
  let matched = 0;
  for (let i = 1; i < table.length; i++) {
    const entry = table[i];
    if (entry !== undefined && magi > entry.thresholdCents) matched = i;
  }
  return matched;
}

function selectIrmaaTable(filingStatus: FilingStatus, taxYear: TaxYear): readonly IrmaaTier[] {
  const yearSet = taxYear === YEAR_2026 ? TABLES_2026 : TABLES_2025;
  if (filingStatus === 'mfj' || filingStatus === 'qss') return yearSet.mfj;
  if (filingStatus === 'mfs') return yearSet.mfs;
  return yearSet.single;
}

/**
 * Assess Medicare IRMAA surcharge tier and exact cents remaining until the next cliff.
 * Strictly greater than threshold triggers the tier (MAGI == threshold stays in lower tier).
 */
export function assessIrmaa(params: {
  readonly magiCents: Cents;
  readonly filingStatus: FilingStatus;
  readonly taxYear: TaxYear;
  readonly bothSpousesOnMedicare?: boolean;
}): IrmaaAssessment {
  const magi = assertCents(params.magiCents, 'magiCents');
  const table = selectIrmaaTable(params.filingStatus, params.taxYear);
  const matchedIndex = findIrmaaTierIndex(magi, table);
  const current = table[matchedIndex] as IrmaaTier;
  const next = table[matchedIndex + 1];
  const perPerson = current.partBAnnualPerPersonCents + current.partDAnnualPerPersonCents;
  const multiplier = params.filingStatus === 'mfj' && (params.bothSpousesOnMedicare ?? true) ? JOINT_SPOUSE_COUNT : 1;
  return {
    taxYear: params.taxYear,
    filingStatus: params.filingStatus,
    magiCents: magi,
    tier: current.tier,
    tierLabel: current.label,
    cliffTriggered: current.tier > 0,
    partBAnnualPerPersonCents: current.partBAnnualPerPersonCents,
    partDAnnualPerPersonCents: current.partDAnnualPerPersonCents,
    totalAnnualPerPersonCents: perPerson,
    householdAnnualCents: perPerson * multiplier,
    nextCliffThresholdCents: next ? next.thresholdCents : null,
    centsToNextCliff: next ? Math.max(0, next.thresholdCents - magi) : null,
  };
}
