/** Synthetic in-process requests. No web server, filing, real signer or external service. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createEngagement } from '../src/deadlines/board.ts';
import {
  engagementScope, newLocalPacket, recordLocalDecision, verifyLocalPacket, type LocalPacket,
} from '../src/esign/local-evidence.ts';
import {
  loadStoredEsignPackets, packetSummaries, readLocalPackets, saveLocalPackets, type StoredEsignPacket,
} from '../src/esign/local-packets.ts';
import { localPreflight, reviewPacket } from '../src/esign/packet-review.ts';
import { packetRoutes } from '../src/ui/packet-routes.ts';
import { renderEsignPanel } from '../src/ui/packet-panel.ts';
import { buildWorkspaceSnapshot, saveEngagements } from '../src/ui/workspace-store.ts';
import { seedDeadlineTestWorkspace } from './workspace-fixtures.ts';

const first = createEngagement({
  engagementId: 'A', clientId: 'One', clientName: 'Example <Label>', returnType: '1040', taxYear: 2025,
  preparerId: 'staff', signingPartnerId: 'partner', reviewerId: 'senior',
});
const next = { ...first, engagementId: 'B', taxYear: 2026 };
const other = { ...first, engagementId: 'C', clientId: 'Other' };
const rows = [first, next, other];
const scope = { engagementId: first.engagementId, scope: engagementScope(first) };
const documentText = 'Private text <em>review</em>\nAmount $42.01  ';
const create = {
  action: 'create', ...scope, documentKind: 'form_8879', taxpayer: 'First Example', joint: true, spouse: 'Second Example',
  expiresAt: '2090-01-01T00:00:00.000Z', documentText, reviewed: true,
};
const sign = { action: 'sign', role: 'taxpayer', name: create.taxpayer, consent: true, reviewed: true };
const second = { ...sign, role: 'spouse', name: create.spouse };
const revoke = { action: 'revoke', confirm: true, name: 'Sample Preparer', reason: 'Revised amount' };
const instant = '2026-04-06T14:00:00.000Z';
let dir: string;
const file = () => join(dir, 'local-signature-reviews.json');
const read = () => readFileSync(file(), 'utf8');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'local-packet-'));
  saveEngagements(dir, rows);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function action(body: object) {
  return reviewPacket(dir, rows, { ...body });
}

type Detail = ReturnType<typeof action>;

function target(entry: Detail) {
  return { ...scope, packetId: entry.packetId, revision: entry.revision };
}

function check(entry: Detail, currentDocumentText = documentText) {
  return localPreflight(dir, rows, { ...target(entry), currentDocumentText });
}

async function request(path: string, body = {}) {
  let payload: unknown;
  let code = 0;
  const route = new Map(packetRoutes({
    readBodyJson: () => Promise.resolve(body),
    sendJson: (_res, status, data) => { code = status; payload = data; },
  })).get(path);
  assert.ok(route);
  const req = new IncomingMessage(new Socket());
  try {
    await route(req, new ServerResponse(req), dir);
    return { code, data: payload as Detail, text: JSON.stringify(payload) };
  } finally { req.destroy(); }
}

describe('Local packet review and immutable evidence', () => {
  it('captures individual decisions, checks exact bytes, preserves history and never grants filing authority', () => {
    const created = action(create);
    assert.equal(created.documentText, documentText);
    const one = action({ ...target(created), ...sign });
    assert.deepEqual(one.missingRoles, ['spouse']);
    assert.match(check(one).reasons.join(' '), /spouse/);
    const saved = read();
    assert.throws(() => action({ ...target(one), ...sign }), /duplicate/);
    assert.throws(() => action({ ...target(created), ...second }), /changed/);
    assert.equal(read(), saved);
    const both = action({ ...target(one), ...second });
    assert.deepEqual(both.missingRoles, []);
    assert.deepEqual(both.history.map(h => h.action), ['signed', 'signed']);
    assert.equal(check(both).ready, false);
    assert.equal(check(both).signaturesVerified, true);
    const exact = read();
    assert.match(check(both, documentText.trim()).reasons.join(' '), /differs/);
    assert.equal(read(), exact);
    const closed = action({ ...target(both), ...revoke });
    assert.equal(closed.revoked, true);
    assert.equal(check(closed).signaturesVerified, false);
    assert.match(check(closed).reasons.join(' '), /revoked/);
    assert.deepEqual(action({ action: 'open', ...scope, packetId: closed.packetId }), closed);
    assert.throws(() => action({ ...target(closed), ...revoke }), /revoked/);
    assert.equal(action(create).history.length, 0);
    assert.equal(readLocalPackets(dir)[0]?.documentText, documentText);
    assert.doesNotMatch(read(), /eroPin|SelfSelectPin|certificates/);
  });

  it('rejects ambiguous scopes, invented roles, forged times, blank evidence and hidden characters', () => {
    const initial = action(create);
    const before = read();
    for (const patch of [
      {}, { joint: undefined }, { spouse: '' }, { spouse: 'FIRST EXAMPLE' }, { reviewed: false }, { taxpayer: 'A\u200bB' },
      { scope: 'wrong' }, { now: instant }, { documentKind: 'la_8453' }, { expiresAt: 'invalid' },
      { expiresAt: '2090-02-31T00:00:00.000Z' }, { expiresAt: '2000-01-01T00:00:00.000Z' },
      { documentText: ' ' }, { documentText: 'A\u202eb' }, { documentText: 'x'.repeat(131073) },
      { documentText: 'x\r\ny' }, { documentText: 'x\u0000y' }, { documentText: '\ud800' },
    ]) assert.throws(() => action({ ...create, ...patch }));
    for (const patch of [
      { role: 'owner' }, { name: 'Other' }, { reviewed: false }, { consent: 'true' }, { role: 'spouse' },
      { revision: '' }, { action: 'unknown' }, { action: 'revoke', confirm: false }, { ...revoke, reason: '' },
      { ...revoke, name: '' }, { engagementId: other.engagementId, scope: engagementScope(other) },
    ]) assert.throws(() => action({ ...target(initial), ...sign, ...patch }));
    assert.throws(() => action({ ...target(initial), ...revoke, confirm: false }));
    assert.throws(() => action({ ...target(initial), ...revoke, reason: '' }));
    assert.throws(() => action({ ...target(initial), action: 'compare' }));
    assert.equal(read(), before);
  });

  it('blocks missing evidence, old contexts and altered storage without replacing the previous record', () => {
    const entry = action(create);
    for (const requestBody of [{}, { requiresSignatureAuthorization: false }, { packet: {}, now: instant }, target(entry)]) {
      assert.equal(localPreflight(dir, rows, requestBody).ready, false);
    }
    assert.throws(() => reviewPacket(dir, [...rows, first], create));
    assert.throws(() => reviewPacket(dir, [{ ...first, taxYear: 2026 }], { ...target(entry), ...sign }));
    assert.equal(packetSummaries(dir, instant, [])[0]?.status, 'unverified');
    const changed = read().replace('Amount $42.01', 'Amount $42.02');
    writeFileSync(file(), changed);
    assert.equal(buildWorkspaceSnapshot(dir).esignPackets[0]?.status, 'tampered');
    assert.equal(check(entry).signaturesVerified, false);
    assert.throws(() => action({ ...target(entry), ...sign }));
    assert.equal(read(), changed);
  });

  it('recognizes exact expiration and rejects broken chronology, consent, roles or chain', () => {
    const p = newLocalPacket(first, create, instant);
    const signed = recordLocalDecision(p, first, sign, instant);
    const event = signed.events[0]!;
    assert.equal(verifyLocalPacket(p, first, create.expiresAt).expired, true);
    assert.throws(() => recordLocalDecision(signed, first, second, create.expiresAt), /expired/);
    assert.throws(() => verifyLocalPacket(signed, first, '2001-01-01T00:00:00.000Z'));
    for (const patch of [
      { scope: '' }, { revision: '' }, { revision: 'altered' }, { events: [] }, { events: [1, 2, 3, 4] },
      { signers: [] }, { signers: [...p.signers].reverse() }, { documentSha256: 'changed' },
    ]) assert.throws(() => verifyLocalPacket({ ...signed, ...patch } as LocalPacket, first, instant));
    for (const patch of [
      { previous: '' }, { consent: false }, { reviewed: false }, { action: 'other' }, { role: 'spouse' },
      { name: ' Leading' }, { at: create.expiresAt }, { at: '2001-01-01T00:00:00.000Z' },
    ]) assert.throws(() => verifyLocalPacket({ ...signed, events: [{ ...event, ...patch }] } as LocalPacket, first, instant));
  });

  it('uses the engagement form and year, with independent engagement and state document reviews', () => {
    const single = { ...create, spouse: '', joint: false };
    const letter = action({ ...single, documentKind: 'engagement_letter' });
    const recorded = action({ ...target(letter), ...sign });
    assert.equal(check(recorded).ready, false);
    const la = { ...next, returnType: 'IT-540' as const };
    const local = { ...single, documentKind: 'la_8453', engagementId: la.engagementId, scope: engagementScope(la) };
    const state = reviewPacket(dir, [la], local);
    const expired = packetSummaries(dir, create.expiresAt, [first, la]);
    assert.ok(expired.every(item => !item.preflight.ready && item.status === 'expired'));
    assert.match(localPreflight(dir, [la], { ...target(state), scope: local.scope, engagementId: la.engagementId,
      currentDocumentText: documentText }).reasons.join(' '), /taxpayer/);
    assert.throws(() => action({ ...target(letter), ...sign }));
  });
});

describe('Offline packet request boundary', () => {
  const review = 'POST /api/esign/review';
  it('redacts lists, isolates archived clients, and refuses stale simultaneous writes', async () => {
    const initial = await request(review, create);
    assert.equal(initial.code, 200);
    const ref = target(initial.data);
    const results = await Promise.all([request(review, { ...ref, ...sign }), request(review, { ...ref, ...second })]);
    assert.deepEqual(results.map(r => r.code).sort(), [200, 400]);
    assert.equal(readLocalPackets(dir)[0]?.events.length, 1);
    const details = await request(review, { action: 'open', ...scope, packetId: ref.packetId });
    assert.equal(details.data.documentText, documentText);
    const list = await request('GET /api/esign/packets');
    assert.equal(list.code, 200);
    assert.doesNotMatch(list.text, /Private text|First Example|Second Example|revision|certificates|eroPin/);
    const page = renderEsignPanel(buildWorkspaceSnapshot(dir));
    assert.match(page, /Example &lt;Label&gt;/);
    assert.doesNotMatch(page, /Private text|First Example|Second Example|<Label>/);
    assert.equal((await request('POST /api/esign/preflight')).code, 200);
    saveEngagements(dir, [{ ...first, archived: true }]);
    assert.equal((await request(review, { action: 'open', ...scope, packetId: ref.packetId })).code, 400);
    assert.doesNotMatch((await request('GET /api/esign/packets')).text, /Review packet/);
  });

  it('leaves legacy evidence untouched and hides signatures and document text on read', () => {
    seedDeadlineTestWorkspace(dir);
    const path = join(dir, 'esign-packets.json');
    const old = readFileSync(path, 'utf8');
    const legacy = packetSummaries(dir, instant, []);
    assert.deepEqual(legacy.map(p => p.status), ['signed', 'awaiting', 'expired', 'revoked']);
    assert.doesNotMatch(JSON.stringify(legacy), /pins|certificates|deviceNote|AGI|reason":|documentText|note":/);
    action(create);
    assert.equal(readFileSync(path, 'utf8'), old);
    const original = loadStoredEsignPackets(dir)[0]!;
    const bad: Partial<StoredEsignPacket>[] = [{ ...original, documentText: 'edited' }, {}, { ...original, clientName: undefined }];
    writeFileSync(path, JSON.stringify(bad));
    const quarantined = packetSummaries(dir, instant, []);
    assert.deepEqual(quarantined.map(item => item.status), ['unverified', 'tampered', 'unverified', 'unverified']);
    const panel = renderEsignPanel(buildWorkspaceSnapshot(dir));
    assert.match(panel, /Cannot verify/);
    assert.match(panel, /SHA-256 MISMATCH/);
    assert.doesNotMatch(panel, /Private text|certificates|AGI/);
  });

  it('keeps parse errors private and fails closed for unreadable, oversized and duplicate saves', async () => {
    const p = newLocalPacket(first, create, instant);
    writeFileSync(file(), '{"Private text":');
    const result = await request('GET /api/esign/packets');
    assert.equal(result.code, 400);
    assert.doesNotMatch(result.text, /Private text/);
    writeFileSync(file(), JSON.stringify([p, p]));
    assert.throws(() => readLocalPackets(dir));
    writeFileSync(file(), JSON.stringify([null]));
    assert.throws(() => readLocalPackets(dir));
    saveLocalPackets(dir, [p]);
    const old = read();
    const large = { ...p, documentText: 'a'.repeat(131072) };
    assert.throws(() => saveLocalPackets(dir, Array<LocalPacket>(81).fill(large)));
    assert.throws(() => saveLocalPackets(dir, Array<LocalPacket>(5001).fill(p)));
    assert.equal(read(), old);
    writeFileSync(join(dir, '.deadline-board.lock'), '');
    assert.equal((await request(review, create)).code, 400);
    assert.equal(read(), old);
  });
});
