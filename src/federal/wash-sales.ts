/**
 * IRC §1091 wash-sale detection across securities lots.
 * A loss sale is washed when a substantially identical security is purchased
 * within 30 days before or after the sale. Disallowed loss is added to the
 * replacement lot's cost basis. Form 8949 reports adjustment code W.
 *
 * Broker-reported Form 1099-B Box 1g amounts are authoritative for that lot.
 * Accrued market discount (Box 1f / code D) is recognized as ordinary interest
 * to the extent of gain and reduces the Form 8949 capital gain.
 */
import { isCalendarDate } from '../core/identity.ts';
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import { allocate, holdingBasis, knownBasis } from '../activity/lot-units.ts';
import { replacementUnits, retirementSlices } from './replacement-shares.ts';
import { normalizeSecurityDescription, type SecurityIdentity } from './security-identity.ts';
import type { Form1099B, OpenSecurityLotInput, RetirementSale } from './types.ts';

export {
  normalizeSecurityDescription,
  securitiesAreSubstantiallyIdentical,
  type SecurityIdentity,
} from './security-identity.ts';

const WASH_WINDOW_DAYS = 30;
const MS_PER_DAY = 86_400_000;

/** Form 8949 column (f) codes produced by wash-sale and market-discount adjustments. */
export type Form8949AdjustmentCode = '' | 'W' | 'D' | 'WD' | 'B' | 'BW' | 'BD' | 'BWD';

/** Form 8949 row after wash-sale and market-discount adjustments. */
export interface Form8949AdjustedRow {
  readonly description: string;
  readonly dateAcquired: string;
  readonly dateSold: string;
  readonly proceedsCents: Cents;
  readonly costBasisCents: Cents;
  readonly adjustmentCents: Cents;
  readonly gainOrLossCents: Cents;
  readonly washSaleDisallowedCents: Cents;
  readonly marketDiscountCents: Cents;
  readonly marketDiscountOrdinaryIncomeCents: Cents;
  readonly code: Form8949AdjustmentCode;
  readonly term: 'short' | 'long';
  readonly basisReportedToIrs: boolean;
}

/** Result of wash-sale matching. */
export interface WashSaleResult {
  readonly rows: readonly Form8949AdjustedRow[];
  readonly openLots: readonly OpenSecurityLotInput[];
  readonly totalDisallowedCents: Cents;
  readonly brokerWashSaleDisallowedCents: Cents;
  readonly inferredWashSaleDisallowedCents: Cents;
  readonly marketDiscountInterestCents: Cents;
}

interface MutableLot extends SecurityIdentity {
  dateAcquired: string;
  dateSold: string | null;
  proceedsCents: Cents;
  costBasisCents: Cents | null;
  adjustmentCents: Cents;
  quantity: number;
  replacementUnits: bigint;
  digitalAsset: boolean;
  ira: boolean;
  basisCorrected: boolean;
  term: 'short' | 'long';
  basisReportedToIrs: boolean;
  acquiredDay: number;
  soldDay: number;
  brokerWashReported: boolean;
  washSaleDisallowedCents: Cents;
  marketDiscountCents: Cents;
  marketDiscountOrdinaryIncomeCents: Cents;
}

function utcDay(iso: string, field: string): number {
  if (!isCalendarDate(iso)) fail('INVALID_INPUT', `${field} must be a calendar date YYYY-MM-DD`);
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
}

function codeHas(code: string | undefined, letter: string): boolean {
  return (code ?? '').toUpperCase().includes(letter);
}

function nonNegativeCents(value: Cents | undefined): Cents {
  if (value === undefined || value <= 0) return 0;
  return value;
}

/** True when the broker already reported Box 1g / code W for this lot. */
export function lotHasBrokerReportedWashSale(row: Form1099B): boolean {
  return row.washSaleDisallowedCents !== undefined || codeHas(row.adjustmentCode, 'W');
}

function initialAdjustmentCents(row: Form1099B, reported: boolean, brokerWash: Cents): Cents {
  if (row.adjustmentCents !== undefined) {
    if (reported && row.adjustmentCents === 0 && brokerWash > 0 && !codeHas(row.adjustmentCode, 'B')) return brokerWash;
    return row.adjustmentCents;
  }
  return reported ? brokerWash : 0;
}

function rawGain(lot: MutableLot): Cents {
  if (lot.dateSold === null) return 0;
  return lot.proceedsCents - knownBasis(lot.costBasisCents) + lot.adjustmentCents;
}

function toMutableOpen(row: OpenSecurityLotInput): MutableLot {
  return {
    description: row.description,
    ticker: row.ticker,
    cusip: row.cusip,
    isin: row.isin,
    dateAcquired: row.dateAcquired,
    costBasisCents: holdingBasis(row.costBasisCents, row.ira),
    dateSold: null,
    proceedsCents: 0,
    adjustmentCents: 0,
    quantity: row.quantity ?? 1,
    replacementUnits: replacementUnits(row),
    digitalAsset: row.digitalAsset === true,
    ira: row.ira === true,
    basisCorrected: false,
    term: 'short',
    basisReportedToIrs: false,
    acquiredDay: utcDay(row.dateAcquired, 'dateAcquired'),
    soldDay: Number.POSITIVE_INFINITY,
    brokerWashReported: false,
    washSaleDisallowedCents: 0,
    marketDiscountCents: 0,
    marketDiscountOrdinaryIncomeCents: 0,
  };
}

