/** Equipment-only fixtures. Never rely on guessed acquisition dates or silently repeat an entry. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addAsset, addDisposition, emptyReturnWorkspace, rollForwardWorkspace, workspaceReview } from '../src/return-workspace/actions.ts';
import { assetDepreciationSchedule, businessDispositions } from '../src/return-workspace/business-assets.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const corp = emptyReturnWorkspace('1120-S', 2025);
const partnership = emptyReturnWorkspace('1065', 2025);
const print = { description: 'Print press', placedInService: '2025-03-16', cost: '1000', recoveryYears: '5', electOutOfBonus: true };
const used = { ...print, placedInService: '2023-03-16', priorAccumulated: '520' };
const sale = { description: 'Delivery equipment', dateSold: '2025-04-01', proceeds: '350', cost: '1000', accumulated: '1000' };

function amounts(ws: ReturnWorkspace, ...lines: string[]) {
  const form = buildLiveGovernmentFormWorkstation(ws);
  const byLine = new Map(form.boxes.map(box => [box.boxId, box]));
  return lines.map(id => {
    const box = byLine.get(id);
    assert.ok(box, id);
    return box.unsupported ? null : box.columns.finalCents;
  });
}

describe('Register validation and revisions', () => {
  it('distinguishes placement from acquisition across the bonus boundary', () => {
    const item = { ...print, electOutOfBonus: false };
    assert.throws(() => addAsset(corp, { ...item, placedInService: undefined }), /service date/);
    assert.throws(() => addAsset(corp, item), /acquisition date/);
    const before = addAsset(corp, { ...item, acquisitionDate: '2025-01-19' });
    const after = addAsset(corp, { ...item, acquisitionDate: '2025-01-20' });
    assert.deepEqual(amounts(before, 'f4562:14', 'f4562:19b'), [40000, 12000]);
    assert.deepEqual(amounts(after, 'f4562:14', 'f4562:19b'), [100000, 0]);
    assert.equal(addAsset(corp, print).assets[0]?.acquisitionDate, undefined);
    assert.equal(addAsset(corp, { ...item, recoveryYears: '39' }).assets[0]?.acquisitionDate, undefined);
    assert.equal(addAsset(corp, { ...item, section179: '1000' }).assets[0]?.acquisitionDate, undefined);
  });

  it('rejects malformed values and impossible dates even on register-only rows', () => {
    for (const patch of [
      { acquisitionDate: '2025-04-01' }, { acquisitionDate: 1 }, { cost: NaN }, { cost: Infinity },
      { priorAccumulated: '-1' }, { priorAccumulated: '20' }, { priorAccumulated: '$' }, { priorAccumulated: '1500' },
      { section179: '-1' }, { section179: '1100' }, { section179: '1' }, { recoveryYears: ['5'] },
      { recoveryYears: '4' }, { electOutOfBonus: 'true' }, { editAsset: 'asset-999' },
    ]) assert.throws(() => addAsset(corp, { ...print, ...patch, deferDepreciation: true }));
  });

  it('prevents unintended duplicate purchases and preserves stable IDs and old snapshots', () => {
    const once = addAsset(corp, print);
    const repeated = { ...print, cost: '1,000.00', description: ' ＰRINT    press ' };
    assert.throws(() => addAsset(once, repeated), /duplicate/);
    assert.throws(() => addAsset(once, { ...repeated, allowDuplicate: 'true' }), /options/);
    const twice = addAsset(once, { ...repeated, allowDuplicate: true });
    const changed = addAsset(twice, { ...print, editAsset: 'asset-1', cost: '1300' });
    assert.equal(twice.assets[0]?.costCents, 100000);
    assert.deepEqual(amounts(changed, 'f4562:22', 'f1120s:14'), [46000, 46000]);
    const removed = addAsset(changed, { editAsset: 'asset-1', removeAsset: true });
    const newRow = addAsset(removed, { ...print, description: 'Press 2' });
    assert.deepEqual(newRow.assets.map(a => a.assetId), ['asset-2', 'asset-3']);
    assert.throws(() => addAsset(rollForwardWorkspace(changed), { editAsset: 'asset-1', removeAsset: true }), /rolled/);
    assert.throws(() => addAsset(changed, { removeAsset: true }), /unsold/);
  });

  it('enforces the placement-year class election, isolated by year and class', () => {
    const item = { ...print, acquisitionDate: '2025-03-10' };
    let w = addAsset(corp, item);
    w = addAsset(w, { ...item, description: 'Rack', recoveryYears: '7' });
    w = addAsset(w, used);
    const later = { ...item, description: 'Lathe', electOutOfBonus: false };
    assert.throws(() => addAsset(w, later), /Conflicting bonus/);
    const amended = addAsset(w, { ...later, applyToClass: true });
    assert.deepEqual(amended.assets.map(a => a.electOutOfBonus), [false, true, true, false]);
    assert.deepEqual(amounts(amended, 'f4562:14', 'f4562:19b', 'f4562:19c'), [200000, 0, 14290]);
    assert.throws(() => addAsset(corp, { ...later, applyToClass: true, deferDepreciation: true }), /depreciable equipment/);
    assert.throws(() => addAsset(rollForwardWorkspace(w), { ...later, applyToClass: true }), /original return/);
  });

  it('updates the convention only above 40 percent and exposes per-item deductions', () => {
    const early = addAsset(corp, { ...print, cost: '600' });
    const late = { ...print, cost: '400', placedInService: '2025-10-01' };
    const at = addAsset(early, late);
    assert.deepEqual(assetDepreciationSchedule(at).map(r => r.midQuarter), [false, false]);
    const over = addAsset(at, { ...late, cost: '400.01', editAsset: 'asset-2' });
    assert.deepEqual(workspaceReview(over, true).businessRegister?.map(r => [r.convention, r.deductionCents]), [
      ['Mid-quarter', 21000], ['Mid-quarter', 2000],
    ]);
    assert.equal(workspaceReview(over, false).businessRegister, undefined);
    assert.deepEqual(amounts(addAsset(over, { editAsset: 'asset-2', removeAsset: true }), 'f4562:22'), [12000]);
  });
});

describe('Sale evidence and classification', () => {
  it('declines known real property and prior pass-through Section 179 sales instead of reporting equipment gain', () => {
    const link = { assetId: 'asset-1', dateSold: '2025-03-15', proceeds: '600' };
    for (const ws of [corp, partnership]) {
      for (const recoveryYears of ['27.5', '39']) {
        const building = addAsset(ws, { ...used, recoveryYears });
        assert.throws(() => addDisposition(building, link), /real property.*1250/);
        assert.equal(building.assets[0]?.disposed, false);
      }
      const expensed = addAsset(ws, { ...used, section179: '200' });
      assert.throws(() => addDisposition(expensed, link), /Section 179.*K-1/);
      const current = addAsset(ws, { ...print, acquisitionDate: '2025-02-10', section179: '200' });
      const sold = addDisposition(current, { ...link, dateSold: '2025-04-30' });
      assert.deepEqual(amounts(sold, 'f4562:12', 'f4797:10'), [0, -40000]);
    }
  });

  it('uses a provisional ordinary total for a fully depreciated trade-in and can supply the date later', () => {
    assert.throws(() => addDisposition(partnership, sale), /acquisition date/);
    const pending = addDisposition(partnership, { ...sale, acquisitionDateUnavailable: true });
    assert.equal(pending.dispositions[0]?.acquisitionDate, undefined);
    const ids = ['f4797:10', 'f4797:13', 'f4797:17', 'f4797:30', 'f4797:31', 'f4797:32', 'f1065:6'];
    assert.deepEqual(amounts(pending, ...ids), [null, null, 35000, null, null, 0, 35000]);
    const check = buildLiveGovernmentFormWorkstation(pending).tieOut.checks.find(c => c.checkId === 'sale-period');
    assert.match(check?.detail ?? '', /provisional/);
    const corrected = addDisposition(pending, { ...sale, editDisposition: 'disp-1', acquisitionDate: '2022-02-04' });
    assert.equal(corrected.dispositions.length, 1);
    assert.deepEqual(amounts(corrected, ...ids), [0, 35000, 35000, 35000, 35000, 0, 35000]);
    assert.equal(businessDispositions(corrected).pendingPeriod, false);
    assert.throws(() => addDisposition(pending, { ...sale, editDisposition: 'disp-2' }), /original sale/);
  });

  it('rejects missing inputs and any unknown date that changes ordinary income', () => {
    const item = { ...sale, acquisitionDateUnavailable: true };
    for (const patch of [
      { proceeds: '1001' }, { accumulated: '0' }, { acquisitionDate: '2024-12-08' },
      { cost: '' }, { proceeds: '$' }, { accumulated: '' }, { acquisitionDateUnavailable: 'true' },
    ]) assert.throws(() => addDisposition(partnership, { ...item, ...patch }));
    const unknown = addAsset(corp, print);
    assert.throws(() => addDisposition(unknown, { assetId: 'asset-1', dateSold: '2025-10-15', proceeds: '1200' }), /acquisition date/);
    assert.throws(() => addDisposition(unknown, { ...sale, assetId: 'asset-1', acquisitionDate: '2025-03-21' }), /placement/);
  });

  it('keeps sale evidence consistent when the date is supplied on either workpaper', () => {
    const registered = addAsset(corp, { ...print, acquisitionDate: '2025-03-12' });
    const link = { assetId: 'asset-1', dateSold: '2025-05-01', proceeds: '1150' };
    assert.throws(() => addDisposition(registered, { ...link, acquisitionDate: '2025-03-11' }), /registered asset/);
    assert.throws(() => addDisposition(registered, { ...link, dateSold: '2025-02-28' }), /placement/);
    assert.throws(() => addDisposition(registered, { ...link, proceeds: undefined }), /proceeds/);
    assert.throws(() => addDisposition(registered, { ...link, editDisposition: 1 }), /sale fields/);
    const sold = addDisposition(addAsset(corp, print), { ...link, acquisitionDate: '2025-03-11' });
    assert.deepEqual(amounts(sold, 'f4797:10', 'f4797:17'), [15000, 15000]);
    assert.throws(() => addAsset(sold, { ...print, editAsset: link.assetId, acquisitionDate: '2025-03-12' }), /different acquisition/);
    assert.throws(() => addAsset(sold, { ...print, editAsset: link.assetId, placedInService: '2025-03-01' }), /placement/);
    const corrected = addAsset(sold, { ...print, editAsset: link.assetId, acquisitionDate: '2025-03-11' });
    assert.deepEqual(amounts(corrected, 'f4797:10', 'f4797:17'), [15000, 15000]);
  });

  it('keeps an existing sale ID distinct when an earlier record is absent', () => {
    const item = { ...sale, acquisitionDate: '2022-03-17' };
    const first = addDisposition(corp, item);
    const legacy = { ...first, dispositions: first.dispositions.map(row => ({...row, dispositionId: 'disp-2'})) };
    const next = addDisposition(legacy, { ...item, description: 'Other asset', proceeds: 120 });
    assert.deepEqual(next.dispositions.map(row => row.dispositionId), ['disp-2', 'disp-3']);
    assert.deepEqual(amounts(next, 'f4797:17'), [47000]);
  });

  it('keeps mixed ordinary, recapture and section 1231 amounts distinct across the anniversary', () => {
    const sold = { ...sale, acquisitionDate: '2024-02-29', accumulated: '200', proceeds: '1400' };
    let w = addDisposition(corp, { ...sold, dateSold: '2025-02-28' });
    w = addDisposition(w, { ...sold, dateSold: '2025-03-01' });
    w = addDisposition(w, { ...sold, proceeds: '500' });
    w = addDisposition(w, { ...sale, acquisitionDateUnavailable: true });
    assert.deepEqual(amounts(w, 'f4797:2', 'f4797:6', 'f4797:7', 'f4797:10', 'f4797:13', 'f4797:17'), [-30000, 40000, 10000, null, null, 115000]);
    assert.deepEqual(amounts(w, 'f1120s:4', 'f1120sK:9'), [115000, 10000]);
  });

  it('recalculates linked sale costs, proceeds and accumulated depreciation after a source edit', () => {
    let w = addDisposition(addAsset(corp, used), { ...sale, assetId: 'asset-1' });
    assert.equal(w.dispositions[0]?.accumulatedDepreciationCents, 61600);
    w = addAsset(w, { ...used, description: 'Updated', cost: '2000', editAsset: 'asset-1' });
    assert.equal(w.dispositions[0]?.description, 'Updated');
    assert.equal(w.dispositions[0]?.costCents, 200000);
    assert.equal(w.dispositions[0]?.accumulatedDepreciationCents, 71200);
    w = addDisposition(w, { ...sale, assetId: 'asset-1', editDisposition: 'disp-1', proceeds: '1500' });
    assert.equal(w.dispositions.length, 1);
    assert.deepEqual(amounts(w, 'f4797:13', 'f4797:17'), [21200, 21200]);
    assert.throws(() => addAsset(w, { ...used, placedInService: '2025-08-01', editAsset: 'asset-1' }), /sale/);
    assert.throws(() => addAsset(w, { removeAsset: true, editAsset: 'asset-1' }), /unsold/);
    assert.throws(() => addDisposition(w, { ...sale, editDisposition: 'disp-1' }), /original sale/);
    assert.equal(rollForwardWorkspace(w).assets.length, 0);
  });
});
