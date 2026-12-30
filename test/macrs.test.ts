import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bonusRateBps, currentYearMacrsCents, midQuarterApplies } from '../src/federal/macrs.ts';
import { macrsRates, type MacrsLife } from '../src/federal/macrs-tables.ts';

const equipment = {
  placedInService: '2025-01-05', taxYear: 2025, costCents: 100_000, section179Cents: 0,
  electOutOfBonus: true, recoveryYears: 5, midQuarter: false,
} as const;
const zero = { section179Cents: 0, bonusCents: 0, macrsCents: 0, totalCents: 0 };
type Asset = Parameters<typeof currentYearMacrsCents>[0];

function calculate(values: Partial<Asset>) {
  return currentYearMacrsCents({ ...equipment, ...values });
}

describe('Publication 946 Appendix A', () => {
  it('uses all four mid-quarter tables and retains the placement convention in later years', () => {
    for (const [placedInService, recoveryYears, first, second] of [
      ['2025-03-31', 5, 35000, 26000],
      ['2025-04-01', 7, 17850, 23470],
      ['2025-07-01', 10, 7500, 18500],
      ['2025-10-01', 5, 5000, 38000],
      ['2025-12-31', 7, 3570, 27550],
      ['2025-11-15', 20, 938, 7430],
    ] as const) {
      const input = { placedInService, recoveryYears, midQuarter: true };
      assert.equal(calculate(input).totalCents, first);
      assert.equal(calculate({ ...input, taxYear: 2026 }).totalCents, second);
    }
    assert.equal(calculate({ recoveryYears: 20, taxYear: 2026 }).totalCents, 7219);
  });

  it('uses exact A-6 and A-7a building rates and ignores equipment conventions and bonus', () => {
    const building = { midQuarter: true, electOutOfBonus: false, recoveryYears: 27.5 } as const;
    for (const [month, year, expected] of [
      ['01', 2025, 3485], ['01', 2026, 3636], ['01', 2034, 3637], ['01', 2052, 1970],
      ['07', 2034, 3636], ['07', 2035, 3637], ['07', 2053, 152], ['07', 2054, 0],
      ['12', 2025, 152], ['12', 2053, 1667],
    ] as const) {
      const result = calculate({ ...building, placedInService: '2025-' + month + '-01', taxYear: year });
      assert.deepEqual(result, { ...zero, macrsCents: expected, totalCents: expected });
    }
    const commercial = { ...building, recoveryYears: 39, placedInService: '2025-02-28' } as const;
    assert.equal(calculate(commercial).totalCents, 2247);
    assert.equal(calculate({ ...commercial, taxYear: 2026 }).totalCents, 2564);
    assert.equal(calculate({ ...commercial, taxYear: 2064 }).totalCents, 321);
    assert.equal(calculate({ ...commercial, taxYear: 2065 }).totalCents, 0);
  });

  it('reconciles every table to 100% and recovers exactly to the cent even after rounding', () => {
    for (const recoveryYears of [3, 5, 7, 10, 15, 20, 27.5, 39] as const) {
      for (let month = 1; month <= 12; month++) {
        const placedInService = '2025-' + String(month).padStart(2, '0') + '-15';
        for (const midQuarter of [false, true]) {
          const rates = macrsRates(recoveryYears, month, midQuarter);
          assert.equal(rates.reduce((sum, rate) => sum + rate, 0), 100000);
          for (const costCents of [0, 1, 19, 555_555, Number.MAX_SAFE_INTEGER]) {
            let priorAccumulatedCents = 0;
            for (let i = 0; i <= rates.length; i++) {
              const input = { placedInService, recoveryYears, midQuarter, costCents, taxYear: 2025 + i };
              const result = calculate({ ...input, priorAccumulatedCents });
              assert.deepEqual(result, calculate(input));
              assert.ok(result.totalCents >= 0 && Number.isSafeInteger(result.totalCents));
              if (i === rates.length) assert.deepEqual(result, zero);
              priorAccumulatedCents += result.totalCents;
            }
            assert.equal(priorAccumulatedCents, costCents);
          }
        }
      }
    }
  });
});

