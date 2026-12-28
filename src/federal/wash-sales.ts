/**
 * IRC §1091 wash-sale detection across securities lots.
 * A loss sale is washed when a substantially identical security is purchased
 * within 30 days before or after the sale. Disallowed loss is added to the
 * replacement lot's cost basis. Form 8949 reports adjustment code W.
 */
import { isCalendarDate } from '../core/identity.ts';
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import { securitiesAreSubstantiallyIdentical } from './security-identity.ts';
import type { Form1099B, OpenSecurityLotInput } from './types.ts';

export {
  normalizeSecurityDescription,
  securitiesAreSubstantiallyIdentical,
  type SecurityIdentity,
} from './security-identity.ts';

const WASH_WINDOW_DAYS = 30;
const MS_PER_DAY = 86_400_000;

/** Form 8949 row after wash-sale adjustments. */
export interface Form8949AdjustedRow {
  readonly description: string;
  readonly dateAcquired: string;
  readonly dateSold: string;
  readonly proceedsCents: Cents;
  readonly costBasisCents: Cents;
  readonly adjustmentCents: Cents;
  readonly gainOrLossCents: Cents;
  readonly washSaleDisallowedCents: Cents;
  readonly code: '' | 'W';
  readonly term: 'short' | 'long';
  readonly basisReportedToIrs: boolean;
}

/** Result of wash-sale matching. */
export interface WashSaleResult {
  readonly rows: readonly Form8949AdjustedRow[];
  readonly openLots: readonly OpenSecurityLotInput[];
  readonly totalDisallowedCents: Cents;
}

interface MutableLot {
  description: string;
  dateAcquired: string;
  dateSold: string | null;
  proceedsCents: Cents;
  costBasisCents: Cents;
  adjustmentCents: Cents;
  quantity: number;
  term: 'short' | 'long';
  basisReportedToIrs: boolean;
  soldIndex: number | null;
  ticker?: string;
  cusip?: string;
  isin?: string;
}

