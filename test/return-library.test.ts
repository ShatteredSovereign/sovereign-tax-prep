import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { changeReturnYear, loadReturnWorkspace, openSavedYear, reopenReturn,
  saveReturnWorkspace, startSavedReturn } from '../src/return-workspace/store.ts';
import { loadGovernmentFormState, saveGovernmentFormState } from '../src/workpapers/store.ts';
import { applyPersistedWorkstationState, workpaperOverrideKey } from '../src/workpapers/apply-state.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOpeningLot, addW2 } from '../src/return-workspace/actions.ts';

describe('local return library', () => {
  it('can correct a single W-2 without duplicating wages or overwriting another employer', () => {
    const start = emptyReturnWorkspace('1040', 2025);
    const line = { employerName: 'Example', wages: '41500', federalWithheld: '5000' };
    const one = addW2(start, line);
    const two = addW2(one, { ...line, employerName: 'Example 2' });
    const revised = addW2(two, { ...line, wages: '41700', editIndex: '0' });
    assert.deepEqual(revised.individual.w2s.map(row => row.wagesCents), [4170000, 4150000]);
    assert.throws(() => addW2(start, { ...line, editIndex: '0' }), /Choose/);
    assert.throws(() => addW2(two, { ...line, editIndex: '-1' }), /Choose/);
  });

  it('rejects invalid opening lots and preserves stable IDs when correcting a saved entry', () => {
    const start = emptyReturnWorkspace('1040', 2025);
    const line = { accountId: 'Wallet', symbol: 'XYZ', quantity: '2', dateAcquired: '2023-01-01', cost: '3.24' };
    const first = addOpeningLot(start, line);
    const id = first.lots[0]!.lotId;
    const fixed = addOpeningLot(first, { ...line, cost: '4.24', editLot: id });
    assert.deepEqual(fixed.lots.map(r => [r.lotId, r.costCents]), [[id, 424]]);
    const next = addOpeningLot({ ...first, lots: [{ ...first.lots[0]!, lotId: 'lot-2' }] }, { ...line, allowDuplicate: true });
    assert.deepEqual(next.lots.map(lot => lot.lotId), ['lot-2', 'lot-3']);
    for (const bad of [{ symbol: '' }, { accountId: '' }, { dateAcquired: '2026-01-01' }, { dateAcquired: '2023-02-29' },
      { cost: '-1' }, { quantity: '-1' }, { quantity: '0' }, { editLot: 'lot-4' }]) {
      assert.throws(() => addOpeningLot(first, { ...line, ...bad }));
    }
    const other = { ...first, lots: [{ ...first.lots[0]!, lotId: 'stake-lot-1' }] };
    assert.throws(() => addOpeningLot(other, { ...line, editLot: 'stake-lot-1' }), /manual/);
  });

  it('round trips two engagements with the same form and years, without losing earlier amounts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'return-shelf-'));
    try {
      const blank = emptyReturnWorkspace('1040', 2025);
      const one = addW2(startSavedReturn(dir, blank, 'First'), {
        employerName: 'Example', wages: '31000', federalWithheld: '4400',
      });
      const later = changeReturnYear(dir, one, emptyReturnWorkspace('1040', 2026));
      saveReturnWorkspace(dir, later);
      const two = startSavedReturn(dir, blank, 'Second');
      assert.equal(two.otherReturns?.[0]?.label, 'First');
      assert.equal(two.otherReturns?.[0]?.taxYear, 2026);
      assert.equal(two.savedYears, undefined);
      saveReturnWorkspace(dir, two);
      assert.throws(() => reopenReturn(dir, two, '../unrelated'), /Choose a saved return/);
      assert.throws(() => openSavedYear(dir, two, 2026), /no saved copy/);
      assert.equal(loadReturnWorkspace(dir)?.returnId, two.returnId);
      const restored = reopenReturn(dir, two, one.returnId!);
      const firstYear = openSavedYear(dir, restored, 2025);
      assert.equal(firstYear.individual.w2s[0]?.federalWithheldCents, 440000);
      assert.equal(firstYear.returnLabel, 'First');
      assert.deepEqual(firstYear.otherReturns?.map((r) => r.label), ['Second']);
      const again = reopenReturn(dir, firstYear, two.returnId!);
      assert.equal(again.individual.w2s.length, 0);
      assert.equal(again.otherReturns?.length, 1);
      assert.equal(again.otherReturns?.[0]?.taxYear, 2025);
      assert.throws(() => reopenReturn(dir, again, firstYear.returnId!.replace(/.$/, 'z')), /Choose/);
      const bad = { ...again, otherReturns: [{ ...again.otherReturns[0], form: '1065' as const }] };
      assert.throws(() => reopenReturn(dir, bad, firstYear.returnId!), /does not match/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('isolates review state by owner, return and year, including the demo and legacy drafts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paper-shelf-'));
    try {
      const blank = emptyReturnWorkspace('1065', 2025);
      saveReturnWorkspace(dir, blank);
      const current = startSavedReturn(dir, blank);
      assert.equal(current.otherReturns?.[0]?.label, 'Untitled return');
      const state = { ...loadGovernmentFormState(dir, current), rowOverrides: { test: 7 } };
      saveGovernmentFormState(dir, state, current);
      assert.deepEqual(loadGovernmentFormState(dir, current).rowOverrides, { test: 7 });
      assert.deepEqual(loadGovernmentFormState(dir).rowOverrides, {});
      assert.deepEqual(loadGovernmentFormState(dir, blank).rowOverrides, {});
      assert.deepEqual(loadGovernmentFormState(dir, { ...current, taxYear: 2026 }).rowOverrides, {});
      const owner = { ...current, business: { ...current.business, selectedOwner: 1 } };
      assert.deepEqual(loadGovernmentFormState(dir, owner).rowOverrides, {});
      assert.throws(() => saveGovernmentFormState(dir, state, { ...current, returnId: '../escape' }), /Invalid return/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('keeps a proposed workpaper change out of computed amounts until source data changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paper-proposal-'));
    try {
      const ws = addW2(emptyReturnWorkspace('1040', 2025), { employerName: 'Sample', wages: '34000', federalWithheld: '0' });
      const source = buildLiveGovernmentFormWorkstation(ws);
      const box = source.boxes.find((b) => b.boxId === '1040:1z')!;
      const wp = source.workpapers.find((p) => p.workpaperId === box.drillDown.workpaperId)!;
      const key = workpaperOverrideKey(wp.workpaperId, wp.rows[0]!.rowId);
      const state = { ...loadGovernmentFormState(dir, ws), rowOverrides: { [key]: 2000 } };
      const reviewed = applyPersistedWorkstationState(source, state);
      const line = reviewed.boxes.find((b) => b.boxId === box.boxId)!;
      assert.equal(line.columns.finalCents, 3400000);
      assert.equal(line.reviewBadge, true);
      assert.equal(reviewed.workpapers.find((p) => p.workpaperId === wp.workpaperId)?.rows[0]?.columns.finalCents, 2000);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
