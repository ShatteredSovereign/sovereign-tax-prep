import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { runCli } from '../src/cli/main.ts';
import { startLocalUiServer } from '../src/ui/server.ts';
import { reviewDate } from '../src/compliance/consent/consent-review.ts';

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'stax-cmp-cli-'));
  dirs.push(d);
  return d;
}
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const firm = { firmId: 'f1', firmName: 'Castille & Co CPAs', firmEmail: 'office@example.com', sharesBeyondExceptions: false };
const engagement = {
  kind: 'individual-1040', firm, client: { clientId: 'c1', clientName: 'Jane Doe' }, signerName: 'A. CPA', signerTitle: 'CPA',
  engagementDate: '2026-12-25', taxYear: 2026, stateReturns: ['Louisiana Form IT-540'], feeStructure: 'hourly', paymentTerms: 'Due on receipt.',
  documentDueDate: '2027-03-01', retentionYears: 7, portalName: 'portal', cloudAiEnabled: true,
};
const consent = {
  kind: 'disclose', disclosureContext: 'other', taxpayerKind: 'form1040', firm, clientId: 'c1', taxpayerName: 'Jane Doe', taxYears: [2026],
  recipients: ['OpenAI, L.L.C.'], purposeCode: 'cloud-ai-assist', entireReturn: false, includesUnmaskedSsn: false, offshorePossible: true,
  medium: 'electronic', cloudAi: true,
};
const signed = {
  consent,
  signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'typed-name', signedDate: '2026-01-10', capturedAt: '2026-01-10T12:00:00-06:00', affirmativeSelections: ['primary'] }],
  copyProvidedToTaxpayer: true, recordedAt: '2026-01-10T12:05:00-06:00',
};
const gate = { firmId: 'f1', clientId: 'c1', taxpayerKind: 'form1040', taxYear: 2026, provider: 'openai', purposeCode: 'cloud-ai-assist', endpointHost: 'api.openai.com', now: '2026-06-01T09:00:00-06:00' };

async function cli(args: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await runCli(args, { stdout: (t) => { out += t + '\n'; }, stderr: (t) => { err += t + '\n'; } });
  return { code, out, err };
}

function writeJson(dir: string, name: string, value: unknown): string {
  const p = join(dir, name);
  writeFileSync(p, JSON.stringify(value));
  return p;
}

describe('stax compliance CLI', () => {
  it('generates engagement, consent, and GLBA documents in multiple formats', async () => {
    const d = tmp();
    const e = await cli(['compliance', 'engagement', '--input', writeJson(d, 'e.json', engagement)]);
    assert.equal(e.code, 0);
    assert.ok(e.out.includes('Engagement to prepare 2026'));
    const c = await cli(['compliance', 'consent', '--input', writeJson(d, 'c.json', consent), '--format', 'text']);
    assert.ok(c.out.includes('CONSENT TO DISCLOSE TAX RETURN INFORMATION'));
    const g = await cli(['compliance', 'glba', '--input', writeJson(d, 'g.json', { firm, noticeYear: 2026, annual: true, cloudAiUsed: false }), '--format', 'html']);
    assert.ok(g.out.includes('<!doctype html>'));
    const pdf = join(d, 'c.pdf');
    const p = await cli(['compliance', 'consent', '--input', join(d, 'c.json'), '--format', 'pdf', '--out', pdf]);
    assert.equal(p.code, 0);
    assert.ok(readFileSync(pdf).toString('latin1').startsWith('%PDF-1.4'));
    const noOut = await cli(['compliance', 'consent', '--input', join(d, 'c.json'), '--format', 'pdf']);
    assert.equal(noOut.code, 1);
    assert.match(noOut.err, /requires --out/);
  });
  it('records consents, lists status, evaluates the gate, revokes, and tracks engagement acceptance', async () => {
    const d = tmp();
    const denied = await cli(['compliance', 'gate', '--data-dir', d, '--input', writeJson(d, 'gate.json', gate)]);
    assert.equal(denied.code, 3);
    assert.ok(denied.out.includes('no-consent'));
    const rec = await cli(['compliance', 'record', '--data-dir', d, '--input', writeJson(d, 's.json', signed)]);
    assert.equal(rec.code, 0);
    const consentId = (JSON.parse(rec.out) as { consentId: string }).consentId;
    const allowed = await cli(['compliance', 'gate', '--data-dir', d, '--input', join(d, 'gate.json')]);
    assert.equal(allowed.code, 0);
    assert.ok(allowed.out.includes('valid-consent'));
    const status = await cli(['compliance', 'status', '--data-dir', d, '--firm', 'f1', '--client', 'c1', '--now', '2026-06-01']);
    assert.ok(status.out.includes('Valid'));
    assert.equal((await cli(['compliance', 'status', '--data-dir', d])).code, 1);
    const rev = await cli(['compliance', 'revoke', '--data-dir', d, '--input', writeJson(d, 'r.json', { firmId: 'f1', clientId: 'c1', consentId, revokedAt: '2026-06-02' })]);
    assert.equal(rev.code, 0);
    assert.ok((await cli(['compliance', 'gate', '--data-dir', d, '--input', join(d, 'gate.json')])).out.includes('consent-revoked'));
    const acc = await cli(['compliance', 'accept-engagement', '--data-dir', d, '--input', writeJson(d, 'a.json', { firmId: 'f1', clientId: 'c1', documentId: 'doc', signedDate: '2026-01-01' })]);
    assert.ok(acc.out.includes('not section 7216 consent'));
    assert.ok((await cli(['compliance', 'providers'])).out.includes('openrouter'));
    assert.ok((await cli(['compliance', 'help'])).out.includes('Usage: stax compliance'));
    assert.ok((await cli(['compliance'])).out.includes('Usage: stax compliance'));
  });
  it('fails closed on bad CLI input', async () => {
    const d = tmp();
    assert.equal((await cli(['compliance', 'bogus'])).code, 1);
    assert.equal((await cli(['compliance', 'consent'])).code, 1);
    assert.equal((await cli(['compliance', 'consent', '--input', join(d, 'missing.json')])).code, 1);
    const bad = await cli(['compliance', 'engagement', '--input', writeJson(d, 'p.json', { ...engagement, kind: 'nope' })]);
    assert.equal(bad.code, 1);
    const polluted = join(d, 'proto.json');
    writeFileSync(polluted, '{"__proto__": {"x": 1}}');
    assert.match((await cli(['compliance', 'glba', '--input', polluted])).err, /forbidden key/);
  });
});

