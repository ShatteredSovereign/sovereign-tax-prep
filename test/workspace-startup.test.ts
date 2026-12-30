/** Startup uses only the selected local data directory and its recorded terms status. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { checkTermsStatus } from '../src/compliance/terms.ts';
import { startLocalUiServer } from '../src/ui/server.ts';
import { buildWorkspaceSnapshot, workspaceDate } from '../src/ui/workspace-store.ts';
import { seedDeadlineTestWorkspace } from './workspace-fixtures.ts';

async function localStartup(dir: string, run: (url: string) => Promise<void>) {
  const started = await startLocalUiServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
  try {
    await run(started.url);
  } finally {
    await started.close();
  }
}

async function visibleMarkup(url: string) {
  const response = await fetch(url + '/');
  assert.equal(response.status, 200);
  return (await response.text()).replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
}

function accept(url: string, accepted: unknown, acceptedBy = 'Example Preparer') {
  return fetch(url + '/api/terms/accept', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ accepted, acceptedBy }),
  });
}

describe('Local deadline and signature startup', () => {
  it('starts empty on the local calendar date and keeps only the saved engagement across restarts', async context => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-fresh-board-'));
    context.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 1, 23, 52).getTime() });
    try {
      await localStartup(dir, async url => {
        const html = await visibleMarkup(url);
        assert.match(html, /As of 2027-01-01/);
        assert.match(html, /No deadline engagements yet/);
        assert.match(html, /No document checklists yet/);
        assert.match(html, /No e-signature packets recorded yet/);
        assert.doesNotMatch(html, /data-risk=|data-client=|E-FILE PREFLIGHT: READY|SHA-256 VERIFIED|All active engagements have complete/);
        const snapshot = buildWorkspaceSnapshot(dir);
        assert.deepEqual(snapshot.board, []);
        assert.deepEqual(snapshot.reviewQueue, []);
        assert.deepEqual(snapshot.esignPackets, []);
        assert.equal(snapshot.missingSummary.totalBlockers, 0);
        assert.equal(existsSync(join(dir, 'deadlines.json')), false);
        assert.equal(existsSync(join(dir, 'esign-packets.json')), false);
        const response = await fetch(url + '/api/deadlines/engagements', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ engagementId: 'one', clientId: 'example', clientName: 'Test Workshop', taxYear: 2026, returnType: '1065' }),
        });
        assert.equal(response.status, 201);
        await response.json();
      });
      const bytes = readFileSync(join(dir, 'deadlines.json'));
      await localStartup(dir, async url => {
        const html = await visibleMarkup(url);
        assert.match(html, /Test Workshop/);
        const saved = buildWorkspaceSnapshot(dir);
        assert.equal(saved.board.length, 1);
        assert.equal(saved.board[0]?.signingPartnerId, 'unassigned');
        assert.deepEqual(saved.esignPackets, []);
        assert.deepEqual(readFileSync(join(dir, 'deadlines.json')), bytes);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('evaluates saved signature expiration at the actual instant independently of board filters', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-local-time-'));
    try {
      seedDeadlineTestWorkspace(dir);
      const before = buildWorkspaceSnapshot(dir, { asOf: '2026-04-06', nowIso: '2026-04-06T12:00:00Z' });
      const after = buildWorkspaceSnapshot(dir, { asOf: '2026-04-06', nowIso: '2026-04-21T14:00:00Z' });
      assert.equal(before.esignPackets[0]?.status, 'signed');
      assert.equal(after.esignPackets[0]?.status, 'expired');
      assert.equal(after.esignPackets[0]?.preflight.ready, false);
      assert.deepEqual(after.board, before.board);
      assert.throws(() => buildWorkspaceSnapshot(dir, { nowIso: 'invalid' }), /timestamp/);
      assert.equal(workspaceDate(new Date(2026, 11, 31, 23, 55)), '2026-12-31');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Terms prompt across launches', () => {
  it('requires a named, explicit acceptance, honors the verified record and preserves onboarding', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-return-terms-'));
    const path = join(dir, 'terms-acceptance.json');
    try {
      await localStartup(dir, async url => {
        const initial = await visibleMarkup(url);
        assert.match(initial, /id="terms-banner"/);
        assert.match(initial, /Read Terms of Use/);
        assert.match(initial, /id="replay-tutorial"/);
        assert.equal((await accept(url, 'false')).ok, false);
        assert.equal((await accept(url, true, '  ')).ok, false);
        assert.equal(existsSync(path), false);
        const saved = await accept(url, true);
        assert.equal(saved.ok, true);
        await saved.json();
        assert.equal(checkTermsStatus(dir).accepted, true);
        assert.doesNotMatch(await visibleMarkup(url), /id="terms-banner"/);
      });
      const bytes = readFileSync(path);
      await localStartup(dir, async url => {
        const html = await visibleMarkup(url);
        assert.doesNotMatch(html, /id="terms-banner"|Example Preparer/);
        assert.match(html, /id="replay-tutorial"/);
        assert.deepEqual(readFileSync(path), bytes);
      });
      for (const invalid of ['{"accepted":true}', '{broken']) {
        writeFileSync(path, invalid);
        await localStartup(dir, async url => {
          assert.match(await visibleMarkup(url), /id="terms-banner"/);
          assert.equal(readFileSync(path, 'utf8'), invalid);
        });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
