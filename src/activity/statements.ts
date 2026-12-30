/** Join statement evidence to sales without replacing FIFO or duplicating a disposition. */
import { fail } from '../core/errors.ts';
import { allocate } from './lot-units.ts';
import { isCalendarDate } from '../core/identity.ts';
import type { Form1099B } from '../federal/types.ts';
import type { ReturnWorkspace } from '../return-workspace/types.ts';
import type { ParsedActivityFile } from './parse.ts';

type Lots = readonly Form1099B[];
const UNITS_PER_SHARE = 100_000_000;

function groupSales(rows: Lots): Map<string, Form1099B[]> {
  const groups = new Map<string, Form1099B[]>();
  for (const row of rows) {
    if (row.saleTxnId === undefined) continue;
    if (!row.saleTxnId.trim()) fail('INVALID_INPUT', 'A sale is missing its transaction ID.');
    const group = groups.get(row.saleTxnId) ?? [];
    group.push(row);
    groups.set(row.saleTxnId, group);
  }
  return groups;
}

/** One sale can legitimately have two identical statement slices. Compare whole sale groups. */
function newStatementLots(previous: Lots, incoming: Lots): Form1099B[] {
  const prior = groupSales(previous);
  const lots: Form1099B[] = [];
  for (const [id, rows] of groupSales(incoming)) {
    const saved = prior.get(id);
    if (!saved) lots.push(...rows);
    else if (JSON.stringify(saved) !== JSON.stringify(rows)) {
      fail('INVALID_INPUT', 'A previously imported sale has different statement details. Review both files.');
    }
  }
  return lots;
}

function unseenTransactions(workspace: ReturnWorkspace, parsed: ParsedActivityFile): ParsedActivityFile['activity'] {
  const seen = new Map(workspace.activity.map((row) => [row.txnId, row]));
  return parsed.activity.filter((row) => {
    if (!row.txnId.trim()) fail('INVALID_INPUT', 'A transaction is missing its ID.');
    const saved = seen.get(row.txnId);
    if (!saved) return true;
    if (JSON.stringify({ ...saved, sourceFile: '' }) !== JSON.stringify({ ...row, sourceFile: '' })) {
      fail('INVALID_INPUT', 'A previously imported transaction has changed. Review both files.');
    }
    return false;
  });
}

function rolledOpening(workspace: ReturnWorkspace): string {
  const rolled = workspace.audit.some((event) => event.action === 'roll-forward')
    || workspace.savedYears?.some((entry) => entry.taxYear < workspace.taxYear);
  return rolled ? String(workspace.taxYear) + '-01-01' : '';
}

/** Roll-forward already included prior purchases in opening inventory. A standalone
 * return may still need full trading history to reconstruct its basis. */
export function newActivityRows(workspace: ReturnWorkspace, parsed: ParsedActivityFile): ParsedActivityFile {
  const start = rolledOpening(workspace);
  const statements = newStatementLots(workspace.individual.forms1099B, parsed.lots);
  const transactions = unseenTransactions(workspace, parsed);
  const lots = statements.filter((row) => row.dateSold >= start);
  const activity = transactions.filter((row) => row.date >= start);
  const distinct = statements.length + transactions.length;
  const duplicateCount = (parsed.duplicateCount ?? 0) + parsed.activity.length + parsed.lots.length - distinct;
  const priorYearSkipped = (parsed.priorYearSkipped ?? 0) + distinct - lots.length - activity.length;
  return { kind: parsed.kind, lots, activity, duplicateCount, priorYearSkipped };
}

function saleUnits(row: Form1099B): bigint {
  const value = Math.round(Math.abs(row.quantity ?? 0) * UNITS_PER_SHARE);
  if (!Number.isSafeInteger(value) || value === 0) fail('INVALID_INPUT', 'Check the units sold.');
  return BigInt(value);
}

function totalUnits(rows: Lots): bigint {
  return rows.reduce((sum, row) => sum + saleUnits(row), 0n);
}

function totalProceeds(rows: Lots): number {
  return rows.reduce((sum, row) => sum + row.proceedsCents, 0);
}

