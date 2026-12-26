import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  createClientEsignPacket,
  readSafeBytesOrNull,
  recordClientSignature,
  verifyClientEsignPacket,
} from '../src/index.ts';

const DOC = 'Form 8879 joint';
const NOW = '2026-03-01T00:00:00.000Z';

describe('hostile review: joint slot and signer binding', () => {
  it('refuses a joint packet that omits the spouse slot', () => {
    assert.throws(() => createClientEsignPacket({
      documentKind: 'form_8879', documentBytes: DOC, jointFiling: true,
      signers: [{ role: 'taxpayer', name: 'Jane Doe' }], pins: { eroPin: '12345' },
      createdAt: '2026-02-01T00:00:00.000Z', expiresAt: '2026-04-15T00:00:00.000Z',
    }), /spouse signer slot/);
  });

  it('fails closed if a joint packet later drops its spouse slot', () => {
    const p = createClientEsignPacket({
      documentKind: 'form_8879', documentBytes: DOC, jointFiling: true,
      signers: [{ role: 'taxpayer', name: 'Jane Doe' }, { role: 'spouse', name: 'John Doe' }], pins: { eroPin: '12345' },
      createdAt: '2026-02-01T00:00:00.000Z', expiresAt: '2026-04-15T00:00:00.000Z',
    });
    const stripped = { ...p, signers: [{ role: 'taxpayer' as const, name: 'Jane Doe' }] };
    const v = verifyClientEsignPacket(stripped, DOC, { now: NOW });
    assert.equal(v.valid, false);
    assert.ok(v.reasons.includes('joint packet is missing the spouse signer slot'));
  });

  it('fails closed when a certificate signer name does not match its slot', () => {
    const p = createClientEsignPacket({
      documentKind: 'form_8879', documentBytes: DOC,
      signers: [{ role: 'taxpayer', name: 'Jane Doe' }], pins: { eroPin: '12345' },
      createdAt: '2026-02-01T00:00:00.000Z', expiresAt: '2026-04-15T00:00:00.000Z',
    });
    const signed = recordClientSignature(p, { role: 'taxpayer', signerName: 'Jane Doe', esignConsent: true, identityMethod: 'in_person', signedAt: '2026-02-02T00:00:00.000Z' });
    assert.equal(verifyClientEsignPacket(signed, DOC, { now: NOW }).valid, true);
    const cert = signed.certificates[0]!;
    const forged = { ...signed, certificates: [{ ...cert, signerName: 'Mallory' }] };
    assert.equal(verifyClientEsignPacket(forged, DOC, { now: NOW }).valid, false);
    const nullCert = { ...signed, certificates: [null as never] };
    assert.equal(verifyClientEsignPacket(nullCert, DOC, { now: NOW }).valid, false);
  });
});

describe('bounded safe byte reads', () => {
  it('reads bytes, returns null when missing, and rejects symlinks, directories, and oversized files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-bytes-'));
    const file = join(dir, 'doc.bin');
    writeFileSync(file, Buffer.from([0, 255, 1]));
    assert.deepEqual([...(readSafeBytesOrNull(file) ?? [])], [0, 255, 1]);
    assert.equal(readSafeBytesOrNull(join(dir, 'missing.bin')), null);
    const link = join(dir, 'link.bin');
    symlinkSync(file, link);
    assert.throws(() => readSafeBytesOrNull(link));
    const sub = join(dir, 'sub');
    mkdirSync(sub);
    assert.throws(() => readSafeBytesOrNull(sub));
    assert.throws(() => readSafeBytesOrNull(file, 2));
  });
});
