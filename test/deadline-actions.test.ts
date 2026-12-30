/** Synthetic deadline transactions through injected route dependencies. No network or external actions. */
import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDeadlineBoard, createEngagement, type DeadlineEngagement } from '../src/deadlines/index.ts';
import { loadDeadlineEngagements, saveDeadlineEngagements, withDeadlineLock } from '../src/deadlines/store.ts';
import { deadlineRoutes } from '../src/ui/deadline-routes.ts';
import { buildWorkspaceSnapshot } from '../src/ui/workspace-store.ts';

type Data = Record<string, unknown>;
interface Result {
  readonly editor?: string; readonly preview?: string; readonly board?: string;
  readonly missing?: string; readonly review?: string; readonly counts?: { blockers: number };
}
const sample = {
  engagementId: 'annual-1', clientId: 'firm-7', clientName: 'Sample Studio', taxYear: 2025, returnType: '1040',
  signingPartnerId: 'Lead', preparerId: 'Prepare', reviewerId: 'Review', requestedDocuments: ['Statement'],
} as const;
const draft = { estimatedTaxLiabilityDollars: '321.76', paymentsToDateDollars: '100.31' };
const ACTION = 'POST /api/deadlines/action';

function fixture(context: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'tax-synthetic-deadlines-'));
  const path = join(dir, 'deadlines.json');
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  async function request(body: Data, url = ACTION) {
    let output: unknown;
    const routes = new Map(deadlineRoutes({
      readBodyJson: () => Promise.resolve(body),
      sendJson: (_res, _status, data) => { output = data; },
    }));
    const handle = routes.get(url);
    assert.ok(handle, url);
    const req = new IncomingMessage(new Socket());
    try {
      await handle(req, new ServerResponse(req), dir);
    } finally {
      req.socket.destroy();
    }
    return output as Result;
  }
  function read(index = 0) {
    const row = loadDeadlineEngagements(dir)[index];
    assert.ok(row);
    return row;
  }
  const edit = (action: string, fields: Data = {}, index = 0) => request({ ...scope(read(index)), action, ...fields });
  const bytes = () => readFileSync(path);
  return { request, read, edit, bytes, dir, path };
}

function scope(row: DeadlineEngagement) {
  return {
    engagementId: row.engagementId, revision: row.history?.length ?? 0,
    clientId: row.clientId, taxYear: row.taxYear, returnType: row.returnType,
  };
}

