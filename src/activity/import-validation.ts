/** Validate source evidence before adding any row of the file to a return. */
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { isCalendarDate } from '../core/identity.ts';
import { sumCents, type Cents } from '../core/money.ts';
import type { Form1099B } from '../federal/types.ts';
import type { WorkspaceActivity } from '../return-workspace/types.ts';
import { allocate, units } from './lot-units.ts';

const CONTRACT_MULTIPLIER = 100;
const QUOTED_PRICE_TOLERANCE = 1;

/** A missing export value is different from a deliberately entered zero. */
export function sourceAmount(raw: string, label: string): Cents {
  if (!/\d/.test(raw)) fail('INVALID_INPUT', 'Missing ' + label + '. Check the source amount.');
  return parseDollarAmountToCents(raw, label);
}

/** A signed disposal quantity indicates direction. Store statement units as a magnitude. */
export function saleQuantity(raw: string): number {
  const scaled = units(raw);
  if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) fail('INVALID_INPUT', 'Check the units sold.');
  return Math.abs(Number(raw));
}

function checkDates(acquired: string, sold: string): void {
  if (!isCalendarDate(sold)) fail('INVALID_INPUT', 'Check the statement sale date.');
  if (!/^(?:UNKNOWN|VARIOUS)?$/i.test(acquired) && (!isCalendarDate(acquired) || acquired > sold)) {
    fail('INVALID_INPUT', 'Check the statement acquisition date.');
  }
}

/** Accept unspecified acquisition dates only when activity can supply the missing evidence. */
export function validateStatement(row: Form1099B): Form1099B {
  if (!row.saleTxnId || !row.description) fail('INVALID_INPUT', 'Statement sale needs a transaction ID and symbol.');
  checkDates(row.dateAcquired, row.dateSold);
  if (row.costBasisCents < 0 || (row.washSaleDisallowedCents ?? 0) < 0) {
    fail('INVALID_INPUT', 'Statement basis and disallowed loss must be nonnegative.');
  }
  return row;
}

/** Long purchases, share deliveries and currency minting create lots. */
export function isBuy(action: string): boolean {
  return /(?:^|_)(?:BUY|RSU|MINT)(?:_|$)/.test(action);
}

/** Sales and currency redemptions consume existing lots. */
export function isSale(action: string): boolean {
  return /(?:^|_)(?:SELL|REDEEM)(?:_|$)/.test(action);
}

/** Exchange exports report a total. Brokerage exports report a unit price. */
export function grossValue(row: WorkspaceActivity): Cents {
  if (row.digitalAsset) return row.costCents;
  return allocate(row.costCents, units(row.quantity), units('1'));
}

function agreesWithQuote(row: WorkspaceActivity, gross: Cents): boolean {
  const fees = Math.abs(row.feeCents);
  const net = sumCents([gross, isBuy(row.action) ? fees : -fees]);
  if (net <= 0 || !row.proceedsCents) return net === row.proceedsCents;
  return Math.abs(net - Math.abs(row.proceedsCents)) <= QUOTED_PRICE_TOLERANCE;
}

function supportedQuote(row: WorkspaceActivity, gross: Cents): boolean {
  if (agreesWithQuote(row, gross)) return true;
  return row.action.includes('_TO_') && agreesWithQuote(row, gross * CONTRACT_MULTIPLIER);
}

function checkCash(row: WorkspaceActivity): void {
  if (row.costCents < 0) fail('INVALID_INPUT', 'Trade gross value or unit price cannot be negative.');
  const gross = grossValue(row);
  // An export can have net cash only. In that case it must have the expected direction.
  const expected = isBuy(row.action) ? -row.proceedsCents : row.proceedsCents;
  if (!gross && expected > 0) return;
  if (!expected && isBuy(row.action)) fail('INVALID_INPUT', 'Missing purchase value. Check net cash.');
  if (!supportedQuote(row, gross)) {
    fail('INVALID_INPUT', 'Net cash disagrees with quantity, price or gross value and fees. Check trade signs and amounts.');
  }
}

/** A negative export can be a direction marker or actual negative proceeds after fees. */
export function saleProceeds(row: WorkspaceActivity): Cents {
  if (row.swapQuote) return swapCashLeg(row);
  if (row.proceedsCents > 0) return row.proceedsCents;
  const fees = Math.abs(row.feeCents);
  const gross = grossValue(row);
  if (row.proceedsCents < 0) {
    if (gross - fees === row.proceedsCents) return row.proceedsCents;
    if (row.action.includes('_TO_') && gross * CONTRACT_MULTIPLIER - fees === row.proceedsCents) return row.proceedsCents;
    return Math.abs(row.proceedsCents);
  }
  return Math.max(0, gross - fees);
}

/** Both the import preview and FIFO use the quote asset after liquidity and gas fees. */
export function swapCashLeg(row: WorkspaceActivity): Cents {
  const fees = sumCents([row.costCents, row.feeCents]);
  if (row.proceedsCents <= 0 || row.costCents < 0 || row.feeCents < 0) {
    fail('INVALID_INPUT', 'Check swap principal, liquidity fees and gas fees.');
  }
  const leg = sumCents([row.proceedsCents, isBuy(row.action) ? fees : -fees]);
  if (leg <= 0) fail('INVALID_INPUT', 'Swap fees must be below sale proceeds.');
  return leg;
}

function checkTrade(row: WorkspaceActivity, rawCash: string): void {
  units(row.quantity);
  if (/BUY_TO_CLOSE|SELL_TO_OPEN/.test(row.action)) fail('INVALID_INPUT', 'Short trades need separate review.');
  if (isBuy(row.action) && row.quantity.startsWith('-')) fail('INVALID_INPUT', 'Purchase or receipt quantity must be positive.');
  if (row.action.includes('RSU')) return;
  if (!/\d/.test(rawCash)) fail('INVALID_INPUT', 'Missing net cash for this trade.');
  if (row.swapQuote) swapCashLeg(row);
  else checkCash(row);
}

function isWalletMovement(row: WorkspaceActivity): boolean {
  if (!row.digitalAsset) return false;
  if (/WITHDRAWAL|OUTBOUND|TRANSFER_OUT/.test(row.action)) return true;
  if (!/STAKING_REWARD|DEPOSIT|INBOUND|TRANSFER_IN/.test(row.action)) return false;
  if (row.quantity.startsWith('-')) fail('INVALID_INPUT', 'Receipt quantity must be positive.');
  return true;
}

function checkOther(row: WorkspaceActivity, rawCash: string): void {
  if (/INTEREST|DIVIDEND/.test(row.action)) {
    if (!/\d/.test(rawCash)) fail('INVALID_INPUT', 'Missing interest or dividend amount.');
    return;
  }
  if (/^(?:ACH_(?:CASH|USD)_TRANSFER|ROTH_CONTRIBUTION)$/.test(row.action)) return;
  if (isWalletMovement(row)) return;
  fail('INVALID_INPUT', 'Missing or unsupported transaction action. Check the source activity type.');
}

/** Ensure invalid rows cannot be saved and later counted as income or lots. */
export function validateActivity(row: WorkspaceActivity, rawCash: string): WorkspaceActivity {
  if (!row.txnId || !row.symbol) fail('INVALID_INPUT', 'A transaction needs an ID and symbol.');
  if (!isCalendarDate(row.date)) fail('INVALID_INPUT', 'Check the transaction date.');
  if (!row.accountId) fail('INVALID_INPUT', 'Enter an account for this file or include the account column.');
  if (isBuy(row.action) || isSale(row.action)) checkTrade(row, rawCash);
  else checkOther(row, rawCash);
  return row;
}
