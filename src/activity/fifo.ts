/**
 * Per-account FIFO lot engine. Sales consume the oldest lots in that account.
 * IRA purchases remain available as wash-sale replacement lots.
 */
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import type { Form1099B, OpenSecurityLotInput } from '../federal/types.ts';
import type { WorkspaceActivity, WorkspaceLot } from '../return-workspace/types.ts';

const QTY_SCALE = 100_000_000;

interface MutableLot {
  lotId: string;
  accountId: string;
  symbol: string;
  qty: number;
  dateAcquired: string;
  costCents: Cents;
  ira: boolean;
}

function qtyMicros(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) fail('INVALID_INPUT', `Quantity must be a number; received ${raw}`);
  const qty = Math.abs(n);
  return Math.round(qty * QTY_SCALE);
}

function isSection1256(action: string): boolean {
  return action.includes('1256');
}

function isBuy(action: string): boolean {
  if (isSection1256(action)) return false;
  return action.includes('BUY') || action.includes('RSU') || action.includes('MINT');
}

function isSell(action: string): boolean {
  if (isSection1256(action)) return false;
  return action.includes('SELL') || action.includes('REDEEM');
}

function isOutbound(action: string): boolean {
  return action.includes('WITHDRAWAL') || action.includes('OUTBOUND') || action === 'CRYPTO_WITHDRAWAL';
}

function isInbound(action: string): boolean {
  if (action.includes('RSU') || action.includes('STAKING') || action.includes('EXTERNAL')) return false;
  return action.includes('DEPOSIT') || action.includes('INBOUND') || action.includes('TRANSFER_IN');
}

function lotKey(accountId: string, symbol: string): string {
  return `${accountId}::${symbol.toUpperCase()}`;
}

function takeFifo(lots: MutableLot[], need: number, sold: string): { readonly cost: Cents; readonly acquired: string } {
  let remaining = need;
  let cost = 0;
  let acquired = sold;
  for (const lot of lots) {
    if (remaining <= 0) break;
    if (lot.qty <= 0) continue;
    const take = Math.min(lot.qty, remaining);
    const portion = lot.qty === 0 ? 0 : Math.round((lot.costCents * take) / lot.qty);
    cost += portion;
    lot.costCents -= portion;
    lot.qty -= take;
    remaining -= take;
    acquired = lot.dateAcquired;
  }
  if (remaining > 0) fail('INVALID_INPUT', 'Sale quantity exceeds open lots for this account and symbol.');
  return { cost: assertCents(cost, 'fifoCost'), acquired };
}

function holdingTerm(acquired: string, sold: string): 'short' | 'long' {
  const a = Date.parse(`${acquired}T00:00:00Z`);
  const s = Date.parse(`${sold}T00:00:00Z`);
  const dayMs = 86_400_000;
  const longTermDays = 365;
  return s - a > longTermDays * dayMs ? 'long' : 'short';
}

/** Result of running FIFO across imported activity. */
export interface FifoResult {
  readonly dispositions: readonly Form1099B[];
  readonly openLots: readonly OpenSecurityLotInput[];
  readonly remainingLots: readonly WorkspaceLot[];
}

function seedLots(opening: readonly WorkspaceLot[]): Map<string, MutableLot[]> {
  const map = new Map<string, MutableLot[]>();
  for (const lot of opening) {
    const key = lotKey(lot.accountId, lot.symbol);
    const list = map.get(key) ?? [];
    list.push({
      lotId: lot.lotId,
      accountId: lot.accountId,
      symbol: lot.symbol,
      qty: qtyMicros(lot.quantity),
      dateAcquired: lot.dateAcquired,
      costCents: lot.costCents,
      ira: lot.ira,
    });
    map.set(key, list);
  }
  return map;
}

function buyCost(row: WorkspaceActivity): Cents {
  const cash = Math.abs(row.proceedsCents);
  if (cash > 0) return cash;
  const unit = Math.abs(row.costCents);
  if (row.action.includes('RSU') && unit > 0) {
    const qty = Number(row.quantity);
    return Math.round(unit * (Number.isFinite(qty) ? qty : 0));
  }
  return unit + Math.abs(row.feeCents);
}

function sellProceeds(row: WorkspaceActivity): Cents {
  const cash = Math.abs(row.proceedsCents);
  if (cash > 0) return cash;
  return Math.max(0, Math.abs(row.costCents) - Math.abs(row.feeCents));
}