describe('Local engagement actions', () => {
  it('starts empty, escapes names, keeps IDs distinct across years, and refuses duplicate and stale writes', async t => {
    const { request, read, edit, bytes, path } = fixture(t);
    const blank = await request({}, 'GET /api/deadlines/board');
    assert.match(blank.board ?? '', /No deadline engagements yet/);
    assert.equal(existsSync(path), false);
    const hostile = { ...sample, clientName: '<img src=x>', requestedDocuments: ['"><svg onload=alert(1)>'] };
    const first = await request({ action: 'create', ...hostile });
    assert.match(first.board ?? '', /&lt;img src=x&gt;/);
    assert.doesNotMatch(JSON.stringify(first), /<img|<svg/);
    const original = read();
    const before = bytes();
    await assert.rejects(request({ action: 'create', ...sample, taxYear: 2026 }), /unique/);
    await assert.rejects(request({ action: 'create', ...sample, engagementId: 'other' }), /already/);
    await assert.rejects(edit('stage', { stage: 'in_prep', taxYear: 2026 }), /year/);
    await assert.rejects(edit('stage', { stage: 'in_prep', clientId: 'other' }), /client/);
    assert.deepEqual(bytes(), before);
    await request({ action: 'create', ...hostile, engagementId: 'annual-2', taxYear: 2026 });
    const saved = await edit('details', { clientName: 'Renamed', signingPartnerId: 'New', preparerId: 'Ed', reviewerId: 'Kim' });
    assert.match(saved.board ?? '', /data-reviewer="Kim"/);
    assert.match(saved.editor ?? '', /value="Ed"/);
    assert.equal(read(1).clientName, hostile.clientName);
    const after = bytes();
    await assert.rejects(request({ ...scope(original), action: 'archive', confirmed: true }), /changed/);
    assert.deepEqual(bytes(), after);
  });

  it('keeps blockers, partner queue and staff filters synchronized when documents reopen', async t => {
    const { request, edit, read, bytes, dir } = fixture(t);
    await request({ action: 'create', ...sample });
    const itemId = read().checklist[0]?.itemId;
    await edit('stage', { stage: 'in_prep' });
    const before = bytes();
    await assert.rejects(edit('stage', { stage: 'partner_review' }), /missing/);
    await assert.rejects(edit('status', { status: 'lost', itemId }));
    await assert.rejects(edit('add-document', { label: 'STATEMENT' }), /Duplicate/);
    assert.deepEqual(bytes(), before);
    await edit('status', { itemId, status: 'received' });
    const queue = await edit('stage', { stage: 'partner_review' });
    assert.match(queue.review ?? '', /Sample Studio/);
    assert.equal(queue.counts?.blockers, 0);
    const needed = await edit('add-document', { label: 'Extra' });
    assert.equal(read().stage, 'missing_docs');
    assert.doesNotMatch(needed.review ?? '', /Sample Studio/);
    assert.match(needed.missing ?? '', /Extra/);
    const extra = read().checklist[1]?.itemId;
    await edit('status', { itemId: extra, status: 'waived' });
    for (const stage of ['in_prep', 'partner_review', 'awaiting_8879', 'ready_to_efile']) await edit('stage', { stage });
    const reopened = await edit('status', { itemId, status: 'missing' });
    assert.equal(reopened.counts?.blockers, 1);
    assert.equal(buildWorkspaceSnapshot(dir).board[0]?.stage, 'missing_docs');
    await assert.rejects(edit('remove-document', { itemId: extra }), /Confirm/);
    await edit('remove-document', { itemId: extra, confirmed: true });
    assert.equal(read().checklist.length, 1);
  });

  it('requires separate evidence for changing a deadline, then retains the recorded date when preparation resumes', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 3, 10, 12).getTime() });
    const { request, read, edit, bytes, dir } = fixture(t);
    await request({ ...sample, action: 'create' });
    const before = bytes();
    const preview = await edit('preview', draft);
    assert.match(preview.preview ?? '', /Form 4868.*221\.45/);
    assert.deepEqual(bytes(), before);
    const saved = await edit('save-draft', draft);
    assert.match(saved.editor ?? '', /Saved draft/);
    const active = () => buildWorkspaceSnapshot(dir).board[0];
    assert.equal(active()?.effectiveDueDate, '2026-04-15');
    assert.equal(active()?.extensionFiled, false);
    const off = bytes();
    await assert.rejects(edit('stage', { stage: 'extended' }), /separate/);
    await assert.rejects(edit('record-extension', { filedOn: '2026-04-01' }), /Confirm/);
    for (const filedOn of ['2026-02-30', '2025-12-31', '2026-04-11']) {
      await assert.rejects(edit('record-extension', { confirmed: true, filedOn }));
    }
    assert.deepEqual(bytes(), off);
    await edit('record-extension', { confirmed: true, filedOn: '2026-04-10' });
    assert.equal(read().stage, 'extended');
    await edit('stage', { stage: 'in_prep' });
    assert.equal(active()?.effectiveDueDate, '2026-10-15');
    assert.equal(read().extensionDraft?.drafts[0]?.paymentDueDate, '2026-04-15');
    await edit('discard-draft', { confirmed: true });
    assert.equal(read().extensionDraft, undefined);
    assert.equal(active()?.extensionFiled, true);
    await edit('undo-extension', { confirmed: true, reason: 'Duplicate report' });
    assert.equal(active()?.effectiveDueDate, '2026-04-15');
    assert.match(read().history?.at(-1)?.detail ?? '', /Duplicate report/);
  });

  it('keeps exact 7004 overpayments and restores archived data under its original key', async t => {
    const { request, read, edit, dir } = fixture(t);
    await request({ ...sample, returnType: '1120-S', action: 'create' });
    assert.equal(read().returnType, '1120S');
    const amounts = { estimatedTaxLiabilityDollars: '45.10', paymentsToDateDollars: '48.80' };
    const saved = await edit('save-draft', amounts);
    assert.match(saved.editor ?? '', /Form 7004.*Overpayment \$3\.70/);
    await edit('archive', { confirmed: true });
    const snap = buildWorkspaceSnapshot(dir);
    assert.equal(snap.board.length, 0);
    assert.equal(snap.missingSummary.totalBlockers, 0);
    assert.match((await request({ action: 'archives' })).editor ?? '', /Sample Studio/);
    await assert.rejects(edit('save-draft', draft), /archived/);
    await edit('restore');
    const reopened = await request({ action: 'open', engagementId: sample.engagementId });
    assert.match(reopened.editor ?? '', /value="45.10"/);
    assert.equal(read().extensionDraft?.drafts[0]?.overpaymentCents, 370);
    await request({ ...sample, engagementId: 'partnership', action: 'create', returnType: '1065' });
    await edit('save-draft', amounts, 1);
    assert.equal(read(1).extensionDraft?.drafts[0]?.form, '7004');
  });

  it('requires explicit state amounts and rejects malformed amounts, invisible characters and forbidden keys', async t => {
    const { request, read, edit, bytes } = fixture(t);
    await request({ ...sample, action: 'create' });
    await edit('save-draft', draft);
    const state = { ...draft, includeLouisiana: true, louisianaReturnType: 'IT-540' };
    const before = bytes();
    await assert.rejects(edit('save-draft', state), /Louisiana estimated tax/);
    for (const value of ['', '$', '-', null, NaN, Infinity, '3.1415', '-1', '1e9', '1\u200c0', '9'.repeat(100000)]) {
      await assert.rejects(edit('save-draft', { ...draft, paymentsToDateDollars: value }));
    }
    await assert.rejects(edit('add-document', { label: 'A\u200dB' }));
    await assert.rejects(edit('archive', { ['__proto__']: {}, confirmed: true }), /forbidden/);
    assert.deepEqual(bytes(), before);
    await edit('save-draft', { ...state, louisianaEstimatedTaxLiabilityDollars: '35', louisianaPaymentsToDateDollars: '1.04' });
    assert.deepEqual(read().extensionDraft?.drafts.map(d => d.balanceDueWithExtensionCents), [22145, 3396]);
    await edit('details', { clientName: 'Corrected' });
    assert.equal(read().extensionDraft?.drafts[1]?.clientName, 'Corrected');
    assert.equal(read().preparerId, sample.preparerId);
    await edit('save-draft', draft);
    assert.equal(read().extensionDraft?.drafts.length, 1);
  });

  it('serializes competing writers, detects damaged draft evidence and refuses to rewrite a corrupt file', async t => {
    const { request, read, edit, bytes, path, dir } = fixture(t);
    await request({ ...sample, action: 'create' });
    const same = { ...scope(read()), action: 'save-draft', ...draft };
    const results = await Promise.allSettled([request(same), request(same)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(read().history?.length, 2);
    const before = bytes();
    assert.throws(() => withDeadlineLock(dir, () => saveDeadlineEngagements(dir, [])), /reserve/);
    assert.deepEqual(bytes(), before);
    const corrupted = before.toString().replace('"balanceDueWithExtensionCents": 22145', '"balanceDueWithExtensionCents": 0');
    writeFileSync(path, corrupted);
    await assert.rejects(request(same), /unchanged/);
    assert.equal(readFileSync(path, 'utf8'), corrupted);
    for (const bad of ['null', 'not json', '[null]', '[{}]', '[{"constructor":1}]']) {
      writeFileSync(path, bad);
      assert.throws(read);
      await assert.rejects(request({ ...sample, action: 'create' }));
      assert.equal(readFileSync(path, 'utf8'), bad);
    }
    writeFileSync(path, before);
    await edit('discard-draft', { confirmed: true });
    assert.equal(read().extensionDraft, undefined);
  });

  it('requires an explicit year, return and checklist on the legacy boundary, with independent preview amounts', async t => {
    const { request, path } = fixture(t);
    const create = 'POST /api/deadlines/engagements';
    const preview = 'POST /api/deadlines/extension-draft';
    for (const change of [
      { taxYear: undefined }, { taxYear: 2025.1 }, { returnType: 'unsupported' },
      { requestedDocuments: false }, { requestedDocuments: ['One', 'one'] }, { clientId: '   ' },
      { requestedDocuments: Array(201).fill('Excess') },
    ]) await assert.rejects(request({ ...sample, ...change }, create));
    await assert.rejects(request({ ...sample, ...draft, includeLouisiana: true }, preview));
    await assert.rejects(request({ ...sample, ...draft, includeLouisiana: 'true' }, preview));
    await assert.rejects(request({ ...sample, ...draft, includeLouisiana: true, returnType: '1065' }, preview));
    assert.match(JSON.stringify(await request({ ...sample, ...draft }, preview)), /"balanceDueWithExtensionCents":22145/);
    assert.equal(existsSync(path), false);
    await request({ ...sample, requestedDocuments: [] }, create);
    await assert.rejects(request(sample, create), /unique/);
  });

  it('keeps an existing filing locked until a separate historical correction is confirmed', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 5, 5, 12).getTime() });
    const { request, read, edit, bytes } = fixture(t);
    await request({ action: 'create', ...sample, requestedDocuments: [] });
    await assert.rejects(edit('reopen', { confirmed: true, reason: 'Test' }));
    await assert.rejects(edit('undo-extension', { confirmed: true, reason: 'Test' }));
    await assert.rejects(edit('discard-draft', { confirmed: true }));
    await assert.rejects(edit('status', { itemId: 'x', status: 'missing' }));
    await assert.rejects(edit('not-a-command'));
    await assert.rejects(request({ action: 'open', engagementId: 'absent' }));
    for (const stage of ['in_prep', 'partner_review', 'ready_to_efile']) await edit('stage', { stage });
    await assert.rejects(edit('stage', { stage: 'filed' }));
    await edit('record-return', { confirmed: true, filedOn: '2026-03-31' });
    assert.equal(read().stage, 'filed');
    const filed = bytes();
    await assert.rejects(edit('details', { clientName: 'Different' }), /Reopen/);
    await assert.rejects(edit('reopen', { confirmed: true, reason: '' }));
    assert.deepEqual(bytes(), filed);
    await edit('reopen', { confirmed: true, reason: 'Recorded on another entity' });
    assert.equal(read().stage, 'in_prep');
    await edit('record-extension', { confirmed: true, filedOn: '2026-04-01' });
    await assert.rejects(edit('record-extension', { confirmed: true, filedOn: '2026-04-02' }));
    await edit('undo-extension', { confirmed: true, reason: 'Duplicate' });
    assert.equal(read().stage, 'in_prep');
  });

  it('keeps bad saved rows out of the active queue and excludes a linked board file', t => {
    const { dir, path } = fixture(t);
    const valid = createEngagement(sample);
    const doc = valid.checklist[0];
    const event = { at: '2026-04-01T00:00:00Z', event: 'create', detail: 'Example' };
    for (const corrupt of [
      { archived: 'false' }, { extensionFiled: 1 }, { extensionRecordedOn: '2026-03-03' },
      { stage: 'extended' }, { stage: 'bogus' }, { checklist: [doc, doc] }, { checklist: [null] },
      { checklist: [{ ...doc, status: 'lost' }] }, { checklist: {} }, { checklist: Array(201).fill(doc) },
      { history: [null] }, { history: [{ ...event, at: 'bad' }] }, { history: [{ ...event, event: 1 }] },
      { history: [{ ...event, detail: null }] }, { extensionDraft: null }, { extensionDraft: { drafts: [] } },
    ]) {
      const row = { ...valid, ...corrupt } as DeadlineEngagement;
      assert.throws(() => saveDeadlineEngagements(dir, [row]));
      assert.equal(existsSync(path), false);
    }
    const location = join(dir, 'isolated');
    mkdirSync(location);
    symlinkSync(location, path, 'junction');
    assert.throws(() => loadDeadlineEngagements(dir), /symbolic link/);
    assert.throws(() => saveDeadlineEngagements(dir, [valid]), /symbolic link/);
  });

  it('preserves legacy rows, defers an old review with blockers, and keeps large boards scoped', t => {
    const { dir, bytes } = fixture(t);
    const base = { ...createEngagement(sample), stage: 'partner_review' as const };
    const rows = Array.from({ length: 2500 }, (_, i) => ({ ...base, engagementId: 'r-' + String(i), clientId: 'c-' + String(i) }));
    saveDeadlineEngagements(dir, rows);
    const before = bytes();
    const board = buildDeadlineBoard(loadDeadlineEngagements(dir), '2026-04-01');
    assert.equal(board.length, 2500);
    assert.ok(board.every(row => row.stage === 'missing_docs' && row.blockerCount === 1));
    assert.deepEqual(before, bytes());
    assert.throws(() => saveDeadlineEngagements(dir, [...rows, base, base]), /Duplicate/);
    assert.deepEqual(before, bytes());
  });
});