describe('mid-quarter threshold and timing', () => {
  it('uses qualifying basis after §179, excluding same-year sales, real estate and other vintages', () => {
    const first = { ...equipment, costCents: 60 };
    const last = { ...equipment, placedInService: '2025-10-01', costCents: 40 };
    const excluded = [
      { ...last, recoveryYears: 27.5 }, { ...last, recoveryYears: 39 },
      { ...last, dateSold: '2025-12-15' }, { ...last, placedInService: '2024-11-01' },
    ] as const;
    assert.equal(midQuarterApplies([first, last, ...excluded], 2025), false);
    assert.equal(midQuarterApplies([{ ...first, section179Cents: 1 }, last], 2025), true);
    assert.equal(midQuarterApplies([first, { ...last, costCents: 41, section179Cents: 1 }], 2025), false);
    assert.equal(midQuarterApplies([{ ...last, section179Cents: 40 }], 2025), false);
    assert.equal(midQuarterApplies([{ ...last, dateSold: '2026-12-01' }], 2025), true);
  });

  it('resolves a one-cent difference even above the safe-integer total', () => {
    const first = { ...equipment, costCents: 9_000_000_000_000_000 };
    const last = { ...equipment, placedInService: '2025-12-01', costCents: 6_000_000_000_000_000 };
    assert.equal(midQuarterApplies([first, last], 2025), false);
    assert.equal(midQuarterApplies([first, { ...last, costCents: last.costCents + 1 }], 2025), true);
  });

  it('claims §179 then the placement bonus once and keeps both reductions in later years', () => {
    const asset = { section179Cents: 25000, electOutOfBonus: false };
    const first = { section179Cents: 25000, bonusCents: 30000, macrsCents: 9000, totalCents: 64000 };
    assert.deepEqual(calculate(asset), first);
    assert.deepEqual(calculate({ ...asset, priorAccumulatedCents: first.totalCents, taxYear: 2026 }),
      { ...zero, macrsCents: 14400, totalCents: 14400 });
    const restored = { ...asset, placedInService: '2025-01-20' };
    assert.deepEqual(calculate(restored), { ...zero, section179Cents: 25000, bonusCents: 75000, totalCents: 100000 });
    assert.deepEqual(calculate({ ...restored, taxYear: 2026 }), zero);
    assert.deepEqual(calculate({ ...restored, acquisitionDate: '2025-01-19' }), first);
    assert.deepEqual(calculate({ ...restored, electReducedBonus2025: true }), first);
    assert.throws(() => calculate({ ...asset, electReducedBonus2025: true }), /40% election/);
    assert.throws(() => calculate({ ...restored, placedInService: '2026-01-20', taxYear: 2026, electReducedBonus2025: true }), /40% election/);
  });

  it('keys the phase-down to both acquisition and placement', () => {
    assert.equal(bonusRateBps(2022, '2022-12-31', false), 10000);
    assert.equal(bonusRateBps(2023, '2023-01-01', false), 8000);
    assert.equal(bonusRateBps(2024, '2024-01-01', false), 6000);
    assert.equal(bonusRateBps(2025, '2025-01-19', false), 4000);
    assert.equal(bonusRateBps(2025, '2025-01-20', false), 10000);
    assert.equal(bonusRateBps(2026, '2026-01-01', false, '2025-01-19'), 2000);
    assert.equal(bonusRateBps(2027, '2027-01-01', false, '2025-01-19'), 0);
    assert.equal(bonusRateBps(2026, '2026-01-01', false, '2025-01-20'), 10000);
    assert.equal(bonusRateBps(2026, '2025-01-20', false), 0);
    assert.equal(bonusRateBps(2026, '2026-01-01', true), 0);
    assert.throws(() => bonusRateBps(2016, '2016-10-21', false), /Review/);
  });
});

describe('dispositions and input boundaries', () => {
  it('leaves no deduction outside service, or on a same-year sale', () => {
    const asset = { electOutOfBonus: false, section179Cents: 50_000 };
    assert.deepEqual(calculate({ ...asset, taxYear: 2024 }), zero);
    assert.deepEqual(calculate({ ...asset, dateSold: '2025-12-31' }), zero);
    assert.deepEqual(calculate({ ...asset, taxYear: 2027, dateSold: '2026-03-01' }), zero);
    assert.equal(calculate({ taxYear: 2026, dateSold: '2027-03-01' }).totalCents, 32000);
  });

  it('uses half a full year, the disposal quarter midpoint, or the disposal month midpoint', () => {
    assert.equal(calculate({ taxYear: 2026, dateSold: '2026-01-01' }).totalCents, 16000);
    for (const [month, expected] of [['03', 3250], ['06', 9750], ['09', 16250], ['12', 22750]] as const) {
      assert.equal(calculate({ taxYear: 2026, midQuarter: true, dateSold: '2026-' + month + '-15' }).totalCents, expected);
    }
    assert.equal(calculate({ taxYear: 2026, recoveryYears: 27.5, dateSold: '2026-01-02' }).totalCents, 152);
    assert.equal(calculate({ taxYear: 2026, recoveryYears: 39, dateSold: '2026-03-21' }).totalCents, 534);
  });

  it('caps depreciation to a remaining balance and prorates only until the recovery period ends', () => {
    assert.equal(calculate({ taxYear: 2026, priorAccumulatedCents: 99000 }).totalCents, 1000);
    assert.deepEqual(calculate({ taxYear: 2026, priorAccumulatedCents: 100000 }), zero);
    assert.equal(calculate({ taxYear: 2030, priorAccumulatedCents: 0 }).totalCents, 5760);
    assert.equal(calculate({ taxYear: 2030, dateSold: '2030-03-01' }).totalCents, 5760);
    const asset = { placedInService: '2025-11-01', taxYear: 2030, midQuarter: true };
    assert.equal(calculate({ ...asset, dateSold: '2030-03-01' }).totalCents, 1369);
    assert.equal(calculate({ ...asset, dateSold: '2030-12-31' }).totalCents, 9580);
  });

  it('rejects invalid dates, unsafe or negative amounts, bad flags, and unsupported lives', () => {
    for (const bad of [
      { taxYear: NaN }, { taxYear: 2025.7 }, { taxYear: -1 }, { taxYear: 10000 },
      { placedInService: '2025-02-29' }, { dateSold: '2025-01-04' }, { dateSold: '2025-14-17' },
      { acquisitionDate: '2025-01-06' }, { acquisitionDate: '2024-02-30' },
      { costCents: -1 }, { costCents: 1.5 }, { costCents: Number.MAX_SAFE_INTEGER + 1 },
      { section179Cents: -1 }, { section179Cents: Infinity }, { section179Cents: 100001 },
      { priorAccumulatedCents: -1 }, { priorAccumulatedCents: 100001 }, { priorAccumulatedCents: 1 },
      { recoveryYears: 12 as MacrsLife }, { electOutOfBonus: 'false' }, { midQuarter: 1 }, { electReducedBonus2025: '0' },
    ]) {
      assert.throws(() => calculate(bad as Partial<Asset>));
    }
    assert.throws(() => midQuarterApplies([{ ...equipment, placedInService: '2025-15-01' }], 2025));
    assert.throws(() => midQuarterApplies([{ ...equipment, costCents: Infinity }], 2025));
  });
});
