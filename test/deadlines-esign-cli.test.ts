import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runCli } from '../src/cli/main.ts';
import { createEngagement } from '../src/index.ts';

function capture(): { io: { stdout: (t: string) => void; stderr: (t: string) => void }; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { stdout: (t) => out.push(t), stderr: (t) => err.push(t) }, out, err };
}

const dir = mkdtempSync(join(tmpdir(), 'stax-deadlines-'));

function write(name: string, value: unknown): string {
  const p = join(dir, name);
  writeFileSync(p, typeof value === 'string' ? value : JSON.stringify(value));
  return p;
}

describe('stax deadlines CLI', () => {
  it('prints due dates, board, review queue, risk buckets, and extensions', async () => {
    const c = capture();
    assert.equal(await runCli(['deadlines', 'due', '--tax-year', '2025', '--return-type', '1040'], c.io), 0);
    assert.match(c.out[0]!, /2026-04-15/);
    const base = createEngagement({ engagementId: 'e1', clientId: 'c1', clientName: 'A', taxYear: 2025, returnType: '1040', signingPartnerId: 'p', preparerId: 'q', reviewerId: 'r', requestedDocuments: [] });
    const board = write('board.json', { engagements: [{ ...base, stage: 'partner_review' }] });
    assert.equal(await runCli(['deadlines', 'board', board, '--as-of', '2026-04-01'], c.io), 0);
    assert.equal(await runCli(['deadlines', 'board', write('arr.json', [base]), '--as-of', '2026-04-01'], c.io), 0);
    assert.equal(await runCli(['deadlines', 'review', board, '--as-of', '2026-04-01', '--partner', 'p', '--reviewer', 'r'], c.io), 0);
    assert.equal(await runCli(['deadlines', 'review', board, '--as-of', '2026-04-01'], c.io), 0);
    assert.equal(await runCli(['deadlines', 'risk', board, '--as-of', '2026-04-01', '--within-days', '20'], c.io), 0);
    assert.equal(await runCli(['deadlines', 'risk', board, '--as-of', '2026-04-01'], c.io), 0);
    const ext = write('ext.json', { returnType: '1040', taxYear: 2025, clientName: 'A', estimatedTaxLiabilityCents: 100, paymentsToDateCents: 25 });
    assert.equal(await runCli(['deadlines', 'extension', ext], c.io), 0);
    assert.match(c.out.at(-1)!, /"balanceDueWithExtensionCents": 75/);
  });

  it('fails on bad usage and hostile files', async () => {
    const c = capture();
    assert.equal(await runCli(['deadlines'], c.io), 1);
    assert.equal(await runCli(['deadlines', 'due'], c.io), 1);
    assert.equal(await runCli(['deadlines', 'board'], c.io), 1);
    assert.equal(await runCli(['deadlines', 'board', write('bad.json', { nope: 1 }), '--as-of', '2026-04-01'], c.io), 1);
    assert.equal(await runCli(['deadlines', 'extension', write('proto.json', '{"__proto__": {"x": 1}}')], c.io), 1);
    const target = write('real.json', []);
    const link = join(dir, 'link.json');
    symlinkSync(target, link);
    assert.equal(await runCli(['deadlines', 'board', link, '--as-of', '2026-04-01'], c.io), 1);
    const help = capture();
    await runCli(['--help'], help.io);
    assert.match(help.out.join('\n'), /deadlines <sub>/);
    assert.match(help.out.join('\n'), /esign <sub>/);
  });
});

describe('stax esign CLI', () => {
  it('creates, signs, verifies, preflights, and revokes a packet', async () => {
    const doc = write('8879.txt', 'Form 8879 Jane Doe');
    const createInput = write('create.json', {
      documentKind: 'form_8879',
      signers: [{ role: 'taxpayer', name: 'Jane Doe' }],
      pins: { eroPin: '12345' },
      createdAt: '2026-02-01T00:00:00.000Z',
      expiresAt: '2026-04-15T00:00:00.000Z',
    });
    const c = capture();
    assert.equal(await runCli(['esign', 'create', createInput, '--document', doc], c.io), 0);
    const packetPath = write('packet.json', c.out.at(-1)!);
    const sig = write('sig.json', { role: 'taxpayer', signerName: 'Jane Doe', esignConsent: true, identityMethod: 'in_person', signedAt: '2026-02-02T00:00:00.000Z' });
    assert.equal(await runCli(['esign', 'sign', packetPath, sig], c.io), 0);
    const signedPath = write('signed.json', c.out.at(-1)!);
    assert.equal(await runCli(['esign', 'verify', signedPath, '--document', doc, '--now', '2026-03-01T00:00:00.000Z'], c.io), 0);
    const pre = write('pre.json', { requiresSignatureAuthorization: true, packet: JSON.parse(c.out[1]!) as unknown });
    assert.equal(await runCli(['esign', 'preflight', pre, '--document', doc, '--now', '2026-03-01T00:00:00.000Z'], c.io), 0);
    const altered = write('altered.txt', 'Form 8879 Jane Doe!');
    assert.equal(await runCli(['esign', 'verify', signedPath, '--document', altered, '--now', '2026-03-01T00:00:00.000Z'], c.io), 2);
    assert.equal(await runCli(['esign', 'preflight', pre, '--document', altered], c.io), 2);
    assert.equal(await runCli(['esign', 'verify', signedPath, '--document', doc], c.io), 2);
    assert.equal(await runCli(['esign', 'revoke', signedPath, '--at', '2026-03-02T00:00:00.000Z', '--by', 'partner', '--reason', 'withdrawn'], c.io), 0);
    assert.match(c.out.at(-1)!, /withdrawn/);
  });

  it('fails on bad usage', async () => {
    const c = capture();
    assert.equal(await runCli(['esign'], c.io), 1);
    assert.equal(await runCli(['esign', 'create'], c.io), 1);
    assert.equal(await runCli(['esign', 'verify', join(dir, 'missing.json'), '--document', join(dir, '8879.txt')], c.io), 1);
    assert.equal(await runCli(['esign', 'revoke', join(dir, 'signed.json')], c.io), 1);
  });
});