function validateMatch(sales: Lots, reports: Lots): void {
  const anchor = sales[0];
  const sameSale = [...sales, ...reports].every((row) =>
    row.dateSold === anchor?.dateSold && row.description.toUpperCase() === anchor.description.toUpperCase());
  if (reports.some((r) => r.statement === '1099-DA') && !anchor?.digitalAsset) {
    fail('INVALID_INPUT', 'A 1099-DA statement does not match the security sold.');
  }
  if (!sameSale || totalUnits(sales) !== totalUnits(reports) || totalProceeds(sales) !== totalProceeds(reports)) {
    fail('INVALID_INPUT', 'Statement and trading activity disagree on a sale. Check the dates, symbol, quantity and net proceeds.');
  }
}

function correctedLot(sale: Form1099B, reported: Form1099B): Form1099B {
  const covered = reported.basisReportedToIrs;
  const delta = reported.costBasisCents - sale.costBasisCents;
  const wash = reported.washSaleDisallowedCents ?? 0;
  // Per Form 8949 instructions, covered corrections go in (g), other corrections in (e).
  return {
    ...sale,
    statement: reported.statement,
    basisReportedToIrs: covered,
    ...(wash > 0 ? { washSaleDisallowedCents: wash } : {}),
    ...(delta !== 0 ? { adjustmentCode: 'B' } : {}),
    ...(covered && delta !== 0 ? { costBasisCents: reported.costBasisCents, adjustmentCents: delta + wash } : {}),
  };
}

function singleReport(sales: Lots, report: Form1099B): Lots {
  if (sales.length === 1) return sales.map((sale) => correctedLot(sale, report));
  let left = saleUnits(report);
  let basis = report.costBasisCents;
  let wash = report.washSaleDisallowedCents ?? 0;
  return sales.map((sale) => {
    const size = saleUnits(sale);
    const costBasisCents = allocate(basis, size, left);
    const washSaleDisallowedCents = allocate(wash, size, left);
    left -= size;
    basis -= costBasisCents;
    wash -= washSaleDisallowedCents;
    return correctedLot(sale, { ...report, costBasisCents, washSaleDisallowedCents });
  });
}

function matchedRows(sales: Lots, reports: Lots): Lots {
  validateMatch(sales, reports);
  const first = reports[0];
  if (!first) return sales;
  if (reports.length === 1) return singleReport(sales, first);
  const uniform = reports.every((r) => r.statement === first.statement && !r.basisReportedToIrs && !r.washSaleDisallowedCents);
  return uniform ? noncoveredRows(sales, reports) : mixedRows(sales, reports);
}

function noncoveredRows(sales: Lots, reports: Lots): Lots {
  // Match each available slice once. Unspecified acquisition dates must come from FIFO.
  const known = new Map<string, Form1099B[]>();
  for (const row of reports) {
    const key = sliceKey(row);
    const list = known.get(key) ?? [];
    list.push(row);
    known.set(key, list);
  }
  return sales.map((row) => {
    const report = known.get(sliceKey(row))?.pop();
    if (report) return correctedLot(row, report);
    return { ...row, statement: reports[0]?.statement, basisReportedToIrs: false, adjustmentCode: 'B' };
  });
}

function sliceKey(row: Form1099B): string {
  return row.dateAcquired + '/' + String(saleUnits(row));
}

function mixedRows(sales: Lots, reports: Lots): Lots {
  const remaining = [...reports];
  const results = sales.map((sale) => {
    const index = remaining.findIndex((r) => r.dateAcquired === sale.dateAcquired && r.quantity === sale.quantity);
    if (index < 0) fail('INVALID_INPUT', 'Check the reported basis of each lot in this split sale.');
    const [report] = remaining.splice(index, 1);
    if (!report) fail('INVALID_INPUT', 'Missing statement lot.');
    return correctedLot(sale, report);
  });
  if (remaining.length) fail('INVALID_INPUT', 'Unmatched statement lots. Check split sale details.');
  return results;
}

/** Keep standalone sales, reconcile overlapping sources and require evidence for unknown dates. */
export function reconcileSales(computed: Lots, statements: Lots): Form1099B[] {
  const reports = groupSales(statements);
  const joined = computed.filter((lot) => lot.saleTxnId === undefined);
  for (const [id, sales] of groupSales(computed)) {
    const matched = reports.get(id);
    joined.push(...(matched ? matchedRows(sales, matched) : sales));
    reports.delete(id);
  }
  const standalone = statements.filter((lot) => lot.saleTxnId === undefined || reports.has(lot.saleTxnId));
  if (standalone.some((lot) => !isCalendarDate(lot.dateAcquired))) {
    fail('INVALID_INPUT', 'Import the matching activity and opening lots to recover the missing date and basis.');
  }
  return [...joined, ...standalone];
}
