/**
 * Per-account FIFO. Each disposal keeps its tax-lot holding periods, including
 * mixed-term sales, partial dispositions and wallet-to-wallet transfers.
 */
import { fail } from '../core/errors.ts';
import { isCalendarDate } from '../core/identity.ts';
import { assertCents, sumCents, type Cents } from '../core/money.ts';
import { formatCentsAsDollars } from '../core/dollars-parse.ts';
import type { Form1099B, OpenSecurityLotInput } from '../federal/types.ts';
import type { WorkspaceActivity, WorkspaceLot } from '../return-workspace/types.ts';
import { LotBook } from './lot-book.ts';
import { allocate, units } from './lot-units.ts';
import { planWallet, withdrawal } from './wallet-review.ts';

type Activity = WorkspaceActivity;

/** Result of running FIFO across imported activity. */
export interface FifoResult {
  readonly dispositions: readonly Form1099B[];
  readonly openLots: readonly OpenSecurityLotInput[];
  readonly remainingLots: readonly WorkspaceLot[];
}

function holdingTerm(acquired: string, sold: string): 'short' | 'long' {
  const anniversary = String(Number(acquired.slice(0, 4)) + 1) + acquired.slice(4);
  return sold > anniversary ? 'long' : 'short';
}

function isBuy(action: string): boolean {
  return /(?:^|_)(?:BUY|RSU|MINT)(?:_|$)/.test(action);
}

function isSale(action: string): boolean {
  return /(?:^|_)(?:SELL|REDEEM)(?:_|$)/.test(action);
}

function dayOrder(row: Activity): number {
  // Date-only exports: allow minting before a withdrawal, and a paired deposit before a sale.
  if (isBuy(row.action) && !row.swapQuote) return 0;
  if (row.action.includes('STAKING_REWARD')) return 0;
  if (withdrawal(row.action)) return 1;
  return 2;
}

function buyCost(row: Activity): Cents {
  if (row.proceedsCents !== 0) return Math.abs(row.proceedsCents);
  if (row.action.includes('RSU')) {
    if (row.costCents <= 0) fail('INVALID_INPUT', `Enter the vesting value for ${row.symbol} on ${row.date}.`);
    return allocate(row.costCents, units(row.quantity), units('1'));
  }
  return sumCents([Math.abs(row.costCents), Math.abs(row.feeCents)]);
}

function sellProceeds(row: Activity): Cents {
  if (row.proceedsCents !== 0) return Math.abs(row.proceedsCents);
  return Math.max(0, Math.abs(row.costCents) - Math.abs(row.feeCents));
}

function purchase(books: LotBook, row: Activity, basis: Cents): void {
  books.add({
    lotId: row.txnId, accountId: row.accountId, symbol: row.symbol,
    quantity: row.quantity, dateAcquired: row.date, costCents: basis, ira: row.ira,
    digitalAsset: row.digitalAsset === true,
  });
}

function transfer(books: LotBook, row: Activity, deposit: Activity | undefined): void {
  const pieces = books.take(row);
  // Unpaired withdrawals are listed for review and never treated as a sale.
  if (!deposit) return;
  for (const [index, piece] of pieces.entries()) {
    books.add({
      ...piece, accountId: deposit.accountId, digitalAsset: true,
      lotId: JSON.stringify([deposit.txnId, index]),
    });
  }
}

function sell(books: LotBook, results: Form1099B[], row: Activity, proceeds: Cents): void {
  let remaining = units(row.quantity);
  let unallocated = assertCents(proceeds, 'sale proceeds');
  for (const lot of books.take(row)) {
    const quantity = units(lot.quantity);
    const portion = allocate(unallocated, quantity, remaining);
    remaining -= quantity;
    unallocated -= portion;
    if (row.ira) continue;
    results.push({
      description: row.symbol, ticker: row.symbol, saleTxnId: row.txnId, statement: 'none',
      digitalAsset: row.digitalAsset === true || lot.digitalAsset === true,
      dateAcquired: lot.dateAcquired, dateSold: row.date, proceedsCents: portion,
      costBasisCents: lot.costCents, term: holdingTerm(lot.dateAcquired, row.date),
      basisReportedToIrs: false, quantity: Math.abs(Number(lot.quantity)),
    });
  }
}

// This source layout expresses both legs in USDC at USD parity. Under
// 26 CFR 1.1001-7(b)(2), exchange costs reduce proceeds on the disposed side.
function swap(books: LotBook, results: Form1099B[], row: Activity): void {
  const principal = row.proceedsCents;
  const fees = sumCents([row.costCents, row.feeCents]);
  const buying = isBuy(row.action);
  const cashLeg = sumCents([principal, buying ? fees : -fees]);
  if (principal <= 0 || cashLeg <= 0 || row.costCents < 0 || row.feeCents < 0) {
    fail('INVALID_INPUT', 'Check swap principal, liquidity fees and gas fees.');
  }
  const quote = { ...row, symbol: 'USDC', quantity: formatCentsAsDollars(cashLeg) };
  if (buying) {
    sell(books, results, quote, principal);
    purchase(books, row, principal);
  } else {
    sell(books, results, row, cashLeg);
    purchase(books, quote, cashLeg);
  }
}

function openSecurity(lot: WorkspaceLot): OpenSecurityLotInput {
  return {
    lotId: lot.lotId, description: lot.symbol, ticker: lot.symbol,
    dateAcquired: lot.dateAcquired, costBasisCents: lot.costCents,
    quantity: Math.abs(Number(lot.quantity)), ira: lot.ira, digitalAsset: lot.digitalAsset === true,
  };
}

function openBook(opening: readonly WorkspaceLot[], activity: readonly Activity[]): LotBook {
  const books = new LotBook();
  const digitalAccounts = new Set(activity.filter((row) => row.digitalAsset).map((row) => row.accountId));
  for (const lot of opening) books.add(digitalAccounts.has(lot.accountId) ? { ...lot, digitalAsset: true } : lot);
  return books;
}

function trade(books: LotBook, dispositions: Form1099B[], row: Activity): void {
  if (row.swapQuote) swap(books, dispositions, row);
  else if (isBuy(row.action)) purchase(books, row, buyCost(row));
  else if (isSale(row.action)) sell(books, dispositions, row, sellProceeds(row));
}

function applyActivity(books: LotBook, dispositions: Form1099B[], row: Activity, wallet: ReturnType<typeof planWallet>): void {
  if (row.action.includes('1256')) return;
  if (!isCalendarDate(row.date)) fail('INVALID_INPUT', 'Enter a valid transaction date.');
  const reward = wallet.rewards.get(row.txnId);
  if (reward !== undefined) purchase(books, row, reward);
  else if (withdrawal(row.action)) transfer(books, row, wallet.transfers.get(row.txnId));
  else trade(books, dispositions, row);
}

/** Apply FIFO to opening lots plus chronological activity. Preserve source order within a tie. */
export function runFifoLots(opening: readonly WorkspaceLot[], activity: readonly Activity[]): FifoResult {
  const books = openBook(opening, activity);
  const wallet = planWallet(opening, activity);
  const dispositions: Form1099B[] = [];
  const ordered = [...activity].sort((a, b) => a.date.localeCompare(b.date) || dayOrder(a) - dayOrder(b));
  for (const row of ordered) applyActivity(books, dispositions, row, wallet);
  const remainingLots = books.remaining();
  return { dispositions, openLots: remainingLots.map(openSecurity), remainingLots };
}
