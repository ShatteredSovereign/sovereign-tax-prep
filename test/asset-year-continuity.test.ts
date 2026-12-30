import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addAsset, addDisposition, upsertScheduleEProperty } from '../src/return-workspace/edits.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { loadReturnWorkspace, saveReturnWorkspace } from '../src/return-workspace/store.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const desk = { description: 'Desk', placedInService: '2025-04-02', recoveryYears: '5', cost: '1000', electOutOfBonus: true };
const opening = { ...desk, placedInService: '2024-01-03', priorAccumulated: '350' };
const late = { ...desk, description: 'Cabinets', placedInService: '2024-12-20', cost: '5000', priorAccumulated: '250' };
const sale = { assetId: 'asset-1', dateSold: '2025-02-17', proceeds: '800' };
const corporation = emptyReturnWorkspace('1120-S', 2025);

function boxes(ws: ReturnWorkspace) {
  return new Map(buildLiveGovernmentFormWorkstation(ws).boxes.map(row => [row.boxId, row]));
}

function amounts(ws: ReturnWorkspace, ...ids: string[]) {
  const rows = boxes(ws);
  return ids.map(id => {
    const box = rows.get(id);
    return box?.unsupported ? null : box?.columns.finalCents;
  });
}

describe('Sale date and asset register reconciliation', () => {
  it('rejects invalid and out-of-period sale dates and excludes legacy entries from the wrong year', () => {
    const item = { description: 'Printer', acquisitionDate: '2023-01-01', proceeds: '800', cost: '1000', accumulated: '400' };
    assert.throws(() => addDisposition(corporation, item), /return year/);
    for (const dateSold of ['2024-12-31', '2026-01-01', '2025-02-29', '']) {
      assert.throws(() => addDisposition(corporation, { ...item, dateSold }), /return year/);
    }
    assert.throws(() => addAsset(corporation, { ...desk, placedInService: '2026-01-03' }), /return year/);
    for (const form of ['1040', '1120-S', '1065'] as const) {
      const dated = addDisposition(emptyReturnWorkspace(form, 2025), { ...item, dateSold: '2025-12-31' });
      const prior = dated.dispositions.map(row => ({ ...row, dateSold: '2024-12-31' }));
      assert.deepEqual(amounts(dated, 'f4797:17'), [20000]);
      assert.deepEqual(amounts({ ...dated, dispositions: prior }, 'f4797:17'), [0]);
      assert.deepEqual(amounts({ ...dated, dispositions: [...prior, ...dated.dispositions] }, 'f4797:17'), [20000]);
    }
  });

  it('recomputes linked sale depreciation when a late entry changes the original convention', () => {
    for (const form of ['1040', '1120-S', '1065'] as const) {
      const first = addAsset(emptyReturnWorkspace(form, 2025), opening);
      const before = addDisposition(first, sale);
      const lateEntry = addAsset(before, late);
      const earlyEntry = addDisposition(addAsset(first, late), sale);
      assert.equal(before.dispositions[0]?.accumulatedDepreciationCents, 51000);
      // Q1 disposal uses 1/8 of second-year 26% MACRS instead of half-year 32% × 1/2.
      assert.equal(lateEntry.dispositions[0]?.accumulatedDepreciationCents, 38250);
      assert.deepEqual(lateEntry.dispositions, earlyEntry.dispositions);
      const ids = ['f4797:17', 'f4562:17', 'f4562:22'];
      assert.deepEqual(amounts(lateEntry, ...ids), [18250, 193250, 193250]);
      assert.deepEqual(amounts({ ...lateEntry, dispositions: before.dispositions }, ...ids), [18250, 193250, 193250]);
      assert.deepEqual(rollForwardWorkspace(lateEntry).assets.map(a => a.description), ['Cabinets']);
    }
  });

  it('repairs a saved stale sale on read without changing the source file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-asset-year-'));
    try {
      const sold = addDisposition(addAsset(corporation, opening), sale);
      const stale = { ...addAsset(sold, late), dispositions: sold.dispositions };
      saveReturnWorkspace(dir, stale);
      const path = join(dir, 'return-workspace.json');
      const raw = readFileSync(path);
      const loaded = loadReturnWorkspace(dir);
      assert.equal(loaded?.dispositions[0]?.accumulatedDepreciationCents, 38250);
      assert.deepEqual(readFileSync(path), raw);
      saveReturnWorkspace(dir, { ...stale, assets: stale.assets.map(asset => ({ ...asset, priorAccumulatedCents: -1 })) });
      const invalid = loadReturnWorkspace(dir);
      assert.ok(invalid);
      const draft = buildLiveGovernmentFormWorkstation(invalid);
      assert.equal(draft.boxes.length, 0);
      assert.match(draft.tieOut.checks[0]!.detail, /accumulated depreciation/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Form 4562 register lines', () => {
  it('separates prior-year MACRS, current recovery classes, bonus and the pass-through section 179 election', () => {
    for (const form of ['1040', '1120-S', '1065'] as const) {
      let ws = addAsset(emptyReturnWorkspace(form, 2025), { ...desk, section179: '100' });
      ws = addAsset(ws, { ...desk, cost: '500' });
      ws = addAsset(ws, { ...desk, cost: '250', recoveryYears: '7', acquisitionDate: desk.placedInService, electOutOfBonus: false });
      ws = addAsset(ws, { ...opening, priorAccumulated: '200' });
      const lines = ['6', '8', '12', '14', '17', '19b', '19g', '22'].map(line => 'f4562:' + line);
      assert.deepEqual(amounts(ws, ...lines), [10000, 10000, 10000, 25000, 32000, 28000, null, form === '1040' ? 95000 : 85000]);
      if (form === '1120-S') assert.deepEqual(amounts(ws, 'f1120s:14', 'f1120sK:11'), [85000, 10000]);
      if (form === '1065') assert.deepEqual(amounts(ws, 'f1065:16c', 'f1065K:12'), [85000, 10000]);
    }
  });

  it('applies rental use once and excludes register-only assets on both the class line and total', () => {
    const rental = upsertScheduleEProperty(emptyReturnWorkspace('1040', 2025), {
      propertyAddress: 'North', rents: '1600', expenses: '0', passive: false, rentalDays: '90', personalDays: '10',
    });
    const placed = addAsset(rental, { ...desk, activity: 'schedule-e', propertyId: 'North', recoveryYears: '7' });
    const mixed = addAsset(placed, { ...desk, deferDepreciation: true });
    assert.deepEqual(amounts(mixed, 'f4562:19b', 'f4562:19c', 'f4562:22', 'schE:20'), [0, 12861, 12861, 12861]);
  });

  it('uses the applicable building line numbers on either side of the 2025 form change', () => {
    for (const year of [2024, 2025, 2026] as const) {
      const building = { ...desk, placedInService: String(year) + '-01-01', cost: '100000' };
      const residential = addAsset(emptyReturnWorkspace('1120-S', year), { ...building, recoveryYears: '27.5' });
      const ws = addAsset(residential, { ...building, description: 'Office', recoveryYears: '39' });
      const rows = boxes(ws);
      const home = rows.get(year === 2024 ? 'f4562:19h' : 'f4562:19i');
      const office = rows.get(year === 2024 ? 'f4562:19i' : 'f4562:19j');
      assert.equal(home?.label, 'Residential rental property');
      assert.equal(office?.label, 'Nonresidential real property');
      assert.ok(home.columns.finalCents > 0 && office.columns.finalCents > 0);
      assert.equal(rows.get('f4562:22')?.columns.finalCents, home.columns.finalCents + office.columns.finalCents);
      assert.equal(rows.has('f4562:23'), year === 2024);
      assert.equal(rows.has('f4562:20e'), year !== 2024);
    }
  });
});
