/**
 * Synthetic live workpaper checks for return comparisons and legacy review continuity.
 */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addW2 } from '../src/return-workspace/actions.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { changeReturnYear, loadReturnWorkspace, openSavedYear, reopenReturn,
  saveReturnWorkspace, startSavedReturn } from '../src/return-workspace/store.ts';
import { applyPersistedWorkstationState, workpaperOverrideKey } from '../src/workpapers/apply-state.ts';
import { loadGovernmentFormState, saveGovernmentFormState } from '../src/workpapers/store.ts';
import { exportWorkpapersToXlsx } from '../src/workpapers/xlsx-export.ts';
import { readXlsxArchiveEntries } from '../src/worksheets/xlsx-export.ts';

function tempFolder(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'review-continuity-'));
  try { run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

function wageLine(dir: string) {
  const ws = addW2(emptyReturnWorkspace('1040', 2025), { employerName: 'Sample', wages: '34000', federalWithheld: '0' });
  const source = buildLiveGovernmentFormWorkstation(ws);
  const box = source.boxes.find((b) => b.boxId === '1040:1z')!;
  const paper = source.workpapers.find((p) => p.workpaperId === box.drillDown.workpaperId)!;
  const rowId = paper.rows[0]!.rowId;
  const key = workpaperOverrideKey(paper.workpaperId, rowId);
  const state = { ...loadGovernmentFormState(dir, ws), rowOverrides: { [key]: 0 } };
  return { ws, sheet: { ...source, boxes: [box], workpapers: [paper] }, state, rowId };
}

describe('live workpaper export', () => {
  it('keeps a zero proposal separate from the source amount and labels both sheets', () => tempFolder((dir) => {
    const { ws, sheet, state } = wageLine(dir);
    const projected = applyPersistedWorkstationState(sheet, state);
    const workbook = readXlsxArchiveEntries(exportWorkpapersToXlsx(projected, ws));
    const audit = workbook.get('xl/worksheets/sheet1.xml')!;
    const line = workbook.get('xl/worksheets/sheet2.xml')!;
    for (const xml of [audit, line]) {
      assert.ok(xml.includes('Form 1040 · 2025'));
      assert.ok(xml.includes('<t>Proposed</t>'));
      assert.ok(!xml.includes('<t>Final</t>'));
    }
    assert.ok(line.includes('<t>Return</t>'));
    assert.ok(line.includes('<c r="D3"><v>0.00</v>'));
    assert.ok(line.includes('<c r="E3"><f>IF(ISNUMBER(D3),D3,C3)-C3</f><v>-34000.00</v>'));
    assert.ok(line.includes('<c r="F4"><f>C4+E4</f><v>0.00</v>'));
    assert.ok(line.includes('<c r="G4"><v>34000.00</v>'));
    assert.ok(line.includes('<c r="H4"><f>F4-G4</f><v>-34000.00</v>'));
  }));

  for (const action of ['archivedRowIds', 'deletedRowIds'] as const) {
    it('avoids circular totals after removing the only row via ' + action, () => tempFolder((dir) => {
      const { sheet, state, rowId } = wageLine(dir);
      const projected = applyPersistedWorkstationState(sheet, { ...state, [action]: [rowId] });
      const workbook = readXlsxArchiveEntries(exportWorkpapersToXlsx(projected));
      const line = workbook.get('xl/worksheets/sheet2.xml')!;
      assert.ok(line.includes('Form 1040 · 2025'));
      assert.ok(!line.includes('SUM('));
      assert.ok(line.includes('<c r="C3"><v>0.00</v>'));
      assert.ok(line.includes('<c r="E3"><v>0.00</v>'));
      assert.ok(line.includes('<c r="F3"><f>C3+E3</f><v>0.00</v>'));
      assert.ok(line.includes('<c r="G3"><v>34000.00</v>'));
      assert.ok(line.includes('<c r="H3"><f>F3-G3</f><v>-34000.00</v>'));
    }));
  }

  it('does not infer a zero amount for a missing form line', () => tempFolder((dir) => {
    const { ws, sheet } = wageLine(dir);
    const workbook = readXlsxArchiveEntries(exportWorkpapersToXlsx({ ...sheet, boxes: [] }, ws));
    const line = workbook.get('xl/worksheets/sheet2.xml')!;
    assert.ok(line.includes('<t>Unavailable</t>'));
    assert.ok(!line.includes('F4-G4'));
    assert.ok(line.includes('<c r="F4"><f>C4+E4</f><v>34000.00</v>'));
  }));
});

function originalDraft(dir: string) {
  const prior = emptyReturnWorkspace('1065', 2025);
  const otherOwner = { ...prior, business: { ...prior.business, selectedOwner: 1 } };
  const review = {
    ...loadGovernmentFormState(dir, prior), rowOverrides: { rent: 1100 }, archivedRowIds: ['old'], deletedRowIds: ['unused'],
    addedRows: [{ workpaperId: 'line1', rowId: 'rent', label: 'Rent' }],
    audit: [{ eventId: 'event', workpaperId: 'line1', rowId: 'rent', action: 'add' as const, actor: 'Sample',
      seat: 'staff' as const, timestamp: '2026-01-01T00:00:00Z', detail: 'Added rent' }],
  };
  saveGovernmentFormState(dir, review, prior);
  saveGovernmentFormState(dir, { ...review, rowOverrides: { rent: 2200 } }, otherOwner);
  saveGovernmentFormState(dir, { ...review, rowOverrides: { rent: 3300 } }, { ...prior, taxYear: 2024 });
  saveGovernmentFormState(dir, { ...review, rowOverrides: { example: 75 } });
  const later = changeReturnYear(dir, prior, emptyReturnWorkspace('1065', 2026));
  saveGovernmentFormState(dir, { ...review, rowOverrides: { rent: 4400 } }, later);
  saveReturnWorkspace(dir, later);
  return { prior, review };
}

describe('first archive of a draft without a client ID', () => {
  it('retains owner reviews only for linked years and keeps subsequent changes separate', () => tempFolder((dir) => {
    const { prior, review } = originalDraft(dir);
    const second = startSavedReturn(dir, prior, 'Second');
    const id = second.otherReturns![0]!.id;
    assert.deepEqual(loadGovernmentFormState(dir, second).rowOverrides, {});
    assert.deepEqual(loadGovernmentFormState(dir, loadReturnWorkspace(dir)).rowOverrides, { rent: 4400 });
    const secondReview = { ...review, rowOverrides: { second: 95 } };
    saveGovernmentFormState(dir, secondReview, second);
    saveReturnWorkspace(dir, second);
    const original = reopenReturn(dir, loadReturnWorkspace(dir)!, id);
    assert.deepEqual(loadGovernmentFormState(dir, original).rowOverrides, { rent: 4400 });
    assert.deepEqual(loadGovernmentFormState(dir, { ...original, taxYear: 2024 }).rowOverrides, {});
    const restored = openSavedYear(dir, original, 2025);
    assert.deepEqual(loadGovernmentFormState(dir, restored), review);
    const owner = { ...restored, business: { ...restored.business, selectedOwner: 1 } };
    assert.deepEqual(loadGovernmentFormState(dir, owner).rowOverrides, { rent: 2200 });
    const changed = { ...review, rowOverrides: { rent: 0 } };
    saveGovernmentFormState(dir, changed, restored);
    const other = reopenReturn(dir, restored, second.returnId!);
    assert.deepEqual(loadGovernmentFormState(dir, other), secondReview);
    const back = reopenReturn(dir, other, id);
    assert.deepEqual(loadGovernmentFormState(dir, back), changed);
    assert.deepEqual(loadGovernmentFormState(dir, openSavedYear(dir, back, 2026)).rowOverrides, { rent: 4400 });
    assert.deepEqual(loadGovernmentFormState(dir).rowOverrides, { example: 75 });
  }));
});