describe('compliance API and UI panel', () => {
  it('serves generation, recording, status, gate, providers, and the panel', async () => {
    const d = tmp();
    const ui = await startLocalUiServer({ dataDir: d, port: 0 });
    try {
      const post = async (path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> => {
        const res = await fetch(ui.url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        return { status: res.status, json: await res.json() as Record<string, unknown> };
      };
      const page = await (await fetch(ui.url + '/')).text();
      assert.ok(page.includes('id="compliance-card"'));
      assert.ok(page.includes('cmpGateBtn'));
      const eng = await post('/api/compliance/engagement', { input: engagement, format: 'markdown' });
      assert.equal(eng.status, 200);
      assert.ok(String(eng.json['content']).includes('Jane Doe'));
      const pdf = await post('/api/compliance/consent', { input: consent, format: 'pdf' });
      assert.equal(pdf.json['encoding'], 'base64');
      assert.ok(Buffer.from(String(pdf.json['content']), 'base64').toString('latin1').startsWith('%PDF'));
      const html = await post('/api/compliance/consent', { ...consent, format: 'html' });
      assert.equal(html.json['contentType'], 'text/html');
      const glba = await post('/api/compliance/glba', { input: { firm, noticeYear: 2026, annual: false, cloudAiUsed: true } });
      assert.equal(glba.status, 200);
      const bad = await post('/api/compliance/glba', { input: { firm: { ...firm, sharesBeyondExceptions: true }, noticeYear: 2026, annual: true, cloudAiUsed: false } });
      assert.equal(bad.status, 400);
      const denied = await post('/api/compliance/gate', gate);
      assert.equal(denied.status, 403);
      assert.equal(denied.json['reason'], 'no-consent');
      const attemptedOverride = await post('/api/compliance/gate', { ...gate, containsTaxpayerReturnInfo: false });
      assert.equal(attemptedOverride.status, 403);
      const review = { firm: 'example', client: 'sample', year: '2025', category: 'form1040', action: 'check', provider: 'openai' };
      const localReview = await post('/api/compliance/review', { ...review, provider: 'deterministic' });
      assert.deepEqual(localReview.json['decision'], { allowed: true, reason: 'local-only' });
      const onlineReview = await post('/api/compliance/review', review);
      assert.equal(onlineReview.status, 403);
      assert.deepEqual(onlineReview.json['decision'], { allowed: false, reason: 'no-consent' });
      const today = reviewDate();
      const current = { ...signed, recordedAt: today, signers: signed.signers.map(s => ({ ...s, signedDate: today, capturedAt: today })) };
      assert.equal((await post('/api/compliance/consents/record', { input: current })).status, 200);
      const allowed = await post('/api/compliance/gate', gate);
      assert.equal(allowed.status, 200);
      const status = await (await fetch(ui.url + '/api/compliance/consents?firmId=f1&clientId=c1&now=' + today)).json() as { rows: Array<{ status: string; consentId: string }> };
      assert.equal(status.rows[0]?.status, 'Valid');
      const all = await (await fetch(ui.url + '/api/compliance/consents?firmId=f1')).json() as { rows: unknown[] };
      assert.equal(all.rows.length, 1);
      const rev = await post('/api/compliance/consents/revoke', { firmId: 'f1', clientId: 'c1', consentId: status.rows[0]?.consentId, revokedAt: today });
      assert.equal(rev.status, 200);
      assert.equal((await post('/api/compliance/engagement/accept', { firmId: 'f1', clientId: 'c1', documentId: 'd', signedDate: '2026-01-01' })).status, 200);
      const providers = await (await fetch(ui.url + '/api/compliance/providers')).json() as { providers: unknown[] };
      assert.equal(providers.providers.length, 6);
      const proto = await fetch(ui.url + '/api/compliance/consent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"__proto__": {"x": 1}}' });
      assert.equal(proto.status, 400);
    } finally {
      await ui.close();
    }
  });
});
