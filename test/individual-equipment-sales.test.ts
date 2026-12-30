/** Synthetic Form 4797 equipment gains, loss history, Schedule D and opening corrections. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addAsset, addDisposition, applyOpeningRefresh, emptyReturnWorkspace, previewOpeningRefresh,
  rollForwardWorkspace, saveSection1231, saveSupportAmounts,
} from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation as build } from '../src/return-workspace/live-workstation.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { alignedTaxPrior } from '../src/workpapers/additional-tax-lines.ts';

const shop = emptyReturnWorkspace('1040', 2025);
const sale = { description: 'Press', acquisitionDate: '2023-01-01', dateSold: '2025-05-01', cost: '1000', proceeds: '1500', accumulated: '300' };
const zero = ['0', '0', '0', '0', '0'];

function history(ws: ReturnWorkspace, amounts: string[]) {
  const losses = amounts.map((amount, i) => ({ year: ws.taxYear - 5 + i, amount }));
  return saveSection1231(ws, { losses });
}

function cents(ws: ReturnWorkspace, ...ids: string[]) {
  const boxes = new Map(build(ws).boxes.map(b => [b.boxId, b]));
  return ids.map(id => {
    const box = boxes.get(id);
    assert.ok(box, id);
    return box.unsupported ? null : box.columns.finalCents;
  });
}

describe('Individual equipment sales', () => {
  it('requires evidence only for net Section 1231 gains and preserves the sale while correcting prior history', () => {
    const draft = addDisposition(shop, sale);
    assert.equal(computeReturnWorkspace(draft).result, null);
    assert.equal(build(draft).boxes.length, 0);
    assert.throws(() => rollForwardWorkspace(draft), /incomplete/);
    const partial = history(draft, ['', '0', '0', '0', '0']);
    assert.equal(partial.individual.section1231Losses?.length, 4);
    assert.match(build(partial).tieOut.checks[0]?.detail ?? '', /five prior years/);
    const reviewed = history(partial, zero);
    assert.deepEqual(overview(reviewed), [30000, 50000, 50000, 50000, 80000]);
    const corrected = history(reviewed, ['100', '200', '0', '0', '0']);
    assert.deepEqual(corrected.dispositions, draft.dispositions);
    assert.deepEqual(overview(corrected), [60000, 20000, 20000, 20000, 80000]);
    assert.equal(computeReturnWorkspace(history(corrected, ['', ...zero.slice(1)])).result, null);
  });

  it('distinguishes the anniversary from the following day and does not create a fictitious Form 8949 trade', () => {
    const item = { ...sale, acquisitionDate: '2024-05-01' };
    const short = addDisposition(shop, item);
    assert.deepEqual(cents(short, 'f4797:10', 'f4797:13', 'sch1:4', 'schD:11'), [80000, 0, 80000, 0]);
    const long = history(addDisposition(shop, { ...item, dateSold: '2025-05-02' }), zero);
    assert.deepEqual(cents(long, 'f4797:10', 'f4797:13', 'sch1:4', 'schD:11'), [0, 30000, 30000, 50000]);
    assert.deepEqual(build(long).dispositions, []);
    assert.equal(build(long).tieOut.checks.find(c => c.checkId === 'capital')?.differenceCents, 0);
  });

  it('nets long losses before lookback, carries only the net loss and keeps short losses ordinary', () => {
    const first = addDisposition(shop, sale);
    const second = addDisposition(first, { ...sale, description: 'Mill', proceeds: '100' });
    const net = addDisposition(second, { ...sale, acquisitionDate: '2025-03-01', proceeds: '600' });
    assert.deepEqual(cents(net, 'f4797:2', 'f4797:6', 'f4797:7', 'f4797:10', 'f4797:11', 'f4797:17', 'schD:11'),
      [-60000, 50000, -10000, -10000, -10000, 10000, 0]);
    assert.deepEqual(rollForwardWorkspace(net).individual.section1231Losses, [{ year: 2025, amountCents: 10000 }]);
  });

  it('adds the separate Form 6781 component once and shows both sources on Schedule D', () => {
    const ws = saveSupportAmounts(history(addDisposition(shop, sale), zero), { section1256: '100' });
    assert.deepEqual(cents(ws, 'schD:4', 'schD:11', 'schD:15', 'schD:16', '1040:11'), [4000, 56000, 56000, 60000, 90000]);
    const sources = build(ws).boxes.find(box => box.boxId === 'schD:11')?.drillDown.sources;
    assert.deepEqual(sources?.map(row => row.contributionCents), [50000, 6000]);
  });

  it('does not infer length of ownership for a possible long gain or use the equipment editor for real property', () => {
    assert.throws(() => addDisposition(shop, { ...sale, acquisitionDate: '' }), /acquisition date/);
    const pending = addDisposition(shop, { ...sale, acquisitionDate: '', proceeds: '800', acquisitionDateUnavailable: true });
    assert.deepEqual(cents(pending, 'f4797:10', 'f4797:13', 'f4797:17'), [null, null, 10000]);
    assert.equal(build(pending).tieOut.checks.find(check => check.checkId === 'sale-period')?.passed, false);
    const building = addAsset(shop, { description: 'Warehouse', cost: '50000', placedInService: '2025-01-01', recoveryYears: '39' });
    assert.throws(() => addDisposition(building, { assetId: 'asset-1', dateSold: sale.dateSold, proceeds: '40000' }), /1250/);
  });
});

function overview(ws: ReturnWorkspace) {
  return cents(ws, 'sch1:4', 'schD:11', 'schD:15', '1040:7', '1040:11');
}

describe('Section 1231 annual evidence', () => {
  const draft = addDisposition(shop, sale);
  const prior = history(draft, ['100', '500', '0', '0', '0']);
  const revised = history(draft, ['100', '800', '0', '0', '0']);

  it('rejects stale dates, duplicates, invalid dollars and malformed imported history', () => {
    for (const bad of ['-1', '$', '-', '1.001', '0.1.1', '1e3', '9'.repeat(20)]) {
      assert.throws(() => history(draft, [bad, ...zero.slice(1)]));
    }
    assert.throws(() => history(draft, zero.slice(1)), /five/);
    assert.throws(() => history(emptyReturnWorkspace('1065', 2025), zero), /individual/);
    assert.throws(() => saveSection1231(draft, { losses: zero.map(amount => ({ year: 2020, amount })) }), /Reopen/);
    const duplicate = zero.map(() => ({ year: 2023, amountCents: 0 }));
    const invalid = { ...draft, individual: { ...draft.individual, section1231Losses: duplicate } };
    assert.equal(computeReturnWorkspace(invalid).result, null);
  });

  it('applies the oldest loss first, expires it, and updates only reviewed years while preserving later entries', () => {
    const later = rollForwardWorkspace(prior);
    assert.deepEqual(cents(prior, 'f4797:8', 'f4797:9', 'f4797:12', 'f4797:17'), [60000, 0, 50000, 80000]);
    assert.deepEqual(later.individual.section1231Losses?.[0], { year: 2021, amountCents: 10000 });
    const saved = history(later, ['100', '0', '0', '10', '0']);
    const review = previewOpeningRefresh(revised, saved);
    assert.ok(review.token, review.message);
    assert.match(review.changes.join(' '), /Section 1231 loss from 2021/);
    const token = review.token;
    const updated = applyOpeningRefresh(revised, saved, token);
    assert.deepEqual(updated.individual.section1231Losses?.map(r => r.amountCents), [40000, 0, 0, 1000, 0]);
    assert.equal(previewOpeningRefresh(revised, updated).status, 'current');
    const conflict = history(later, ['300', '0', '0', '10', '0']);
    assert.equal(previewOpeningRefresh(revised, conflict).status, 'blocked');
    assert.throws(() => applyOpeningRefresh(revised, conflict, token));
  });

  it('uses the draft 2026 line numbers and aligns the 2025 comparison by meaning', () => {
    const ws = addDisposition(rollForwardWorkspace(prior), { ...sale, dateSold: '2026-05-01' });
    assert.deepEqual(cents(ws, 'f4797:7', 'f4797:8', 'f4797:9', 'f4797:10', 'f4797:13', 'f4797:14', 'f4797:19', 'f4797:20b'),
      [null, 50000, 10000, 40000, 10000, 30000, 40000, 40000]);
    assert.deepEqual(overview(ws), [40000, 40000, 40000, 40000, 80000]);
    const aligned = alignedTaxPrior({ 'f4797:7': 123, 'f4797:17': 456 }, 2026);
    assert.equal(aligned['f4797:7'], undefined);
    assert.equal(aligned['f4797:8'], 123);
    assert.equal(aligned['f4797:19'], 456);
    for (const form of ['1120-S', '1065'] as const) {
      const entity = addDisposition(emptyReturnWorkspace(form, 2026), { ...sale, dateSold: '2026-05-01' });
      assert.deepEqual(cents(entity, 'f4797:8', 'f4797:19', 'f4797:32', 'f4797:33', 'f4797:34'), [50000, 30000, 80000, 30000, 50000]);
    }
  });
});
