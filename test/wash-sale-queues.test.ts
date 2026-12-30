import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectWashSales, securitiesAreSubstantiallyIdentical } from '../src/federal/wash-sales.ts';
import type { Form1099B, OpenSecurityLotInput } from '../src/federal/types.ts';

function sale(extra: Partial<Form1099B> = {}): Form1099B {
  return {
    description: 'Example Corp', dateAcquired: '2025-01-03', dateSold: '2025-06-01',
    quantity: 1, proceedsCents: 40, costBasisCents: 100, basisReportedToIrs: false, term: 'short',
    ...extra,
  };
}

function holding(extra: Partial<OpenSecurityLotInput> = {}): OpenSecurityLotInput {
  return { description: 'Example Corp', dateAcquired: '2025-06-18', quantity: 1, costBasisCents: 50, ...extra };
}

describe('dated wash sale matching', () => {
  it('never circularly washes two lots closed in the same sale or one closed earlier', () => {
    const rows = [
      sale({ dateAcquired: '2025-05-14', saleTxnId: 'combined' }),
      sale({ dateAcquired: '2025-05-20', saleTxnId: 'combined' }),
      sale({ dateAcquired: '2025-05-26', dateSold: '2025-05-30', proceedsCents: 130 }),
    ];
    const result = detectWashSales(rows, []);
    assert.deepEqual(result.rows.map((r) => r.gainOrLossCents), [-60, -60, 30]);
    assert.equal(result.totalDisallowedCents, 0);
  });

  it('matches earliest acquisitions across identifier groups, preserving output order and quantities', () => {
    const sold = sale({ ticker: 'EXM', cusip: 'abc123', quantity: 2 });
    const opens = [
      holding({ lotId: 'last', dateAcquired: '2025-07-01', ticker: 'EXM' }),
      holding({ lotId: 'second', dateAcquired: '2025-06-14', cusip: 'ABC123' }),
      holding({ lotId: 'first', dateAcquired: '2025-05-02', description: 'Example Corp (DRIP)' }),
      holding({ lotId: 'expired', dateAcquired: '2025-05-01', ticker: 'EXM', cusip: 'ABC123' }),
    ];
    const result = detectWashSales([sold], opens);
    assert.deepEqual(result.openLots.map((r) => [r.lotId, r.quantity, r.costBasisCents]),
      [['last', 1, 50], ['second', 1, 80], ['first', 1, 80], ['expired', 1, 50]]);
    assert.equal(result.inferredWashSaleDisallowedCents, 60);
    assert.deepEqual(result, detectWashSales([sold], opens));
  });

  it('allocates a limited replacement to the earliest-acquired loss sold that day', () => {
    const rows = [sale({ dateAcquired: '2025-03-01' }), sale({ dateAcquired: '2025-01-01' })];
    const washed = detectWashSales(rows, [holding()]);
    assert.deepEqual(washed.rows.map((r) => r.washSaleDisallowedCents), [0, 60]);
    assert.equal(washed.openLots[0]?.costBasisCents, 110);
  });

  it('accepts an open same-day purchase and respects both ends of the 61-day window', () => {
    for (const dateAcquired of ['2025-05-02', '2025-06-01', '2025-07-01']) {
      assert.equal(detectWashSales([sale()], [holding({ dateAcquired })]).totalDisallowedCents, 60);
    }
    for (const dateAcquired of ['2025-05-01', '2025-07-02']) {
      assert.equal(detectWashSales([sale()], [holding({ dateAcquired })]).totalDisallowedCents, 0);
    }
  });

  it('does not reuse shares or add basis to an IRA, including fractional cross-year replacements', () => {
    const sold = sale({ dateSold: '2025-12-26', quantity: 0.3, costBasisCents: 101 });
    const washed = detectWashSales([sold, { ...sold, dateSold: '2025-12-30' }], [
      holding({ dateAcquired: '2026-01-12', quantity: 0.1, ira: true }),
      holding({ dateAcquired: '2026-01-14', quantity: 0.2 }),
    ]);
    assert.deepEqual(washed.rows.map((r) => r.washSaleDisallowedCents), [61, 0]);
    assert.deepEqual(washed.openLots.map((r) => r.costBasisCents), [50, 91]);
    assert.equal(washed.openLots[0]?.ira, true);
  });

  it('carries deferred losses through a subsequent sale and keeps broker-reported zero authoritative', () => {
    const later = sale({ dateAcquired: '2025-06-12', dateSold: '2025-10-01', proceedsCents: 140 });
    const current = sale();
    const replacement = holding({ dateAcquired: '2025-10-25' });
    const result = detectWashSales([later, current], [replacement]);
    assert.deepEqual(result.rows.map((r) => r.washSaleDisallowedCents), [20, 60]);
    assert.equal(result.openLots[0]?.costBasisCents, 70);
    const zero = detectWashSales([sale({ washSaleDisallowedCents: 0 })], [holding()]);
    assert.equal(zero.totalDisallowedCents, 0);
    const corrected = detectWashSales([sale({ adjustmentCode: 'B', washSaleDisallowedCents: 60, adjustmentCents: 0 })], []);
    assert.equal(corrected.rows[0]?.code, 'BW');
    assert.equal(corrected.rows[0]?.adjustmentCents, 0);
  });

  it('agrees with canonical security identity rules for ambiguous and conflicting identifiers', () => {
    const variants = [
      {}, { ticker: 'A' }, { ticker: 'b' }, { ticker: ' A ', isin: 'abc' }, { cusip: '42' },
      { ticker: 'C', cusip: '42' }, { description: 'Other', isin: 'ABC' },
      { ticker: 'A', cusip: '99', isin: 'ABC' }, { description: 'Other', ticker: 'A', cusip: '42', isin: 'abc' },
    ];
    for (const a of variants) {
      for (const b of variants) {
        const left = sale(a);
        const right = holding(b);
        assert.equal(detectWashSales([left], [right]).totalDisallowedCents,
          securitiesAreSubstantiallyIdentical(left, right) ? 60 : 0);
      }
    }
  });

  it('rejects impossible security quantities and refuses an overflowing basis', () => {
    for (const quantity of [NaN, Infinity, -1, 0, 0.000000001, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => detectWashSales([sale({ quantity })], [holding()]), /quantity|quantities/);
    }
    assert.throws(() => detectWashSales([sale()], [holding({ costBasisCents: Number.MAX_SAFE_INTEGER })]), /integer/);
    assert.equal(detectWashSales([sale({ quantity: 100_000_000 })], [holding({ quantity: 100_000_000 })]).totalDisallowedCents, 60);
  });

  it('does not mistake high-volume same-name sales for another security or a replacement', () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => sale({ ticker: 'S' + String(i), dateAcquired: '2025-05-30' }));
    const result = detectWashSales(rows, [holding({ ticker: 'S113' })]);
    assert.equal(result.totalDisallowedCents, 60);
    assert.equal(result.rows[113]?.gainOrLossCents, 0);
    assert.equal(result.rows.filter((r) => r.gainOrLossCents === -60).length, rows.length - 1);
  });
});