function utcDay(iso: string, field: string): number {
  if (!isCalendarDate(iso)) fail('INVALID_INPUT', `${field} must be a calendar date YYYY-MM-DD`);
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

function copyIdentifiers(row: { readonly ticker?: string; readonly cusip?: string; readonly isin?: string }): Pick<
  MutableLot,
  'ticker' | 'cusip' | 'isin'
> {
  return {
    ...(row.ticker !== undefined ? { ticker: row.ticker } : {}),
    ...(row.cusip !== undefined ? { cusip: row.cusip } : {}),
    ...(row.isin !== undefined ? { isin: row.isin } : {}),
  };
}

function rawGain(lot: MutableLot): Cents {
  if (lot.dateSold === null) return 0;
  return lot.proceedsCents - lot.costBasisCents + lot.adjustmentCents;
}

function toMutableSold(row: Form1099B, index: number): MutableLot {
  return {
    description: row.description,
    dateAcquired: row.dateAcquired,
    dateSold: row.dateSold,
    proceedsCents: row.proceedsCents,
    costBasisCents: row.costBasisCents,
    adjustmentCents: row.adjustmentCents ?? 0,
    quantity: row.quantity ?? 1,
    term: row.term,
    basisReportedToIrs: row.basisReportedToIrs,
    soldIndex: index,
    ...copyIdentifiers(row),
  };
}

function toMutableOpen(row: OpenSecurityLotInput): MutableLot {
  return {
    description: row.description,
    dateAcquired: row.dateAcquired,
    dateSold: null,
    proceedsCents: 0,
    costBasisCents: row.costBasisCents,
    adjustmentCents: 0,
    quantity: row.quantity ?? 1,
    term: 'short',
    basisReportedToIrs: false,
    soldIndex: null,
    ...copyIdentifiers(row),
  };
}

function withinWashWindow(saleDay: number, acquireDay: number): boolean {
  return Math.abs(acquireDay - saleDay) <= WASH_WINDOW_DAYS;
}

function isReplacementCandidate(sold: MutableLot, candidate: MutableLot, soldIdx: number, candIdx: number): boolean {
  if (soldIdx === candIdx) return false;
  if (!securitiesAreSubstantiallyIdentical(sold, candidate)) return false;
  if (candidate.quantity <= 0) return false;
  if (sold.dateSold === null) return false;
  const saleDay = utcDay(sold.dateSold, 'dateSold');
  const acquireDay = utcDay(candidate.dateAcquired, 'dateAcquired');
  if (candidate.dateSold !== null && candidate.dateSold < sold.dateAcquired) return false;
  return withinWashWindow(saleDay, acquireDay);
}

function applyWashToPair(sold: MutableLot, replacement: MutableLot, lossCents: Cents, remainingSoldQty: number): {
  readonly disallowed: Cents;
  readonly washedQty: number;
} {
  const washQty = Math.min(remainingSoldQty, replacement.quantity);
  if (washQty <= 0 || remainingSoldQty <= 0 || lossCents <= 0) return { disallowed: 0, washedQty: 0 };
  const disallowed = Math.round((lossCents * washQty) / remainingSoldQty);
  sold.adjustmentCents += disallowed;
  replacement.costBasisCents += disallowed;
  replacement.quantity -= washQty;
  return { disallowed, washedQty: washQty };
}

function washSoldLot(lots: MutableLot[], sold: MutableLot, soldIdx: number): Cents {
  let remainingLoss = -rawGain(sold);
  let remainingQty = sold.quantity;
  let disallowedTotal = 0;
  for (let i = 0; i < lots.length; i += 1) {
    const candidate = lots[i];
    if (candidate === undefined || !isReplacementCandidate(sold, candidate, soldIdx, i)) continue;
    const applied = applyWashToPair(sold, candidate, remainingLoss, remainingQty);
    disallowedTotal += applied.disallowed;
    remainingQty -= applied.washedQty;
    remainingLoss = -rawGain(sold);
    if (remainingLoss <= 0 || remainingQty <= 0) break;
  }
  return disallowedTotal;
}

function washOneLossLot(lots: MutableLot[], soldIdx: number): Cents {
  const sold = lots[soldIdx];
  if (sold === undefined || sold.dateSold === null) return 0;
  if (-rawGain(sold) <= 0) return 0;
  return washSoldLot(lots, sold, soldIdx);
}

function to8949Row(lot: MutableLot): Form8949AdjustedRow {
  const gainOrLossCents = lot.proceedsCents - lot.costBasisCents + lot.adjustmentCents;
  const wash = lot.adjustmentCents > 0 && lot.dateSold !== null ? lot.adjustmentCents : 0;
  return {
    description: lot.description,
    dateAcquired: lot.dateAcquired,
    dateSold: lot.dateSold ?? '',
    proceedsCents: lot.proceedsCents,
    costBasisCents: lot.costBasisCents,
    adjustmentCents: lot.adjustmentCents,
    gainOrLossCents,
    washSaleDisallowedCents: wash,
    code: wash > 0 ? 'W' : '',
    term: lot.term,
    basisReportedToIrs: lot.basisReportedToIrs,
  };
}

/** Detect §1091 wash sales and return Form 8949 rows plus adjusted open lots. */
export function detectWashSales(
  soldLots: readonly Form1099B[] | undefined,
  openLots: readonly OpenSecurityLotInput[] | undefined,
): WashSaleResult {
  const sold = (soldLots ?? []).map(toMutableSold);
  const open = (openLots ?? []).map(toMutableOpen);
  const lots = [...sold, ...open];
  const lossOrder = sold
    .map((lot, i) => ({ i, day: lot.dateSold === null ? 0 : utcDay(lot.dateSold, 'dateSold') }))
    .sort((a, b) => a.day - b.day || a.i - b.i);
  let totalDisallowedCents = 0;
  for (const item of lossOrder) {
    totalDisallowedCents += washOneLossLot(lots, item.i);
  }
  return {
    rows: sold.map(to8949Row),
    openLots: open.map((lot) => ({
      description: lot.description,
      dateAcquired: lot.dateAcquired,
      costBasisCents: lot.costBasisCents,
      quantity: lot.quantity,
      ...copyIdentifiers(lot),
    })),
    totalDisallowedCents,
  };
}
