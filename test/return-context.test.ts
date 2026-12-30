import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { returnContext, loadReturnWorkspace, saveReturnWorkspace } from '../src/return-workspace/store.ts';
import { startLocalUiServer } from '../src/ui/server.ts';

describe('client, form and year on delayed saves', () => {
  it('keeps a linked year intact until a matching investment review is applied', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-open-year-'));
    const server = await startLocalUiServer({ dataDir: dir, port: 0 });
    async function post(path: string, body: object, expected = 200) {
      const context = returnContext(loadReturnWorkspace(dir));
      const res = await fetch(server.url + '/api/return-workspace/' + path, {
        method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({...body, context}),
      });
      const data = await res.json() as { error?: string; review?: {status: string; token?: string}; result?: unknown };
      assert.equal(res.status, expected, data.error ?? path);
      return data;
    }
    try {
      await post('start', {form:'1040', taxYear:2025});
      await post('roll-forward', {});
      await post('action', { action:'w2', employerName:'Example', wages:'321.45', federalWithheld:'0' });
      await post('open-year', {taxYear:2025});
      await post('action', {action:'lot', symbol:'TEST', accountId:'Trial', dateAcquired:'2024-04-09', quantity:'4', cost:'45'});
      const open = {taxYear:2026};
      const first = await post('open-year', open);
      assert.equal(first.review?.status, 'review');
      assert.ok(first.review?.token);
      assert.equal(loadReturnWorkspace(dir)?.taxYear, 2025);
      await post('open-year', {...open, approval:'stale'}, 400);
      const draft = await post('open-year', {...open, draft:true});
      assert.equal(draft.result, null);
      assert.equal(loadReturnWorkspace(dir)?.lots.length, 0);
      await post('open-year', {taxYear:2025});
      const again = await post('open-year', open);
      assert.ok(again.review?.token);
      await post('open-year', {...open, approval:again.review.token});
      const saved = loadReturnWorkspace(dir);
      assert.ok(saved);
      assert.equal(saved.lots[0]?.costCents, 4500);
      assert.equal(saved.individual.w2s[0]?.wagesCents, 32145);
      assert.equal(saved.openingReviewWarning, undefined);
      await post('open-year', {taxYear:2025});
      await post('open-year', open);
      assert.equal(loadReturnWorkspace(dir)?.taxYear, 2026);
      assert.throws(() => saveReturnWorkspace(dir, {...saved, returnLabel:'x'.repeat(10_485_761)}), /size limit/);
      assert.equal(loadReturnWorkspace(dir)?.lots.length, 1);
    } finally {
      await server.close();
      rmSync(dir, { recursive:true, force:true });
    }
  });

  it('rejects prior client and year requests before they can affect the current client', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-context-'));
    const server = await startLocalUiServer({ dataDir: dir, port: 0 });
    const post = (path: string, body: object) => fetch(server.url + '/api/' + path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    try {
      const start = { form:'1040', taxYear:2025 };
      assert.equal((await post('return-workspace/start', start)).status, 200);
      const context = returnContext(loadReturnWorkspace(dir));
      const identity = {
        context, action:'identity', 'individual.taxpayer.firstName':'Lin', 'individual.taxpayer.lastName':'Test',
        'individual.taxpayer.ssn':'', 'individual.taxpayer.streetAddress':'', 'individual.taxpayer.city':'',
        'individual.taxpayer.state':'', 'individual.taxpayer.zip':'', 'individual.filingStatus':'single',
      };
      assert.equal((await post('return-workspace/action', identity)).status, 200);
      assert.equal(loadReturnWorkspace(dir)?.individual.taxpayer.firstName, 'Lin');
      assert.equal((await post('return-workspace/action', { ...identity, 'individual.taxpayer.firstName':'Bad',
        'individual.filingStatus':'invalid' })).status, 400);
      assert.equal(loadReturnWorkspace(dir)?.individual.taxpayer.firstName, 'Lin');
      assert.equal((await post('return-workspace/roll-forward', { context })).status, 200);
      assert.equal((await post('return-workspace/action', identity)).status, 400);
      const year = returnContext(loadReturnWorkspace(dir));
      assert.equal((await post('return-workspace/start', { ...start, context:year })).status, 200);
      const b = loadReturnWorkspace(dir);
      assert.ok(b?.returnId);
      for (const path of ['return-workspace/start', 'return-workspace/action','return-workspace/import-csv',
        'return-workspace/roll-forward','return-workspace/open-year','return-workspace/reopen','return-workspace/import-handoff',
        'return-workspace/takeover','govform/row','govform/template','govform/override','govform/py-toggle','govform/export-xlsx']) {
        const response = await post(path, { ...start, ...identity });
        assert.equal(response.status, 400, path);
        assert.match(await response.text(), /open return changed/i, path);
      }
      assert.equal((await post('return-workspace/action', { action:'w2', employerName:'Example', wages:'100' })).status, 400);
      assert.deepEqual(loadReturnWorkspace(dir), b);
      const opened = await post('return-workspace/reopen', { context:returnContext(b), id:b.otherReturns?.[0]?.id });
      assert.equal(opened.status, 200);
      assert.equal(loadReturnWorkspace(dir)?.individual.taxpayer.firstName, 'Lin');
      const prior = await post('return-workspace/open-year', { context:year, taxYear:2025 });
      assert.equal(prior.status, 200);
      assert.equal(returnContext(loadReturnWorkspace(dir)), context);
      const file = await post('govform/export-xlsx', { context });
      assert.equal(file.status, 200);
      assert.match(file.headers.get('content-disposition') ?? '', /1040-2025/);
    } finally {
      await server.close();
      rmSync(dir, {recursive:true, force:true});
    }
  });
});
