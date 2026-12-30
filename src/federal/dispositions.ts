/** The same adjusted columns feed Form 8949, its statement groups and Schedule D. */
import { fail } from '../core/errors.ts';
import { detectWashSales, type Form8949AdjustedRow } from './wash-sales.ts';
import type { Form1040Input, Form1099B } from './types.ts';
import { computeScheduleB, k1CapitalTotals } from './schedules-income.ts';
import { shareholderReviews, type ShareholderRow } from './shareholder-distributions.ts';

/** Form 8949 categories for securities and digital assets. */
export type ReportingBox = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L';

/** An adjusted sale or a separately supported owner distribution in its Schedule D category. */
export type DispositionRow = (Form8949AdjustedRow | ShareholderRow) & { readonly reportingBox: ReportingBox };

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

function form8949(input: Form1040Input) {
  const lots = input.forms1099B ?? [];
  const adjusted = detectWashSales(lots, input.openSecurityLots, input.retirementSales);
  const rows: DispositionRow[] = lots.map((lot, index) => {
    const row = adjusted.rows[index];
    if (!row) fail('INVALID_INPUT', 'Missing adjusted disposition.');
    return { ...row, reportingBox: reportingBox(lot) };
  });
  const owners = shareholderReviews(input.scheduleK1s);
  for (const row of owners.rows) rows.push({ ...row, reportingBox: row.term === 'short' ? 'C' : 'F' });
  return { rows, owners: owners.reviews };
}

/** Keep the statement order, followed by supported distributions outside brokerage reporting. */
export function dispositionRows(input: Form1040Input): DispositionRow[] {
  return form8949(input).rows;
}

/** All transactions are itemized, so none are also counted on 1a or 8a. */
export function scheduleDTotals(input: Form1040Input) {
  const { rows, owners } = form8949(input);
  const sum = (boxes: string) => rows.reduce((n, row) => n + (boxes.includes(row.reportingBox) ? row.gainOrLossCents : 0), 0);
  return {
    shortCovered: sum('AG'), shortNoncovered: sum('BH'), shortOther: sum('CI'),
    longCovered: sum('DJ'), longNoncovered: sum('EK'), longOther: sum('FL'),
    ...k1CapitalTotals(input),
    equipment: input.form4797LongTermGainCents ?? 0,
    owners,
    distributions: computeScheduleB(input).capitalGainDistributionsCents,
  };
}
