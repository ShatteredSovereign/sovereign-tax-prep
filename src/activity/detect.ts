/**
 * Detect source-document CSV layouts from headers. Layouts are general;
 * they are not tied to a particular client or account number.
 */
import { csvHasHeaders, type CsvTable } from './csv.ts';

export type ActivityCsvKind =
  | 'broker-activity'
  | 'broker-1099b'
  | 'crypto-exchange'
  | 'crypto-1099da'
  | 'onchain-ledger'
  | 'unknown';

/** Identify the source CSV layout from its header row. */
export function detectActivityCsvKind(table: CsvTable): ActivityCsvKind {
  if (csvHasHeaders(table, ['sale_txn_id', 'proceeds_box_1d', 'cost_basis_box_1e'])) return 'broker-1099b';
  if (csvHasHeaders(table, ['sale_txn_id', 'digital_asset', 'net_proceeds_box_1f'])) return 'crypto-1099da';
  if (csvHasHeaders(table, ['txn_id', 'action', 'symbol', 'net_cash_change_usd'])) return 'broker-activity';
  if (csvHasHeaders(table, ['txn_id', 'txn_type', 'asset', 'spot_price_usd'])) return 'crypto-exchange';
  if (csvHasHeaders(table, ['txn_id', 'onchain_action', 'asset'])) return 'onchain-ledger';
  return 'unknown';
}
