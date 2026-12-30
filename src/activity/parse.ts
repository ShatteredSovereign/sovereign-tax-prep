/**
 * Map detected source CSVs into normalized workspace activity and 1099-B lots.
 */
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import type { Form1099B } from '../federal/types.ts';
import type { WorkspaceActivity } from '../return-workspace/types.ts';
import { csvCell, parseCsvTable, type CsvTable } from './csv.ts';
import { detectActivityCsvKind, type ActivityCsvKind } from './detect.ts';
import { walletFields } from './wallet-review.ts';

const MAX_SEEN_IDS = 20_000;

function yesReported(raw: string): boolean {
  return /^yes\b/i.test(raw.trim());
}

function termOf(raw: string): 'short' | 'long' {
  return raw.toUpperCase().includes('LONG') ? 'long' : 'short';
}

function parseBroker1099B(table: CsvTable): Form1099B[] {
  return table.rows.map((row, idx) => {
    const wash = parseDollarAmountToCents(csvCell(table, row, 'wash_sale_disallowed_box_1g'), `1099-B wash ${String(idx)}`);
    return {
      saleTxnId: csvCell(table, row, 'sale_txn_id'),
      statement: '1099-B',
      description: csvCell(table, row, 'symbol'),
      ticker: csvCell(table, row, 'symbol'),
      dateAcquired: csvCell(table, row, 'date_acquired'),
      dateSold: csvCell(table, row, 'date_sold'),
      proceedsCents: parseDollarAmountToCents(csvCell(table, row, 'proceeds_box_1d'), 'proceeds'),
      costBasisCents: parseDollarAmountToCents(csvCell(table, row, 'cost_basis_box_1e'), 'basis'),
      washSaleDisallowedCents: wash,
      term: termOf(csvCell(table, row, 'term')),
      basisReportedToIrs: yesReported(csvCell(table, row, 'basis_reported_to_irs')),
      quantity: Number(csvCell(table, row, 'quantity')),
    };
  });
}

function parseCrypto1099Da(table: CsvTable): Form1099B[] {
  return table.rows.map((row) => ({
    saleTxnId: csvCell(table, row, 'sale_txn_id'),
    statement: '1099-DA',
    digitalAsset: true,
    description: csvCell(table, row, 'digital_asset'),
    ticker: csvCell(table, row, 'digital_asset'),
    dateAcquired: csvCell(table, row, 'date_acquired'),
    dateSold: csvCell(table, row, 'date_sold'),
    proceedsCents: parseDollarAmountToCents(csvCell(table, row, 'net_proceeds_box_1f'), 'da proceeds'),
    costBasisCents: parseDollarAmountToCents(csvCell(table, row, 'cost_basis_box_1g'), 'da basis'),
    term: termOf(csvCell(table, row, 'holding_period')),
    basisReportedToIrs: yesReported(csvCell(table, row, 'basis_reported_to_irs')),
    quantity: Number(csvCell(table, row, 'units_sold')),
  }));
}

function activityRow(partial: WorkspaceActivity): WorkspaceActivity {
  return partial;
}

function parseBrokerActivity(table: CsvTable, accountId: string, sourceFile: string, ira: boolean): WorkspaceActivity[] {
  return table.rows.map((row) => activityRow({
    txnId: csvCell(table, row, 'txn_id'),
    date: csvCell(table, row, 'date'),
    accountId: csvCell(table, row, 'account') || accountId,
    action: csvCell(table, row, 'action').toUpperCase(),
    symbol: csvCell(table, row, 'symbol'),
    quantity: csvCell(table, row, 'quantity'),
    proceedsCents: parseDollarAmountToCents(csvCell(table, row, 'net_cash_change_usd'), 'net cash'),
    costCents: parseDollarAmountToCents(csvCell(table, row, 'price_usd'), 'price'),
    feeCents: parseDollarAmountToCents(csvCell(table, row, 'commission_fees_usd'), 'fees'),
    ira,
    sourceFile,
  }));
}

function parseCryptoExchange(table: CsvTable, accountId: string, sourceFile: string): WorkspaceActivity[] {
  return table.rows.map((row) => activityRow({
    ...walletFields(table, row, 'exchange'),
    txnId: csvCell(table, row, 'txn_id'),
    date: csvCell(table, row, 'date'),
    accountId,
    action: csvCell(table, row, 'txn_type').toUpperCase(),
    symbol: csvCell(table, row, 'asset'),
    quantity: csvCell(table, row, 'quantity'),
    proceedsCents: parseDollarAmountToCents(csvCell(table, row, 'net_usd_cash_change'), 'net usd'),
    costCents: parseDollarAmountToCents(csvCell(table, row, 'gross_usd'), 'gross usd'),
    feeCents: parseDollarAmountToCents(csvCell(table, row, 'fee_usd'), 'fee'),
    ira: false,
    sourceFile,
  }));
}

function parseOnchain(table: CsvTable, accountId: string, sourceFile: string): WorkspaceActivity[] {
  return table.rows.map((row) => activityRow({
    ...walletFields(table, row, 'chain'),
    txnId: csvCell(table, row, 'txn_id'),
    date: csvCell(table, row, 'date'),
    accountId,
    action: csvCell(table, row, 'onchain_action').toUpperCase(),
    symbol: csvCell(table, row, 'asset'),
    quantity: csvCell(table, row, 'quantity'),
    proceedsCents: parseDollarAmountToCents(csvCell(table, row, 'swap_principal_usdc'), 'swap principal'),
    costCents: parseDollarAmountToCents(csvCell(table, row, 'dex_lp_fee_usdc'), 'lp fee'),
    feeCents: parseDollarAmountToCents(csvCell(table, row, 'paymaster_gas_fee_usdc'), 'gas'),
    ira: false,
    sourceFile,
  }));
}

/** Parsed source file ready to merge into the working return. */
export interface ParsedActivityFile {
  readonly kind: ActivityCsvKind;
  readonly lots: readonly Form1099B[];
  readonly activity: readonly WorkspaceActivity[];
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

function dedupeActivity(rows: readonly WorkspaceActivity[]): WorkspaceActivity[] {
  const seen = new Map<string, WorkspaceActivity>();
  for (const row of rows) {
    if (repeatedActivity(row, seen)) continue;
    if (seen.size >= MAX_SEEN_IDS) fail('INVALID_INPUT', 'Too many unique transaction ids.');
    seen.set(row.txnId, row);
  }
  return [...seen.values()];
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
  if (kind === 'broker-1099b') return { kind, lots: parseBroker1099B(table), activity: [] };
  if (kind === 'crypto-1099da') return { kind, lots: parseCrypto1099Da(table), activity: [] };
  if (kind === 'broker-activity') {
    return { kind, lots: [], activity: dedupeActivity(parseBrokerActivity(table, input.accountId, input.filename, input.ira)) };
  }
  if (kind === 'crypto-exchange') {
    return { kind, lots: [], activity: dedupeActivity(parseCryptoExchange(table, input.accountId, input.filename)) };
  }
  return { kind, lots: [], activity: dedupeActivity(parseOnchain(table, input.accountId, input.filename)) };
}