interface TransferLot {
  symbol: string;
  qty: number;
  costCents: Cents;
  dateAcquired: string;
}

function pushLot(books: Map<string, MutableLot[]>, row: WorkspaceActivity, costCents: Cents, dateAcquired: string): void {
  const key = lotKey(row.accountId, row.symbol);
  const list = books.get(key) ?? [];
  list.push({
    lotId: row.txnId,
    accountId: row.accountId,
    symbol: row.symbol,
    qty: qtyMicros(row.quantity),
    dateAcquired,
    costCents,
    ira: row.ira,
  });
  books.set(key, list);
}

function takeTransfer(pool: TransferLot[], row: WorkspaceActivity): TransferLot | null {
  const need = qtyMicros(row.quantity);
  const idx = pool.findIndex((lot) => lot.symbol === row.symbol.toUpperCase() && lot.qty === need);
  if (idx < 0) return null;
  const [lot] = pool.splice(idx, 1);
  return lot ?? null;
}

/** Apply FIFO to opening lots plus chronological activity. */
export function runFifoLots(opening: readonly WorkspaceLot[], activity: readonly WorkspaceActivity[]): FifoResult {
  const books = seedLots(opening);
  const dispositions: Form1099B[] = [];
  const transfers: TransferLot[] = [];
  const ordered = [...activity].sort((a, b) => a.date.localeCompare(b.date) || a.txnId.localeCompare(b.txnId));
  for (const row of ordered) {
    applyActivityRow(books, dispositions, transfers, row);
  }
  return collectOpen(books, dispositions);
}

function applyTransferOrBuy(
  books: Map<string, MutableLot[]>,
  transfers: TransferLot[],
  row: WorkspaceActivity,
  slot: { readonly list: MutableLot[]; readonly key: string },
): boolean {
  const list = slot.list;
  const key = slot.key;
  if (isOutbound(row.action)) {
    const taken = takeFifo(list, qtyMicros(row.quantity), row.date);
    transfers.push({ symbol: row.symbol.toUpperCase(), qty: qtyMicros(row.quantity), costCents: taken.cost, dateAcquired: taken.acquired });
    books.set(key, list);
    return true;
  }
  if (isInbound(row.action)) {
    const moved = takeTransfer(transfers, row);
    pushLot(books, row, moved?.costCents ?? buyCost(row), moved?.dateAcquired ?? row.date);
    return true;
  }
  if (!isBuy(row.action)) return false;
  pushLot(books, row, buyCost(row), row.date);
  return true;
}

function applyActivityRow(
  books: Map<string, MutableLot[]>,
  dispositions: Form1099B[],
  transfers: TransferLot[],
  row: WorkspaceActivity,
): void {
  const key = lotKey(row.accountId, row.symbol);
  const list = books.get(key) ?? [];
  if (applyTransferOrBuy(books, transfers, row, { list, key })) return;
  if (!isSell(row.action) || row.ira) return;
  const taken = takeFifo(list, qtyMicros(row.quantity), row.date);
  dispositions.push({
    description: row.symbol,
    ticker: row.symbol.split(' ')[0] ?? row.symbol,
    dateAcquired: taken.acquired,
    dateSold: row.date,
    proceedsCents: sellProceeds(row),
    costBasisCents: taken.cost,
    term: holdingTerm(taken.acquired, row.date),
    basisReportedToIrs: false,
    quantity: Number(row.quantity),
  });
  books.set(key, list);
}

function collectOpen(books: Map<string, MutableLot[]>, dispositions: Form1099B[]): FifoResult {
  const remainingLots: WorkspaceLot[] = [];
  const openLots: OpenSecurityLotInput[] = [];
  for (const list of books.values()) {
    for (const lot of list) {
      if (lot.qty <= 0) continue;
      remainingLots.push({
        lotId: lot.lotId,
        accountId: lot.accountId,
        symbol: lot.symbol,
        quantity: String(lot.qty / QTY_SCALE),
        dateAcquired: lot.dateAcquired,
        costCents: lot.costCents,
        ira: lot.ira,
      });
      openLots.push({
        description: lot.symbol,
        ticker: lot.symbol.split(' ')[0] ?? lot.symbol,
        dateAcquired: lot.dateAcquired,
        costBasisCents: lot.costCents,
        quantity: lot.qty / QTY_SCALE,
      });
    }
  }
  return { dispositions, openLots, remainingLots };
}