/** A sold lot also participates as a replacement up to its sale date. */
function toMutableSold(row: Form1099B): MutableLot {
  const reported = lotHasBrokerReportedWashSale(row);
  const brokerWash = reported ? nonNegativeCents(row.washSaleDisallowedCents ?? row.adjustmentCents) : 0;
  return {
    ...toMutableOpen(row),
    dateSold: row.dateSold,
    proceedsCents: row.proceedsCents,
    adjustmentCents: initialAdjustmentCents(row, reported, brokerWash),
    ira: false,
    basisCorrected: codeHas(row.adjustmentCode, 'B'),
    term: row.term,
    basisReportedToIrs: row.basisReportedToIrs,
    soldDay: utcDay(row.dateSold, 'dateSold'),
    brokerWashReported: reported,
    washSaleDisallowedCents: brokerWash,
    marketDiscountCents: nonNegativeCents(row.marketDiscountCents),
  };
}

const ID_FIELDS = ['ticker', 'cusip', 'isin'] as const;
type Identifier = typeof ID_FIELDS[number];

interface Queue {
  readonly acquisitions: MutableLot[];
  head: number;
}

interface SecurityGroup {
  readonly fields: readonly Identifier[];
  readonly lots: MutableLot[];
  readonly indexes: Map<string, Map<string, Queue>>;
}

function identifiers(lot: MutableLot): Identifier[] {
  return ID_FIELDS.filter((field) => lot[field]?.trim());
}

