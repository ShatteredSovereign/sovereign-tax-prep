/** Synthetic live-return edits, stale windows, scope keys and workbook formulas. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { addOwner, addW2, emptyReturnWorkspace, saveScheduleL } from '../src/return-workspace/actions.ts';
import { workspaceToBusinessInput } from '../src/return-workspace/business-input.ts';
import {
  changeReturnYear, loadReturnWorkspace, openSavedYear, reopenReturn, returnContext, saveReturnWorkspace, startSavedReturn,
} from '../src/return-workspace/store.ts';
import { startLocalUiServer } from '../src/ui/server.ts';
import { loadGovernmentFormState, saveGovernmentFormState } from '../src/workpapers/store.ts';
import type { GovernmentFormWorkstation } from '../src/workpapers/types.ts';
import { readXlsxArchiveEntries } from '../src/worksheets/xlsx-export.ts';

let dir: string;
let server: Awaited<ReturnType<typeof startLocalUiServer>>;
const wages = 'wp:1040:1a';
const withholding = 'wp:1040:25a';
const single = { employerName: 'North', wages: '50000', federalWithheld: '4000' };
const other = { employerName: 'South', wages: '10000', federalWithheld: '600' };
const client = addW2(addW2(emptyReturnWorkspace('1040', 2025), single), other);
const manual = { action: 'add', label: 'Correction', entryDate: '2025-05-14' };

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'stax-review-rows-'));
  saveReturnWorkspace(dir, startSavedReturn(dir, client, 'Primary'));
  server = await startLocalUiServer({ dataDir: dir, port: 0 });
});
afterEach(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

function post(path: string, body: object) {
  const context = returnContext(loadReturnWorkspace(dir));
  return fetch(server.url + '/api/govform/' + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context, ...body }),
  });
}

async function read(path = 'workstation', body: object = {}) {
  const response = await post(path, body);
  const data = await response.json() as GovernmentFormWorkstation & { error?: string };
  assert.equal(response.status, 200, data.error);
  return data;
}

function paper(ws: GovernmentFormWorkstation, id = wages) {
  const match = ws.workpapers.find(w => w.workpaperId === id);
  assert.ok(match?.revision);
  return match;
}

function target(ws: GovernmentFormWorkstation, id = wages) {
  const { workpaperId, revision, formId, line } = paper(ws, id);
  return { workpaperId, revision, formId, line };
}

describe('Government Form selected row and scope', () => {
  it('creates distinct dated rows, proposes signed dollars, preserves the return and clears a proposal explicitly', async () => {
    const initial = await read();
    const added = await read('row', { ...target(initial), ...manual });
    const row = paper(added).rows.at(-1)!;
    assert.equal(row.entryDate, manual.entryDate);
    assert.equal(row.origin, 'manual');
    assert.match(row.rowId, /^manual-/);
    const second = await read('row', { ...target(added), ...manual, entryDate: '2025-05-15' });
    assert.equal(paper(second).rows.length, 4);
    assert.notEqual(paper(second).rows.at(-1)!.rowId, row.rowId);
    const memo = { rowId: row.rowId, reasonMemo: 'Reconciliation' };
    const proposed = await read('override', { ...target(second), ...memo, overrideDollars: '-$1,000.25' });
    assert.equal(paper(proposed).totals.finalCents, 5_899_975);
    assert.equal(proposed.boxes.find(b => b.boxId === '1040:1a')?.columns.finalCents, 6_000_000);
    assert.equal(proposed.reviewQueue.length, 1);
    const workbook = readXlsxArchiveEntries(new Uint8Array(await (await post('export-xlsx', {})).arrayBuffer()));
    const xml = [...workbook.values()].find(text => text.includes('2025-05-14 · Correction') && text.includes('IF(ISNUMBER(D5)'));
    assert.ok(xml);
    assert.match(xml, /SUM\(C3:C6\).*SUM\(E3:E6\).*C7\+E7.*60000\.00.*F7-G7/);
    const history = [...workbook.values()].find(text => text.includes('Workpaper history') && text.includes('Timestamp'));
    assert.match(history ?? '', /add.*2025-05-14 · Correction.*override.*\$0\.00 → -\$1,000\.25/);
    const cleared = await read('override', { ...target(proposed), ...memo, clearOverride: true });
    assert.equal(paper(cleared).rows.find(r => r.rowId === row.rowId)?.columns.overrideCents, null);
    assert.equal(cleared.reviewQueue.length, 0);
    assert.equal(cleared.adjustments.length, 2);
    assert.deepEqual(cleared.audit.map(e => e.action), ['add', 'add', 'override', 'override']);
  });

  it('targets South wages only, preserving the same document’s withholding and deactivating completed reviews', async () => {
    const initial = await read();
    const amount = { rowId: 'w2-1', overrideDollars: '0', reasonMemo: 'Check South' };
    const zero = await read('override', { ...target(initial), ...amount });
    assert.deepEqual(paper(zero).rows.map(r => r.columns.overrideCents), [null, 0]);
    const archived = await read('row', { ...target(zero), action: 'archive', rowId: 'w2-1' });
    assert.equal(paper(archived).totals.autoFlowCents, 5_000_000);
    assert.deepEqual(paper(archived).rows.map(r => r.status), ['active', 'archived']);
    assert.equal(archived.reviewQueue.length, 0);
    const removed = await read('row', { ...target(archived), action: 'delete', rowId: 'w2-0' });
    assert.equal(paper(removed).totals.finalCents, 0);
    const workbook = readXlsxArchiveEntries(new Uint8Array(await (await post('export-xlsx', {})).arrayBuffer()));
    assert.ok([...workbook.values()].some(text => /Workpaper history.*archive.*South.*delete.*North/.test(text)));
    const reopened = await read();
    assert.equal(paper(reopened, withholding).totals.finalCents, 460_000);
    assert.deepEqual(paper(reopened, withholding).rows.map(r => r.status), ['active', 'active']);
    const restored = await read('row', { ...target(reopened), ...manual });
    assert.equal(paper(restored).rows.at(-1)?.status, 'active');
    assert.match(restored.audit[1]!.detail, /South/);
    assert.equal((await post('override', { ...target(restored), ...amount })).status, 400);
  });

  it('rejects missing, duplicate, mismatched, stale and invalid edits before recording a change', async () => {
    const before = await read();
    const request = { ...target(before), ...manual };
    const added = await read('row', request);
    const rowId = paper(added).rows.at(-1)!.rowId;
    const valid = { ...request, ...target(added) };
    for (const patch of [
      {}, { label: ' CORRE\u200bCTION ' }, { label: '' }, { label: false }, { label: 'x'.repeat(121) },
      { rowId, label: 'different' }, { rowId: 'w2-0' }, { entryDate: '2024-05-14' }, { entryDate: '2025-02-29' },
      { workpaperId: 'absent' }, { revision: undefined }, { line: '25a' }, { formId: 'schA' },
      { action: 'archive', rowId: 'missing' }, { action: 'delete', rowId },
    ]) assert.equal((await post('row', { ...valid, ...patch })).status, 400);
    const override = { ...target(added), rowId, reasonMemo: 'Change' };
    for (const overrideDollars of [undefined, '', '$', '-', '1.001', '3\u200b00', '1e3', '0x0', 'NaN', {}]) {
      assert.equal((await post('override', { ...override, overrideDollars })).status, 400);
    }
    assert.equal((await post('override', { ...override, clearOverride: true })).status, 400);
    assert.equal((await post('row', { ...request, label: 'Stale' })).status, 400);
    assert.deepEqual((await read()).audit, added.audit);
  });

  it('rejects a stale editor after a source correction and allows one of two simultaneous saves', async () => {
    const old = await read();
    saveReturnWorkspace(dir, addW2(loadReturnWorkspace(dir)!, { ...other, editIndex: '1', wages: '9900' }));
    assert.equal((await post('row', { ...target(old), ...manual })).status, 400);
    const fresh = await read();
    const request = { ...target(fresh), ...manual };
    const replies = await Promise.all([post('row', request), post('row', request)]);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 400]);
    assert.equal((await read()).audit.length, 1);
  });

  it('retires a proposal after correction and keeps the prior values only in history', async () => {
    const initial = loadReturnWorkspace(dir)!;
    const edit = { rowId: 'w2-0', overrideDollars: '51000', reasonMemo: 'Review wages' };
    const first = await read('override', { ...target(await read()), ...edit });
    const revised = await read('override', { ...target(first), ...edit, overrideDollars: '52000' });
    assert.equal(revised.reviewQueue[0]?.originalCents, 5_000_000);
    assert.equal(revised.reviewQueue[0]?.deltaCents, 200_000);
    assert.equal(revised.adjustments[1]?.originalCents, 5_100_000);
    const corrected = addW2(initial, { ...single, editIndex: '0', wages: '52000' });
    saveReturnWorkspace(dir, corrected);
    const current = await read();
    assert.equal(paper(current).rows[0]?.columns.overrideCents, null);
    assert.equal(current.reviewQueue.length, 0);
    assert.equal(current.audit.at(-1)?.action, 'expired');
    assert.deepEqual(current.adjustments, revised.adjustments);
    assert.deepEqual(loadGovernmentFormState(dir, corrected).rowOverrides, {});
    saveReturnWorkspace(dir, initial);
    const restored = await read();
    assert.equal(paper(restored).totals.finalCents, 6_000_000);
    assert.deepEqual(restored.audit, current.audit);
    const changed = await read('override', { ...target(restored), ...edit });
    assert.equal(changed.reviewQueue.length, 1);
    assert.equal(changed.audit.at(-1)?.action, 'override');
  });

  for (const action of ['archive', 'delete']) {
    it('isolates a replacement payer from old proposals and ' + action + ' decisions with identical amounts', async () => {
      const initial = loadReturnWorkspace(dir)!;
      const edit = { rowId: 'w2-0', overrideDollars: '0', reasonMemo: 'Review payer' };
      const proposed = await read('override', { ...target(await read()), ...edit });
      const removed = await read('row', { ...target(proposed, withholding), action, rowId: edit.rowId });
      const otherRow = await read('override', { ...target(removed), ...edit, rowId: 'w2-1' });
      saveReturnWorkspace(dir, addW2(initial, { ...single, editIndex: '0', employerName: 'Different' }));
      await post('export-xlsx', {});
      const actual = await read();
      assert.equal(paper(actual, withholding).rows[0]?.status, 'active');
      assert.equal(paper(actual).rows[0]?.columns.overrideCents, null);
      assert.equal(paper(actual).rows[1]?.columns.overrideCents, 0);
      assert.deepEqual(actual.reviewQueue.map(adj => adj.rowId), ['w2-1']);
      assert.equal(actual.audit.length, otherRow.audit.length + 2);
      assert.equal((await post('override', { ...target(otherRow), ...edit })).status, 400);
    });
  }

  it('isolates a replacement owner and the original archived client without changing the tax packet', async () => {
    const blank = emptyReturnWorkspace('1065', 2025);
    const input = { name: 'First', ownershipPercent: '100', outsideBasis: '100' };
    const first = addOwner(blank, input);
    const id = 'wp:f1065K1:1';
    saveReturnWorkspace(dir, first);
    const source = await read();
    const change = { rowId: paper(source, id).rows[0]!.rowId, overrideDollars: '20', reasonMemo: 'First memo' };
    const saved = await read('override', { ...target(source, id), ...change });
    const revised = addOwner(first, { ...input, index: '0', outsideBasis: '110' });
    assert.equal(returnContext(revised), returnContext(first));
    assert.deepEqual(loadGovernmentFormState(dir, revised).audit, saved.audit);
    const second = startSavedReturn(dir, blank);
    const original = reopenReturn(dir, second, second.otherReturns![0]!.id);
    assert.deepEqual(loadGovernmentFormState(dir, original).audit, saved.audit);
    const replacement = addOwner(original, { ...input, index: '0', name: 'Second' });
    saveReturnWorkspace(dir, replacement);
    const fresh = await read();
    assert.notEqual(returnContext(replacement), returnContext(original));
    assert.notEqual(target(fresh, id).revision, target(source, id).revision);
    assert.equal((await post('row', { ...target(fresh, id), ...manual, context: returnContext(original) })).status, 400);
    assert.doesNotMatch(JSON.stringify(fresh), /First memo/);
    assert.equal(paper(fresh, id).totals.overrideCents, 0);
    const again = addOwner(replacement, { ...input, index: '0' });
    assert.deepEqual(loadGovernmentFormState(dir, again).audit, []);
    assert.deepEqual(workspaceToBusinessInput(again), workspaceToBusinessInput(first));
    const workbook = readXlsxArchiveEntries(new Uint8Array(await (await post('export-xlsx', {})).arrayBuffer()));
    const text = [...workbook.values()].join('');
    assert.doesNotMatch(text, /First memo/);
    assert.ok(!text.includes(replacement.business.ownerReviewIds![0]!));
  });

  it('keeps old bare archive IDs on their audited line and does not guess for an ambiguous unaudited entry', async () => {
    const live = loadReturnWorkspace(dir)!;
    const original = await read();
    const saved = await read('row', { ...target(original), action: 'archive', rowId: 'w2-0' });
    const state = loadGovernmentFormState(dir, live);
    saveGovernmentFormState(dir, { ...state, archivedRowIds: ['w2-0'], deletedRowIds: ['w2-1'] }, live);
    const loaded = await read();
    assert.deepEqual(paper(loaded).rows.map(r => r.status), ['archived', 'active']);
    assert.deepEqual(paper(loaded, withholding).rows.map(r => r.status), ['active', 'active']);
    assert.deepEqual(loaded.audit, saved.audit);
  });

  it('does not replay an old decision after a rapid reversal between loads or disturb unchanged withholding', async () => {
    const first = loadReturnWorkspace(dir)!;
    const edit = { rowId: 'w2-0', overrideDollars: '500', reasonMemo: 'Check' };
    const wagesOnly = await read('override', { ...target(await read()), ...edit });
    const both = await read('override', { ...target(wagesOnly, withholding), ...edit });
    const corrected = addW2(first, { ...single, editIndex: '0', wages: '35000' });
    saveReturnWorkspace(dir, corrected);
    saveReturnWorkspace(dir, addW2(corrected, { ...single, editIndex: '0' }));
    const resolved = await read();
    assert.equal(paper(resolved).rows[0]?.columns.overrideCents, null);
    assert.equal(paper(resolved, withholding).rows[0]?.columns.overrideCents, 50000);
    assert.deepEqual(resolved.reviewQueue.map(candidate => candidate.line), ['25a']);
    assert.equal((await post('override', { ...target(both), ...edit })).status, 400);
  });

  it('does not infer an automatic row identity from historical index-only entries', async () => {
    const ws = loadReturnWorkspace(dir)!;
    const state = loadGovernmentFormState(dir, ws);
    saveGovernmentFormState(dir, { ...state, rowOverrides: { [wages + '::w2-0']: 100 },
      deletedRowIds: [withholding + '::w2-1'] }, ws);
    const current = await read();
    assert.equal(paper(current).totals.finalCents, 6_000_000);
    assert.equal(paper(current, withholding).totals.finalCents, 460_000);
    assert.deepEqual(current.audit.map(event => event.action), ['expired', 'expired']);
    assert.deepEqual((await read()).audit, current.audit);
  });

  it('keeps Schedule L opening cash distinct from the comparison year in workpapers and exports', async () => {
    const previous = saveScheduleL(emptyReturnWorkspace('1120-S', 2025), 'ending', { cash: '120', capitalStock: '120' });
    const opened = saveScheduleL(emptyReturnWorkspace('1120-S', 2026), 'beginning', { cash: '135', capitalStock: '135' });
    const ending = saveScheduleL(opened, 'ending', { cash: '300', capitalStock: '300' });
    const id = 'wp:f1120sL:1';
    saveReturnWorkspace(dir, ending);
    const unmatched = await read();
    assert.equal(paper(unmatched, id).rows[0]?.columns.pyCents, null);
    saveReturnWorkspace(dir, changeReturnYear(dir, previous, ending));
    const scoped = await read();
    assert.equal(scoped.boxes.find(b => b.boxId === 'f1120sL:1')?.columns.pyCents, 13500);
    assert.equal(paper(scoped, id).totals.pyCents, 12000);
    assert.equal(paper(scoped, id).totals.finalCents, 30000);
    const workbook = readXlsxArchiveEntries(new Uint8Array(await (await post('export-xlsx', {})).arrayBuffer()));
    const line = [...workbook.values()].find(text => text.includes('f1120sL Line 1 —'));
    assert.match(line ?? '', /B4.*120\.00.*SUM\(B3:B4\)/);
    assert.doesNotMatch(line ?? '', /135\.00/);
  });

  it('uses linked prior source amounts only and isolates corrections by client and year', async () => {
    const first = loadReturnWorkspace(dir)!;
    const source = await read();
    const old = await read('override', { ...target(source), rowId: 'w2-0', overrideDollars: '500', reasonMemo: 'Proposed' });
    const next = changeReturnYear(dir, first, addW2(addW2(emptyReturnWorkspace('1040', 2026), other), single));
    saveReturnWorkspace(dir, next);
    const linked = await read();
    assert.deepEqual(paper(linked).rows.filter(r => r.origin === 'prior_year').map(r => r.columns.pyCents), [5_000_000, 1_000_000]);
    assert.deepEqual(paper(linked).rows.slice(0, 2).map(r => r.columns.pyCents), [null, null]);
    assert.equal(paper(linked).totals.finalCents, 6_000_000);
    assert.equal(linked.audit.length, 0);
    const prior = paper(linked).rows.at(-1)!;
    assert.equal(prior.source, null);
    assert.equal((await post('row', { ...target(linked), action: 'archive', rowId: prior.rowId })).status, 400);
    assert.equal((await post('row', { ...target(old), ...manual, context: returnContext(first) })).status, 400);
    const another = startSavedReturn(dir, client, 'Secondary');
    saveReturnWorkspace(dir, another);
    assert.equal(paper(await read()).rows.length, 2);
    assert.equal((await post('row', { ...target(old), ...manual, context: returnContext(first) })).status, 400);
    const restored = reopenReturn(dir, another, first.returnId!);
    saveReturnWorkspace(dir, openSavedYear(dir, restored, 2025));
    assert.deepEqual((await read()).audit, old.audit);
  });
});
