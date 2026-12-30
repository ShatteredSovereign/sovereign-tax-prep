/**
 * Map detected source CSVs into normalized workspace activity and 1099-B lots.
 */
import { fail, TaxPrepError } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import type { Form1099B } from '../federal/types.ts';
import type { WorkspaceActivity } from '../return-workspace/types.ts';
import { csvCell, parseCsvTable, type CsvTable } from './csv.ts';
import { detectActivityCsvKind, type ActivityCsvKind } from './detect.ts';
import { walletFields } from './wallet-review.ts';
import { validateActivity, validateStatement, saleQuantity, sourceAmount } from './import-validation.ts';

const MAX_SEEN_IDS = 20_000;

function yesReported(raw: string): boolean {
  if (!/^(yes|no)\b/i.test(raw)) fail('INVALID_INPUT', 'Specify whether basis was reported to the IRS.');
  return /^yes\b/i.test(raw);
}

function termOf(raw: string, acquired: string): 'short' | 'long' {
  if (/^long(?:[ _-]?term)?$/i.test(raw)) return 'long';
  if (/^short(?:[ _-]?term)?$/i.test(raw)) return 'short';
  // Missing dates cannot stand alone. FIFO supplies the holding period on reconciliation.
  if (/^(?:UNKNOWN|VARIOUS)?$/i.test(acquired) && /^(?:UNKNOWN)?$/i.test(raw)) return 'short';
  fail('INVALID_INPUT', 'Check the reported holding period.');
}

function sourceRows<T>(table: CsvTable, read: (row: readonly string[]) => T): T[] {
  return table.rows.map((row, index) => {
    try {
      return read(row);
    } catch (error) {
      if (!(error instanceof TaxPrepError)) throw error;
      const reason = error.message.split(': ', 1)[0] ?? 'Check the source fields.';
      fail(error.code, 'CSV data row ' + String(index + 1) + '. ' + reason);
    }
  });
}

function sourceAccount(table: CsvTable, row: readonly string[], fallback: string): string {
  return row[table.headers.indexOf('account')] || fallback;
}

function parseBroker1099B(table: CsvTable): Form1099B[] {
  return sourceRows(table, (row) => {
    const wash = parseDollarAmountToCents(csvCell(table, row, 'wash_sale_disallowed_box_1g'), '1099-B wash');
    return validateStatement({
      saleTxnId: csvCell(table, row, 'sale_txn_id'),
      statement: '1099-B',
      description: csvCell(table, row, 'symbol'),
      ticker: csvCell(table, row, 'symbol'),
      dateAcquired: csvCell(table, row, 'date_acquired'),
      dateSold: csvCell(table, row, 'date_sold'),
      proceedsCents: sourceAmount(csvCell(table, row, 'proceeds_box_1d'), 'proceeds'),
      costBasisCents: sourceAmount(csvCell(table, row, 'cost_basis_box_1e'), 'basis'),
      washSaleDisallowedCents: wash,
      term: termOf(csvCell(table, row, 'term'), csvCell(table, row, 'date_acquired')),
      basisReportedToIrs: yesReported(csvCell(table, row, 'basis_reported_to_irs')),
      quantity: saleQuantity(csvCell(table, row, 'quantity')),
    });
  });
}

function parseCrypto1099Da(table: CsvTable): Form1099B[] {
  return sourceRows(table, (row) => validateStatement({
    saleTxnId: csvCell(table, row, 'sale_txn_id'),
    statement: '1099-DA',
    digitalAsset: true,
    description: csvCell(table, row, 'digital_asset'),
    ticker: csvCell(table, row, 'digital_asset'),
    dateAcquired: csvCell(table, row, 'date_acquired'),
    dateSold: csvCell(table, row, 'date_sold'),
    proceedsCents: sourceAmount(csvCell(table, row, 'net_proceeds_box_1f'), 'DA proceeds'),
    costBasisCents: sourceAmount(csvCell(table, row, 'cost_basis_box_1g'), 'DA basis'),
    term: termOf(csvCell(table, row, 'holding_period'), csvCell(table, row, 'date_acquired')),
    basisReportedToIrs: yesReported(csvCell(table, row, 'basis_reported_to_irs')),
    quantity: saleQuantity(csvCell(table, row, 'units_sold')),
  }));
}

function parseBrokerActivity(table: CsvTable, accountId: string, sourceFile: string, ira: boolean): WorkspaceActivity[] {
  return sourceRows(table, (row) => validateActivity({
    txnId: csvCell(table, row, 'txn_id'),
    date: csvCell(table, row, 'date'),
    accountId: sourceAccount(table, row, accountId),
    action: csvCell(table, row, 'action').toUpperCase(),
    symbol: csvCell(table, row, 'symbol'),
    quantity: csvCell(table, row, 'quantity'),
    ...netCash(csvCell(table, row, 'net_cash_change_usd')),
    costCents: parseDollarAmountToCents(csvCell(table, row, 'price_usd'), 'price'),
    feeCents: parseDollarAmountToCents(csvCell(table, row, 'commission_fees_usd'), 'fees'),
    ira,
    sourceFile,
  }, csvCell(table, row, 'net_cash_change_usd')));
}

function netCash(raw: string) {
  const proceedsCents = parseDollarAmountToCents(raw, 'net cash');
  return /\d/.test(raw) ? { proceedsCents } : { proceedsCents, cashSource: 'unreported' as const };
}

