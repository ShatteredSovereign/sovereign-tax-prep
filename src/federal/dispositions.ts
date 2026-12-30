/** The same adjusted columns feed Form 8949, its statement groups and Schedule D. */
import { fail } from '../core/errors.ts';
import { detectWashSales, type Form8949AdjustedRow } from './wash-sales.ts';
import type { Form1040Input, Form1099B } from './types.ts';
import { computeScheduleB, k1CapitalTotals } from './schedules-income.ts';

/** Form 8949 categories for securities and digital assets. */
export type ReportingBox = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L';

/** One sale with the wash adjustment and statement category used by Schedule D. */
export interface DispositionRow extends Form8949AdjustedRow {
  readonly reportingBox: ReportingBox;
}

function digitalBox(lot: Form1099B): ReportingBox {
  const short = lot.term === 'short';
  if (lot.statement !== '1099-DA') return short ? 'I' : 'L';
  if (lot.basisReportedToIrs) return short ? 'G' : 'J';
  return short ? 'H' : 'K';
}

function usesDigitalBoxes(lot: Form1099B): boolean {
  return lot.statement === '1099-DA' || (lot.digitalAsset === true && lot.statement !== '1099-B');
}

/** A missing statement differs from a present statement with unreported basis. */
export function reportingBox(lot: Form1099B): ReportingBox {
  if (usesDigitalBoxes(lot)) return digitalBox(lot);
  const short = lot.term === 'short';
  if (lot.statement === 'none') return short ? 'C' : 'F';
  if (lot.basisReportedToIrs) return short ? 'A' : 'D';
  return short ? 'B' : 'E';
}

/** Preserve statement order so each sale retains its own adjusted Form 8949 columns. */
export function dispositionRows(input: Form1040Input): DispositionRow[] {
  const lots = input.forms1099B ?? [];
  const adjusted = detectWashSales(lots, input.openSecurityLots, input.retirementSales);
  return lots.map((lot, index) => {
    const row = adjusted.rows[index];
    if (!row) fail('INVALID_INPUT', 'Missing adjusted disposition.');
    return { ...row, reportingBox: reportingBox(lot) };
  });
}

/** All transactions are itemized, so none are also counted on 1a or 8a. */
export function scheduleDTotals(input: Form1040Input) {
  const rows = dispositionRows(input);
  const sum = (boxes: string) => rows.reduce((n, row) => n + (boxes.includes(row.reportingBox) ? row.gainOrLossCents : 0), 0);
  return {
    shortCovered: sum('AG'), shortNoncovered: sum('BH'), shortOther: sum('CI'),
    longCovered: sum('DJ'), longNoncovered: sum('EK'), longOther: sum('FL'),
    ...k1CapitalTotals(input),
    distributions: computeScheduleB(input).capitalGainDistributionsCents,
  };
}
