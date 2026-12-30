/** Synthetic coverage of duplicate checks and original-year ownership for manual opening lots. */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addOpeningLot, emptyReturnWorkspace, rollForwardWorkspace } from '../src/return-workspace/actions.ts';
import { loadReturnWorkspace, saveReturnWorkspace } from '../src/return-workspace/store.ts';

const start = emptyReturnWorkspace('1040', 2025);
const entry = { accountId: 'First', symbol: 'XYZ', dateAcquired: '2024-02-29', quantity: '2', cost: '1500' };
const same = { ...entry, symbol: ' xyz ', accountId: ' First ', quantity: '02.00000000', cost: '$1,500.00' };

describe('manual opening lots', () => {
  it('compares fixed-point quantity, normalized symbol and cents and requires deliberate confirmation', () => {
    const initial = addOpeningLot(start, entry);
    for (const allowDuplicate of [undefined, false, 'true', 1]) {
      assert.throws(() => addOpeningLot(initial, { ...same, allowDuplicate }), /intentional duplicate/);
    }
    const pair = addOpeningLot(initial, { ...same, allowDuplicate: true });
    assert.deepEqual(pair.lots.map((lot) => [lot.lotId, lot.manualEntryYear, lot.symbol, lot.costCents]),
      [['lot-1', 2025, 'XYZ', 150000], ['lot-2', 2025, 'XYZ', 150000]]);
    assert.match(pair.audit.at(-1)!.detail, /intentional duplicate/);
    assert.equal(addOpeningLot(pair, { ...same, editLot: 'lot-2' }).lots.length, 2);
    assert.equal(initial.lots.length, 1);
    assert.equal(initial.audit.length, 1);
  });

  it('keeps distinct entries separate including one-unit differences below floating-point precision', () => {
    const first = addOpeningLot(start, entry);
    for (const fields of [{ cost: '1500.01' }, { dateAcquired: '2024-03-01' }, { symbol: 'ABC' },
      { accountId: 'Second' }, { quantity: '2.00000001' }, { ira: true }]) {
      assert.equal(addOpeningLot(first, { ...entry, ...fields }).lots.length, 2);
    }
    const large = addOpeningLot(start, { ...entry, quantity: '1000000000.00000001' });
    const distinct = addOpeningLot(large, { ...entry, quantity: '1000000000.00000002' });
    assert.equal(distinct.lots.length, 2);
  });

  it('checks corrections against other lots and preserves both IDs when confirmed', () => {
    const first = addOpeningLot(start, entry);
    const other = addOpeningLot(first, { ...entry, cost: '24' });
    const change = { ...same, editLot: 'lot-2' };
    assert.throws(() => addOpeningLot(other, change), /intentional duplicate/);
    const fixed = addOpeningLot(other, { ...change, allowDuplicate: true });
    assert.deepEqual(fixed.lots.map((r) => [r.lotId, r.costCents]), [['lot-1', 150000], ['lot-2', 150000]]);
    assert.equal(other.lots[1]?.costCents, 2400);
  });

  it('requires complete, valid input and accepts an explicit zero basis', () => {
    for (const bad of [{ accountId: undefined }, { accountId: '  ' }, { symbol: '' }, { dateAcquired: undefined },
      { dateAcquired: '2025-02-29' }, { dateAcquired: '2026-01-01' }, { quantity: '2e1' }, { quantity: '0.000000001' },
      { quantity: '-1' }, { quantity: '0' }, { cost: '' }, { cost: undefined }, { cost: '-' }, { cost: '$' },
      { cost: 1.999 }, { cost: -1 }, { ira: 'false' }]) {
      assert.throws(() => addOpeningLot(start, { ...entry, ...bad, allowDuplicate: true }));
    }
    assert.equal(addOpeningLot(start, { ...entry, cost: 0 }).lots[0]?.costCents, 0);
  });
});

describe('opening lot ownership across years', () => {
  it('keeps legacy lot-N editable after reloading an unrolled return but locks its carried position', () => {
    const dir = mkdtempSync(join(tmpdir(), 'legacy-lot-'));
    try {
      const old = { lotId: 'lot-1', accountId: 'First', dateAcquired: entry.dateAcquired, symbol: 'XYZ',
        quantity: '2', costCents: 150000, ira: false };
      saveReturnWorkspace(dir, { ...start, lots: [old] });
      const legacy = loadReturnWorkspace(dir)!;
      const correction = { ...entry, editLot: old.lotId, cost: '12.34' };
      const corrected = addOpeningLot(legacy, correction);
      assert.deepEqual(corrected.lots, [{ ...old, costCents: 1234, manualEntryYear: 2025 }]);
      for (const source of [legacy, corrected]) {
        saveReturnWorkspace(dir, rollForwardWorkspace(source));
        const rolled = loadReturnWorkspace(dir)!;
        assert.equal(rolled.lots[0]?.lotId, old.lotId);
        assert.throws(() => addOpeningLot(rolled, { ...correction, allowDuplicate: true }), /manual/);
        assert.throws(() => addOpeningLot({ ...rolled, investmentOpening: undefined }, correction), /manual/);
        assert.throws(() => addOpeningLot({ ...rolled, audit: [] }, correction), /manual/);
        const fresh = addOpeningLot(rolled, { ...entry, symbol: 'ABC' });
        const saved = addOpeningLot(fresh, { ...correction, symbol: 'ABC', editLot: 'lot-2' });
        assert.equal(saved.lots[1]?.manualEntryYear, 2026);
        assert.deepEqual(saved.lots[0], rolled.lots[0]);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('reserves purchase IDs and rejects manual edits to an imported lot-N or ambiguous ID', () => {
    const trade = { txnId: 'lot-1', accountId: 'First', date: '2025-06-12', symbol: 'XYZ', action: 'BUY',
      quantity: '2', costCents: 5000, feeCents: 0, proceedsCents: -10000, ira: false, sourceFile: 'synthetic.csv' };
    const withTrade = { ...start, activity: [trade] };
    const added = addOpeningLot(withTrade, entry);
    assert.equal(added.lots[0]?.lotId, 'lot-2');
    const rolled = rollForwardWorkspace(added);
    assert.equal(rolled.lots.length, 2);
    assert.throws(() => addOpeningLot(rolled, { ...entry, editLot: 'lot-1' }), /manual/);
    const ambiguous = { ...added, lots: [...added.lots, ...added.lots] };
    assert.throws(() => addOpeningLot(ambiguous, { ...entry, editLot: 'lot-2' }), /manual/);
  });
});
