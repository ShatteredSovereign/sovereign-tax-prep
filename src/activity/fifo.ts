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
  if (!Number.isFinite(n) || n < 0) fail('INVALID_INPUT', `Quantity must be a non-negative number; received ${raw}`);
  return Math.round(n * QTY_SCALE);
}

function isBuy(action: string): boolean {
  return action.includes('BUY') || action === 'STAKING_REWARD' || action === 'RSU_VEST';
}

function isSell(action: string): boolean {
  return action.includes('SELL');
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
  return s - a > 365 * 86_400_000 ? 'long' : 'short';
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
  return Math.abs(row.costCents) + Math.abs(row.feeCents);
}

function sellProceeds(row: WorkspaceActivity): Cents {
  const cash = Math.abs(row.proceedsCents);
  if (cash > 0) return cash;
  return Math.max(0, Math.abs(row.costCents) - Math.abs(row.feeCents));
}

/** Apply FIFO to opening lots plus chronological activity. */
export function runFifoLots(opening: readonly WorkspaceLot[], activity: readonly WorkspaceActivity[]): FifoResult {
  const books = seedLots(opening);
  const dispositions: Form1099B[] = [];
  const ordered = [...activity].sort((a, b) => a.date.localeCompare(b.date) || a.txnId.localeCompare(b.txnId));
  for (const row of ordered) {
    const key = lotKey(row.accountId, row.symbol);
    const list = books.get(key) ?? [];
    if (isBuy(row.action)) {
      list.push({
        lotId: row.txnId,
        accountId: row.accountId,
        symbol: row.symbol,
        qty: qtyMicros(row.quantity),
        dateAcquired: row.date,
        costCents: buyCost(row),
        ira: row.ira,
      });
      books.set(key, list);
      continue;
    }
    if (!isSell(row.action) || row.ira) continue;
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
  return collectOpen(books, dispositions);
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
