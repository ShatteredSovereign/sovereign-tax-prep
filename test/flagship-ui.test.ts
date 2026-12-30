import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDeadlineTestWorkspace } from './workspace-fixtures.ts';
import {
  SOVEREIGN_DARK_TOKENS,
  SOVEREIGN_LIGHT_TOKENS,
  TAX_PREP_TUTORIAL_STEPS,
  assertLoopbackHost,
  buildWorkspaceSnapshot,
  createClientEsignPacket,
  createEngagement,
  dollars,
  escapeHtml,
  loadEngagements,
  loadStoredEsignPackets,
  recordClientSignature,
  renderSovereignEmblemSvg,
  renderWebUiHtml,
  runCli,
  saveEngagements,
  saveStoredEsignPackets,
  startLocalUiServer,
} from '../src/index.ts';

describe('Flagship Local Web UI, Loopback Security, Deadlines & 8879 E-Sign', () => {
  it('enforces loopback-only bind hosts and valid ports (fails closed on non-loopback)', async () => {
    assert.equal(assertLoopbackHost('127.0.0.1'), '127.0.0.1');
    assert.equal(assertLoopbackHost('localhost'), '127.0.0.1');
    assert.equal(assertLoopbackHost('::1'), '::1');
    assert.throws(() => assertLoopbackHost('0.0.0.0'), /non-loopback/);
    assert.throws(() => assertLoopbackHost('::'), /non-loopback/);
    assert.throws(() => assertLoopbackHost('192.168.1.50'), /non-loopback/);
    assert.throws(() => assertLoopbackHost('example.com'), /non-loopback/);

    const dir = mkdtempSync(join(tmpdir(), 'stax-loopback-'));
    try {
      await assert.rejects(
        () => startLocalUiServer({ dataDir: dir, host: '0.0.0.0', port: 0 }),
        /non-loopback/,
      );
      await assert.rejects(
        () => startLocalUiServer({ dataDir: dir, host: '127.0.0.1', port: -1 }),
        /Port must be an integer/,
      );
      await assert.rejects(
        () => startLocalUiServer({ dataDir: dir, host: '127.0.0.1', port: 70_000 }),
        /Port must be an integer/,
      );

      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(
        ['ui', '--data-dir', dir, '--host', '0.0.0.0', '--port', '0'],
        { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
      );
      assert.equal(code, 1);
      assert.ok(err.join('\n').includes('non-loopback'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders Flagship Dark Obsidian / Paper-Light design system, 4-pointed Crown SVG, and Replayable Tutorial', () => {
    assert.equal(SOVEREIGN_DARK_TOKENS.bgCanvas, '#0C0C10');
    assert.equal(SOVEREIGN_LIGHT_TOKENS.bgCanvas, '#F6F5F1');
    assert.equal(TAX_PREP_TUTORIAL_STEPS.length, 5);
    assert.ok(renderSovereignEmblemSvg(28).includes('width="28"'));
    assert.ok(renderSovereignEmblemSvg(Number.NaN).includes('width="28"'));
    assert.ok(renderSovereignEmblemSvg(4).includes('width="16"'));
    assert.ok(renderSovereignEmblemSvg(999).includes('width="128"'));
    assert.equal(escapeHtml('<script>"\'&'), '&lt;script&gt;&quot;&#39;&amp;');

    const emptyHtml = renderWebUiHtml();
    assert.ok(emptyHtml.includes('data-theme="dark"'));
    assert.ok(emptyHtml.includes('sovereign-tax-prep:theme'));
    assert.ok(emptyHtml.includes('tabular-nums'));
    assert.ok(emptyHtml.includes('class="sov-emblem"'));
    assert.ok(emptyHtml.includes('id="replay-tutorial"'));
    assert.ok(emptyHtml.includes('Replay Tutorial'));
    assert.ok(emptyHtml.includes('id="cmd-palette"'));
    assert.ok(emptyHtml.includes('Ctrl+K'));
    assert.ok(emptyHtml.includes('id="theme-toggle"'));
    assert.ok(emptyHtml.includes('No returns currently waiting in Partner Review.'));
    assert.ok(emptyHtml.includes('No e-signature packets recorded yet.'));
  });

  it('serves CSP security headers and live workspace, extension-draft, and 8879 preflight APIs', async (context) => {
    context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-04-06T14:00:00Z') });
    const dir = mkdtempSync(join(tmpdir(), 'stax-flagship-'));
    seedDeadlineTestWorkspace(dir);
    const started = await startLocalUiServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
    try {
      assert.equal(started.host, '127.0.0.1');
      assert.ok(started.port > 0);

      const htmlRes = await fetch(`${started.url}/`);
      assert.equal(htmlRes.status, 200);
      assert.ok(htmlRes.headers.get('content-security-policy')?.includes("default-src 'none'"));
      assert.equal(htmlRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(htmlRes.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(htmlRes.headers.get('cache-control'), 'no-store');
      const html = await htmlRes.text();
      assert.ok(html.includes('Busy-Season Deadline &amp; Extension Board'));
      assert.ok(html.includes('Bayou Fabrication LLC'));
      assert.ok(html.includes('Catherine Dupuis'));
      assert.ok(html.includes('SHA-256 VERIFIED'));
      assert.ok(html.includes('Filing authorization needs separate review.'));
      assert.ok(!html.includes('E-FILE PREFLIGHT: READY'));

      // Live GET /api/workspace with filters
      const wsRes = await fetch(`${started.url}/api/workspace?asOf=2026-04-06&withinDays=14&signingPartnerId=partner-castille&reviewerId=rev-castille`);
      assert.equal(wsRes.status, 200);
      const ws = (await wsRes.json()) as {
        board: { engagementId: string }[];
        buckets: { overdue: unknown[]; dueSoon: unknown[]; later: unknown[] };
        reviewQueue: { engagementId: string }[];
        esignPackets: { status: string; sha256Verified: boolean; preflight: { ready: boolean } }[];
      };
      assert.equal(ws.board.length, 4);
      assert.equal(ws.buckets.overdue.length, 1);
      assert.equal(ws.buckets.dueSoon.length, 1);
      assert.equal(ws.buckets.later.length, 2);
      assert.equal(ws.reviewQueue.length, 1);
      assert.equal(ws.esignPackets.length, 4);
      assert.ok(ws.esignPackets.some((p) => p.status === 'signed' && !p.preflight.ready));
      assert.doesNotMatch(JSON.stringify(ws.esignPackets), /eroPin|SelfSelectPin|certificates|documentText|deviceNote/);
      assert.ok(ws.esignPackets.some((p) => p.status === 'awaiting' && !p.preflight.ready));
      assert.ok(ws.esignPackets.some((p) => p.status === 'expired'));
      assert.ok(ws.esignPackets.some((p) => p.status === 'revoked'));

      // POST /api/deadlines/engagements persists atomically
      const addRes = await fetch(`${started.url}/api/deadlines/engagements`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          engagementId: 'ENG-2025-999',
          clientId: 'CLI-NEW',
          clientName: 'Acadiana Drilling Co.',
          taxYear: 2025,
          returnType: '1065',
          signingPartnerId: 'partner-jones',
          preparerId: 'prep-tolbert',
          reviewerId: 'rev-jones',
          requestedDocuments: ['K-1 Schedule', 'Balance Sheet'],
        }),
      });
      assert.equal(addRes.status, 201);
      await addRes.json();
      assert.equal(loadEngagements(dir).length, 5);

      // POST /api/deadlines/extension-draft (Form 4868 + LA R-2868)
      const extRes = await fetch(`${started.url}/api/deadlines/extension-draft`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          clientName: 'Catherine Dupuis',
          returnType: '1040',
          taxYear: 2025,
          estimatedTaxLiabilityDollars: 20_000,
          paymentsToDateDollars: 15_000,
          includeLouisiana: true,
          louisianaReturnType: 'IT-540',
          louisianaEstimatedTaxLiabilityDollars: '305.91',
          louisianaPaymentsToDateDollars: '280.72',
        }),
      });
      assert.equal(extRes.status, 200);
      const extJson = (await extRes.json()) as {
        drafts: { form: string; balanceDueWithExtensionCents: number; notices: string[] }[];
      };
      assert.equal(extJson.drafts.length, 2);
      assert.equal(extJson.drafts[0]?.form, '4868');
      assert.equal(extJson.drafts[0]?.balanceDueWithExtensionCents, dollars(5_000));
      assert.ok(extJson.drafts[0]?.notices.some((n) => n.includes('NOT an extension of time to pay')));
      assert.equal(extJson.drafts[1]?.form, 'R-2868');
      assert.equal(extJson.drafts[1]?.balanceDueWithExtensionCents, 2519);

      // POST /api/deadlines/extension-draft (Form 7004 for 1120S)
      const ext7004 = await fetch(`${started.url}/api/deadlines/extension-draft`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          clientName: 'Bayou Fabrication LLC',
          returnType: '1120S',
          taxYear: 2025,
          estimatedTaxLiabilityDollars: 0,
          paymentsToDateDollars: 0,
        }),
      });
      assert.equal(ext7004.status, 200);
      assert.equal(((await ext7004.json()) as { drafts: { form: string }[] }).drafts[0]?.form, '7004');

      // GET /api/esign/packets & POST /api/esign/preflight
      const pktList = (await (await fetch(`${started.url}/api/esign/packets`)).json()) as {
        packets: { packet: unknown }[];
      };
      assert.equal(pktList.packets.length, 4);
      assert.doesNotMatch(JSON.stringify(pktList), /eroPin|SelfSelectPin|certificates|documentText|deviceNote/);

      const blockedPre = await fetch(`${started.url}/api/esign/preflight`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requiresSignatureAuthorization: true, packet: null }),
      });
      assert.equal(blockedPre.status, 200);
      assert.equal(((await blockedPre.json()) as { ready: boolean }).ready, false);

      const docText = 'Form 8879 live preflight check';
      const signedPkt = recordClientSignature(
        createClientEsignPacket({
          packetId: 'PKT-LIVE-1',
          documentKind: 'form_8879',
          documentBytes: docText,
          signers: [{ role: 'taxpayer', name: 'Example Signer' }],
          pins: { eroPin: '72001' },
          createdAt: '2026-04-01T10:00:00Z',
          expiresAt: '2026-04-20T23:59:59Z',
        }),
        {
          role: 'taxpayer',
          signerName: 'Example Signer',
          esignConsent: true,
          identityMethod: 'in_person',
          signedAt: '2026-04-02T10:00:00Z',
        },
      );
      // Even a valid v1 object supplied in the request does not prove a saved return's filing authorization.
      const unbound = await fetch(`${started.url}/api/esign/preflight`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          requiresSignatureAuthorization: true,
          expectedDocumentKind: 'form_8879',
          packet: signedPkt,
          currentDocumentText: docText,
          now: '2026-04-06T12:00:00Z',
        }),
      });
      assert.equal(unbound.status, 200);
      assert.equal(((await unbound.json()) as { ready: boolean }).ready, false);
    } finally {
      await started.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('escapes hostile XSS payloads in client names, doc labels, and packet notes, and flags tampered documents', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-xss-'));
    try {
      const hostileEng = createEngagement({
        engagementId: 'ENG-XSS-1',
        clientId: 'CLI-XSS',
        clientName: '<script>alert("xss")</script> LLC',
        taxYear: 2025,
        returnType: '1040',
        signingPartnerId: 'partner-a',
        preparerId: 'prep-a',
        reviewerId: 'rev-a',
        requestedDocuments: ['<img src=x onerror=alert(1)>'],
      });
      saveEngagements(dir, [hostileEng]);

      const origDoc = 'Original IRS Form 8879';
      const pkt = createClientEsignPacket({
        packetId: 'PKT-TAMPER-1',
        documentKind: 'form_8879',
        documentBytes: origDoc,
        signers: [{ role: 'taxpayer', name: '<b>Hostile</b>' }],
        pins: { eroPin: '72001' },
        createdAt: '2026-04-01T10:00:00Z',
        expiresAt: '2026-04-20T23:59:59Z',
      });
      saveStoredEsignPackets(dir, [{
        clientName: '"><svg onload=alert(1)>',
        note: '<script>steal()</script>',
        documentText: 'TAMPERED IRS Form 8879',
        requiresSignatureAuthorization: true,
        packet: pkt,
      }]);

      const snap = buildWorkspaceSnapshot(dir);
      assert.equal(snap.esignPackets[0]?.status, 'tampered');
      assert.equal(snap.esignPackets[0]?.sha256Verified, false);
      assert.equal(snap.esignPackets[0]?.preflight.ready, false);

      const started = await startLocalUiServer({ dataDir: dir, port: 0 });
      try {
        const html = await (await fetch(`${started.url}/`)).text();
        assert.ok(!html.includes('<script>alert('));
        assert.ok(!html.includes('<img src=x'));
        assert.ok(!html.includes('<svg onload='));
        assert.ok(!html.includes('<script>steal()'));
        assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
        assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
        assert.ok(html.includes('TAMPER DETECTED'));
        assert.ok(html.includes('SHA-256 MISMATCH'));
      } finally {
        await started.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('handles default workspace queries, incomplete engagements, and corrupt workspace files cleanly over HTTP', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-edge-'));
    const started = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const wsDefault = await fetch(`${started.url}/api/workspace`);
      assert.equal(wsDefault.status, 200);
      await wsDefault.json();
      const wsBadWithin = await fetch(`${started.url}/api/workspace?withinDays=notanumber`);
      assert.equal(wsBadWithin.status, 200);
      await wsBadWithin.json();
      const addMinimal = await fetch(`${started.url}/api/deadlines/engagements`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          engagementId: 'ENG-MIN-1',
          clientId: 'CLI-MIN',
          clientName: 'Minimal Client',
        }),
      });
      assert.equal(addMinimal.status, 400);
      await addMinimal.json();
      assert.equal(loadEngagements(dir).length, 0);
      writeFileSync(join(dir, 'deadlines.json'), '{"corrupt":true}');
      const badRoot = await fetch(`${started.url}/`);
      assert.equal(badRoot.status, 400);
      await badRoot.json();
    } finally {
      await started.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects malformed non-array workspace JSON files fail-closed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-badjson-'));
    try {
      writeFileSync(join(dir, 'deadlines.json'), '{"bad":true}');
      assert.throws(() => loadEngagements(dir), /must contain an array/);
      writeFileSync(join(dir, 'esign-packets.json'), '{"bad":true}');
      assert.throws(() => loadStoredEsignPackets(dir), /must contain an array/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
