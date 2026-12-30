/**
 * Validate manual stock and wallet lots before the next FIFO calculation.
 * Preserve the lot identifier so referenced transfers keep their original link.
 */
import { fail } from '../core/errors.ts';
import { isCalendarDate } from '../core/identity.ts';
import { assertCents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { units } from '../activity/lot-units.ts';
import type { ReturnWorkspace, WorkspaceLot } from './types.ts';

function validate(lot: WorkspaceLot, year: number): void {
  if (!lot.symbol.trim() || !lot.accountId.trim()) fail('INVALID_INPUT', 'Enter an account and opening lot symbol.');
  if (!isCalendarDate(lot.dateAcquired) || Number(lot.dateAcquired.slice(0, 4)) > year) {
    fail('INVALID_INPUT', 'Enter a valid date acquired on or before the end of the return year.');
  }
  if (assertCents(lot.costCents, 'lot basis') < 0) fail('INVALID_INPUT', 'Basis cannot be negative.');
  if (lot.quantity.startsWith('-')) fail('INVALID_INPUT', 'Enter a positive opening quantity.');
  units(lot.quantity);
}

function nextId(ws: ReturnWorkspace): string {
  const used = new Set(ws.lots.map((row) => row.lotId));
  for (const trade of ws.activity) used.add(trade.txnId);
  let seq = ws.lots.length + 1;
  while (used.has('lot-' + String(seq))) seq += 1;
  return 'lot-' + String(seq);
}

function enteredHere(ws: ReturnWorkspace, lot: WorkspaceLot): boolean {
  if (lot.manualEntryYear !== undefined) return lot.manualEntryYear === ws.taxYear;
  // Earlier versions reused lot-N IDs when rolling forward. An ID alone
  // cannot distinguish the rolled basis from a new entry in those drafts.
  return !ws.investmentOpening && !ws.audit.some((event) => event.action === 'roll-forward');
}

function selectedLot(ws: ReturnWorkspace, id?: string): WorkspaceLot | undefined {
  if (id === undefined || id === '') return undefined;
  const matches = ws.lots.filter((row) => row.lotId === id);
  const lot = matches[0];
  if (!lot || matches.length !== 1 || !/^lot-\d+$/.test(id) || !enteredHere(ws, lot)) {
    fail('INVALID_INPUT', 'Choose a manual opening lot entered in this return year.');
  }
  return lot;
}

function identical(a: WorkspaceLot, b: WorkspaceLot): boolean {
  return a.accountId === b.accountId && a.symbol.toUpperCase() === b.symbol.toUpperCase()
    && a.dateAcquired === b.dateAcquired && a.costCents === b.costCents
    && a.ira === b.ira && units(a.quantity) === units(b.quantity);
}

function checkDuplicate(ws: ReturnWorkspace, lot: WorkspaceLot, prior?: WorkspaceLot): void {
  if (!ws.lots.some((row) => row !== prior && identical(row, lot))) return;
  // Re-saving an already confirmed pair does not introduce another duplicate.
  if (prior && identical(prior, lot)) return;
  fail('INVALID_INPUT', 'This opening lot already exists. Confirm an intentional duplicate to record an identical lot.');
}

/** Append a lot or correct a selected manual lot, leaving generated lots untouched. */
export function saveOpeningLot(ws: ReturnWorkspace, input: WorkspaceLot, id?: string, allowDuplicate?: unknown): WorkspaceLot[] {
  const prior = selectedLot(ws, id);
  const lot = {
    ...prior, ...input, lotId: prior?.lotId ?? nextId(ws), manualEntryYear: ws.taxYear,
    accountId: sanitizeText(input.accountId), symbol: sanitizeText(input.symbol).toUpperCase(),
    quantity: sanitizeText(input.quantity), dateAcquired: sanitizeText(input.dateAcquired),
  };
  validate(lot, ws.taxYear);
  if (allowDuplicate !== true) checkDuplicate(ws, lot, prior);
  if (!prior) return [...ws.lots, lot];
  return ws.lots.map((row) => row === prior ? lot : row);
}