/** Older imports identify swaps by their quote and wallet transfers by action. */
export function tokenOnly(row: WorkspaceActivity): boolean {
  if (row.swapQuote) return true;
  if (row.cashSource) return row.cashSource === 'onchain';
  return !!row.digitalAsset && /^(INBOUND|OUTBOUND)_TRANSFER$/.test(row.action);
}

/** Tag only ambiguous transfers so reimporting a previously recognized swap stays idempotent. */
function cashOrigin(row: WorkspaceActivity, chain: boolean): WorkspaceActivity {
  return tokenOnly(row) === chain ? row : { ...row, cashSource: chain ? 'onchain' : 'usd' };
}

function parseCryptoExchange(table: CsvTable, accountId: string, sourceFile: string): WorkspaceActivity[] {
  return sourceRows(table, (row) => validateActivity({
    ...walletFields(table, row, 'exchange'),
    txnId: csvCell(table, row, 'txn_id'),
    date: csvCell(table, row, 'date'),
    accountId: sourceAccount(table, row, accountId),
    action: csvCell(table, row, 'txn_type').toUpperCase(),
    symbol: csvCell(table, row, 'asset'),
    quantity: csvCell(table, row, 'quantity'),
    ...netCash(csvCell(table, row, 'net_usd_cash_change')),
    costCents: parseDollarAmountToCents(csvCell(table, row, 'gross_usd'), 'gross usd'),
    feeCents: parseDollarAmountToCents(csvCell(table, row, 'fee_usd'), 'fee'),
    ira: false,
    sourceFile,
  }, csvCell(table, row, 'net_usd_cash_change'))).map(row => cashOrigin(row, false));
}

function parseOnchain(table: CsvTable, accountId: string, sourceFile: string): WorkspaceActivity[] {
  return sourceRows(table, (row) => validateActivity({
    ...walletFields(table, row, 'chain'),
    txnId: csvCell(table, row, 'txn_id'),
    date: csvCell(table, row, 'date'),
    accountId: sourceAccount(table, row, accountId),
    action: csvCell(table, row, 'onchain_action').toUpperCase(),
    symbol: csvCell(table, row, 'asset'),
    quantity: csvCell(table, row, 'quantity'),
    proceedsCents: parseDollarAmountToCents(csvCell(table, row, 'swap_principal_usdc'), 'swap principal'),
    costCents: parseDollarAmountToCents(csvCell(table, row, 'dex_lp_fee_usdc'), 'lp fee'),
    feeCents: parseDollarAmountToCents(csvCell(table, row, 'paymaster_gas_fee_usdc'), 'gas'),
    ira: false,
    sourceFile,
  }, csvCell(table, row, 'swap_principal_usdc'))).map(row => cashOrigin(row, true));
}

/** Parsed source file ready to merge into the working return. */
export interface ParsedActivityFile {
  readonly kind: ActivityCsvKind;
  readonly lots: readonly Form1099B[];
  readonly activity: readonly WorkspaceActivity[];
  readonly duplicateCount?: number;
  readonly priorYearSkipped?: number;
}

function repeatedActivity(row: WorkspaceActivity, seen: ReadonlyMap<string, WorkspaceActivity>): boolean {
  if (!row.txnId.trim()) fail('INVALID_INPUT', 'A transaction is missing its ID.');
  const saved = seen.get(row.txnId);
  if (!saved) return false;
  if (JSON.stringify(saved) !== JSON.stringify(row)) {
    fail('INVALID_INPUT', 'One transaction ID has conflicting details in this file. Review the source rows.');
  }
  return true;
}

function dedupeActivity(kind: ActivityCsvKind, rows: readonly WorkspaceActivity[]): ParsedActivityFile {
  const seen = new Map<string, WorkspaceActivity>();
  for (const row of rows) {
    if (repeatedActivity(row, seen)) continue;
    if (seen.size >= MAX_SEEN_IDS) fail('INVALID_INPUT', 'Too many unique transaction ids.');
    seen.set(row.txnId, row);
  }
  return { kind, lots: [], activity: [...seen.values()], duplicateCount: rows.length - seen.size };
}

/** Parse one source CSV. Unknown layouts fail closed. */
export function parseActivityCsv(input: {
  readonly text: string;
  readonly filename: string;
  readonly accountId: string;
  readonly ira: boolean;
}): ParsedActivityFile {
  const table = parseCsvTable(input.text);
  const kind = detectActivityCsvKind(table);
  if (kind === 'unknown') fail('INVALID_INPUT', `Unrecognized activity CSV layout in ${input.filename}.`);
  if (input.ira && kind !== 'broker-activity') fail('INVALID_INPUT', 'IRA selection applies only to brokerage activity files.');
  if (kind === 'broker-1099b') return { kind, lots: parseBroker1099B(table), activity: [] };
  if (kind === 'crypto-1099da') return { kind, lots: parseCrypto1099Da(table), activity: [] };
  const accountId = sanitizeText(input.accountId);
  if (kind === 'broker-activity') {
    return dedupeActivity(kind, parseBrokerActivity(table, accountId, input.filename, input.ira));
  }
  if (kind === 'crypto-exchange') {
    return dedupeActivity(kind, parseCryptoExchange(table, accountId, input.filename));
  }
  return dedupeActivity(kind, parseOnchain(table, accountId, input.filename));
}
