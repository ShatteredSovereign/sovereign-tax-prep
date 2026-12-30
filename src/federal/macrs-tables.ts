/**
 * GDS rates in thousandths of a percentage point. Annual columns follow
 * IRS Publication 946 (2025), Appendix A, pp. 71–74.
 * https://www.irs.gov/pub/irs-pdf/p946.pdf
 */
import { fail } from '../core/errors.ts';
import data from './macrs-rates.json' with { type: 'json' };

/** Supported GDS recovery periods in years. */
export type MacrsLife = 3 | 5 | 7 | 10 | 15 | 20 | 27.5 | 39;
type Rates = readonly number[];

/** One full basis in the Appendix A rate tables. */
export const RATE_SCALE = data.scale;

const RESIDENTIAL_LIFE = 27.5;
const COMMERCIAL_LIFE = 39;
const RESIDENTIAL_PAIRS = 9;
const RESIDENTIAL_TABLE = data['A-6'];
const COMMERCIAL_TABLE = data['A-7a'];

function personalTable(rows: typeof data['A-1']): ReadonlyMap<number, Rates> {
  return new Map(rows.map(({ life, rates }) => [life, Object.freeze(rates)]));
}

const HALF_YEAR = personalTable(data['A-1']);
const QUARTERS = [data['A-2'], data['A-3'], data['A-4'], data['A-5']].map(personalTable);

// Table A-6 begins alternating a year later for July–December placements.
const RESIDENTIAL = RESIDENTIAL_TABLE.first.map((first, index) => {
  const { full, alternating, last } = RESIDENTIAL_TABLE;
  const initialFullYears = index < 6 ? 8 : 9;
  const pairs = Array.from({ length: RESIDENTIAL_PAIRS }, () => [alternating, full]).flat();
  return Object.freeze([first, ...Array<number>(initialFullYears).fill(full), ...pairs, ...last.slice(index, index + 1)]);
});

const COMMERCIAL = COMMERCIAL_TABLE.first.map((first, index) => {
  const { full, last } = COMMERCIAL_TABLE;
  const middle = Array<number>(COMMERCIAL_LIFE - 1).fill(full);
  return Object.freeze([first, ...middle, ...last.slice(index, index + 1)]);
});

function lookup(life: MacrsLife, month: number, midQuarter: boolean): Rates | undefined {
  if (life === RESIDENTIAL_LIFE) return RESIDENTIAL[month - 1];
  if (life === COMMERCIAL_LIFE) return COMMERCIAL[month - 1];
  const table = midQuarter ? QUARTERS[Math.floor((month - 1) / 3)] : HALF_YEAR;
  return table?.get(life);
}

/** Use the service month and original convention for the entire recovery period. */
export function macrsRates(life: MacrsLife, month: number, midQuarter: boolean): Rates {
  const rates = lookup(life, month, midQuarter);
  if (!rates) fail('INVALID_INPUT', 'Unsupported MACRS recovery period.');
  return rates;
}