/** Group by which identifiers exist. Three optional identifiers give at most eight groups. */
function groupAcquisitions(lots: MutableLot[]): SecurityGroup[] {
  const groups = new Map<string, SecurityGroup>();
  const ordered = lots.filter((lot) => !lot.digitalAsset).sort((a, b) => a.acquiredDay - b.acquiredDay);
  for (const lot of ordered) {
    const fields = identifiers(lot);
    const key = fields.join();
    const group: SecurityGroup = groups.get(key) ?? { fields, lots: [], indexes: new Map<string, Map<string, Queue>>() };
    group.lots.push(lot);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Every shared identifier must agree. Only fall back to the name if none are shared. */
function identityKey(lot: MutableLot, fields: readonly Identifier[]): string {
  if (!fields.length) return normalizeSecurityDescription(lot.description);
  return JSON.stringify(fields.map((field) => lot[field]?.trim().replace(/\s+/g, ' ').toUpperCase()));
}

function matchingQueue(group: SecurityGroup, sold: MutableLot): Queue | undefined {
  const shared = group.fields.filter((field) => sold[field]?.trim());
  const projection = shared.join();
  let index = group.indexes.get(projection);
  if (!index) {
    index = new Map<string, Queue>();
    for (const lot of group.lots) {
      const key = identityKey(lot, shared);
      const queue: Queue = index.get(key) ?? { acquisitions: [], head: 0 };
      queue.acquisitions.push(lot);
      index.set(key, queue);
    }
    group.indexes.set(projection, index);
  }
  return index.get(identityKey(sold, shared));
}

/**
 * Sales are processed in date order. An expired, fully matched or already disposed
 * purchase can never be used again. With date-only records, ignore lots also
 * closed on the sale date, including other slices of this very disposition.
 */
function firstEligible(queue: Queue, saleDay: number): MutableLot | undefined {
  while (queue.head < queue.acquisitions.length) {
    const item = queue.acquisitions[queue.head];
    if (!item || item.acquiredDay > saleDay + WASH_WINDOW_DAYS) return undefined;
    if (item.soldDay > saleDay && item.replacementUnits > 0n && item.acquiredDay >= saleDay - WASH_WINDOW_DAYS) return item;
    queue.head += 1;
  }
  return undefined;
}

function earliest(queues: readonly Queue[], day: number): MutableLot | undefined {
  let first: MutableLot | undefined;
  for (const queue of queues) {
    const item = firstEligible(queue, day);
    if (item && (!first || item.acquiredDay < first.acquiredDay)) first = item;
  }
  return first;
}

/** Even a sub-cent allocation consumes replacement capacity for those shares. */
function matchReplacement(sold: MutableLot, candidate: MutableLot, remaining: bigint): bigint {
  const size = remaining < candidate.replacementUnits ? remaining : candidate.replacementUnits;
  const disallowed = allocate(-rawGain(sold), size, remaining);
  sold.adjustmentCents = assertCents(sold.adjustmentCents + disallowed);
  sold.washSaleDisallowedCents += disallowed;
  // Rev. Rul. 2008-5 disallows the loss without increasing an IRA's basis.
  if (!candidate.ira) candidate.costBasisCents = assertCents(knownBasis(candidate.costBasisCents) + disallowed);
  candidate.replacementUnits -= size;
  return size;
}

function washOneLossLot(groups: readonly SecurityGroup[], sold: MutableLot): Cents {
  if (sold.digitalAsset || sold.brokerWashReported || rawGain(sold) >= 0) return 0;
  const queues = groups.map((group) => matchingQueue(group, sold)).filter((q): q is Queue => q !== undefined);
  // A lot can have been a replacement itself. Its current sale still covers all units.
  let remaining = replacementUnits(sold);
  while (remaining > 0n) {
    const candidate = earliest(queues, sold.soldDay);
    if (!candidate) break;
    remaining -= matchReplacement(sold, candidate, remaining);
  }
  return sold.washSaleDisallowedCents;
}

function applyMarketDiscount(lot: MutableLot): Cents {
  if (lot.marketDiscountCents <= 0 || lot.dateSold === null) return 0;
  const gain = rawGain(lot);
  if (gain <= 0) return 0;
  const recognized = Math.min(gain, lot.marketDiscountCents);
  lot.adjustmentCents -= recognized;
  lot.marketDiscountOrdinaryIncomeCents = recognized;
  return recognized;
}

function basisCode(wash: boolean, discount: boolean): Form8949AdjustmentCode {
  if (wash) return discount ? 'BWD' : 'BW';
  return discount ? 'BD' : 'B';
}

function form8949Code(lot: MutableLot): Form8949AdjustmentCode {
  const wash = lot.washSaleDisallowedCents > 0;
  const discount = lot.marketDiscountCents > 0;
  if (lot.basisCorrected) return basisCode(wash, discount);
  if (wash && discount) return 'WD';
  if (wash) return 'W';
  if (discount) return 'D';
  return '';
}

function to8949Row(lot: MutableLot): Form8949AdjustedRow {
  const gainOrLossCents = rawGain(lot);
  return {
    description: lot.description,
    dateAcquired: lot.dateAcquired,
    dateSold: lot.dateSold ?? '',
    proceedsCents: lot.proceedsCents,
    costBasisCents: knownBasis(lot.costBasisCents),
    adjustmentCents: lot.adjustmentCents,
    gainOrLossCents,
    washSaleDisallowedCents: lot.washSaleDisallowedCents,
    marketDiscountCents: lot.marketDiscountCents,
    marketDiscountOrdinaryIncomeCents: lot.marketDiscountOrdinaryIncomeCents,
    code: form8949Code(lot),
    term: lot.term,
    basisReportedToIrs: lot.basisReportedToIrs,
  };
}

function sumLotField(lots: readonly MutableLot[], getter: (lot: MutableLot) => Cents): Cents {
  let total = 0;
  for (const lot of lots) total += getter(lot);
  return total;
}

/** Detect §1091 wash sales and return Form 8949 rows plus adjusted open lots. */
export function detectWashSales(
  soldLots: readonly Form1099B[] | undefined,
  openLots: readonly OpenSecurityLotInput[] | undefined,
  retirementSales: readonly RetirementSale[] = [],
): WashSaleResult {
  const sold = (soldLots ?? []).map(toMutableSold);
  const open = (openLots ?? []).map(toMutableOpen);
  // Retirement slices have an exit date for eligibility only. They never become
  // taxable proceeds, fresh purchases at exit, or assets carried into next year.
  const closed = retirementSlices(retirementSales).map(row => ({
    ...toMutableOpen(row), soldDay: utcDay(row.dateSold, 'retirement sale date'),
  }));
  const groups = groupAcquisitions([...sold, ...closed, ...open]);
  // 26 CFR 1.1091-1(b)-(d): unknown same-day disposal order follows acquisition order.
  const lossOrder = [...sold].sort((a, b) => a.soldDay - b.soldDay || a.acquiredDay - b.acquiredDay);
  let inferredWashSaleDisallowedCents = 0;
  for (const item of lossOrder) {
    inferredWashSaleDisallowedCents = assertCents(inferredWashSaleDisallowedCents + washOneLossLot(groups, item));
  }
  let marketDiscountInterestCents = 0;
  for (const lot of sold) marketDiscountInterestCents += applyMarketDiscount(lot);
  const brokerWashSaleDisallowedCents = sumLotField(sold, (lot) => (lot.brokerWashReported ? lot.washSaleDisallowedCents : 0));
  return {
    rows: sold.map(to8949Row),
    openLots: open.map((lot, index) => ({
      ...openLots?.[index],
      description: lot.description,
      dateAcquired: lot.dateAcquired,
      costBasisCents: lot.costBasisCents,
      quantity: lot.quantity,
    })),
    totalDisallowedCents: brokerWashSaleDisallowedCents + inferredWashSaleDisallowedCents,
    brokerWashSaleDisallowedCents,
    inferredWashSaleDisallowedCents,
    marketDiscountInterestCents,
  };
}
