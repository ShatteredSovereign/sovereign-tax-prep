import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createClientEsignPacket,
  createEsignPacket,
  evaluateEfileSignaturePreflight,
  hashDocumentBytes,
  recordClientSignature,
  revokeClientEsignPacket,
  signInPersonWithPhotoId,
  verifyClientEsignPacket,
  verifyEsignPacket,
  type ClientEsignPacket,
  type CreateClientEsignPacketInput,
} from '../src/index.ts';

const DOC = 'Form 8879 for Jane Doe, TY2025. AGI 100,000.';
const NOW = '2026-03-01T12:00:00.000Z';

function input(over: Partial<CreateClientEsignPacketInput> = {}): CreateClientEsignPacketInput {
  return {
    documentKind: 'form_8879',
    documentBytes: DOC,
    signers: [{ role: 'taxpayer', name: 'Jane Doe' }, { role: 'spouse', name: 'John Doe' }],
    pins: { eroPin: '12345', taxpayerSelfSelectPin: '54321', spouseSelfSelectPin: '67890' },
    createdAt: '2026-02-01T00:00:00.000Z',
    expiresAt: '2026-04-15T00:00:00.000Z',
    packetId: 'pkt-1',
    ...over,
  };
}

function signBoth(p: ClientEsignPacket): ClientEsignPacket {
  const a = recordClientSignature(p, { role: 'taxpayer', signerName: 'Jane Doe', esignConsent: true, identityMethod: 'in_person', signedAt: '2026-02-02T10:00:00.000Z', deviceNote: 'Office PC 3' });
  return recordClientSignature(a, { role: 'spouse', signerName: 'John Doe', esignConsent: true, identityMethod: 'prior_year_agi', signedAt: '2026-02-03T10:00:00.000Z' });
}

describe('client e-signature packets', () => {
  it('creates, signs, and verifies a joint packet', () => {
    const p = createClientEsignPacket(input());
    assert.equal(p.documentSha256, hashDocumentBytes(DOC));
    assert.equal(p.certificates.length, 0);
    const signed = signBoth(p);
    const v = verifyEsignPacket(signed, DOC, { now: NOW });
    assert.equal(v.valid, true);
    assert.deepEqual(v.signedRoles, ['taxpayer', 'spouse']);
    const bytes = verifyClientEsignPacket(signed, Buffer.from(DOC, 'utf8'), { now: NOW });
    assert.equal(bytes.valid, true);
    assert.equal(verifyClientEsignPacket(signed, DOC, { now: NOW }).valid, true);
  });

  it('fails closed when the document changes by one byte', () => {
    const signed = signBoth(createClientEsignPacket(input()));
    const v = verifyEsignPacket(signed, DOC + '.', { now: NOW });
    assert.equal(v.valid, false);
    assert.ok(v.reasons.some((r) => r.includes('document altered')));
  });

  it('fails closed when the spouse signature is missing on MFJ', () => {
    const p = createClientEsignPacket(input());
    const one = recordClientSignature(p, { role: 'taxpayer', signerName: 'Jane Doe', esignConsent: true, identityMethod: 'knowledge_based', signedAt: '2026-02-02T10:00:00.000Z' });
    const v = verifyEsignPacket(one, DOC, { now: NOW });
    assert.equal(v.valid, false);
    assert.deepEqual(v.missingRoles, ['spouse']);
  });

  it('fails closed when expired, revoked, or verified at an invalid time', () => {
    const signed = signBoth(createClientEsignPacket(input()));
    assert.equal(verifyEsignPacket(signed, DOC, { now: '2026-04-15T00:00:00.000Z' }).valid, false);
    assert.equal(verifyEsignPacket(signed, DOC, { now: 'not-a-date' }).valid, false);
    const revoked = revokeClientEsignPacket(signed, { revokedAt: NOW, revokedBy: 'partner-a', reason: 'Client withdrew' });
    const v = verifyEsignPacket(revoked, DOC, { now: NOW });
    assert.equal(v.valid, false);
    assert.ok(v.reasons.includes('packet revoked'));
    assert.throws(() => revokeClientEsignPacket(revoked, { revokedAt: NOW, revokedBy: 'a', reason: 'again' }));
    assert.throws(() => recordClientSignature(revoked, { role: 'taxpayer', signerName: 'Jane Doe', esignConsent: true, identityMethod: 'in_person', signedAt: NOW }));
  });

  it('detects packet and certificate tampering', () => {
    const signed = signBoth(createClientEsignPacket(input()));
    const renamed = { ...signed, expiresAt: '2027-01-01T00:00:00.000Z' };
    assert.equal(verifyEsignPacket(renamed, DOC, { now: NOW }).valid, false);
    const cert = signed.certificates[0]!;
    const edited = { ...signed, certificates: [{ ...cert, signerName: 'Mallory' }, signed.certificates[1]!] };
    assert.ok(verifyEsignPacket(edited, DOC, { now: NOW }).reasons.some((r) => r.includes('certificate chain broken')));
    const rebound = { ...signed, certificates: [{ ...cert, documentSha256: 'a'.repeat(64) }, signed.certificates[1]!] };
    assert.equal(verifyEsignPacket(rebound, DOC, { now: NOW }).valid, false);
    const schema = { ...signed, schema: 'other' as never };
    assert.ok(verifyEsignPacket(schema, DOC, { now: NOW }).reasons.includes('unknown packet schema'));
    const badConsent = { ...signed, certificates: [{ ...cert, esignConsent: false as never }, signed.certificates[1]!] };
    assert.equal(verifyEsignPacket(badConsent, DOC, { now: NOW }).valid, false);
    const late = { ...signed, certificates: [{ ...cert, signedAt: '2026-05-01T00:00:00.000Z' }, signed.certificates[1]!] };
    assert.equal(verifyEsignPacket(late, DOC, { now: NOW }).valid, false);
    assert.equal(verifyClientEsignPacket(null as never, DOC).valid, false);
    assert.equal(verifyClientEsignPacket({ certificates: 'x' } as never, DOC).valid, false);
    const noCerts = { ...signed, certificates: null as never };
    assert.equal(verifyClientEsignPacket(noCerts, DOC).valid, false);
    assert.equal((verifyEsignPacket(signed) as { valid: boolean }).valid, false);
    assert.throws(() => recordClientSignature(renamed, { role: 'taxpayer', signerName: 'Jane Doe', esignConsent: true, identityMethod: 'in_person', signedAt: NOW }));
    assert.throws(() => revokeClientEsignPacket(renamed, { revokedAt: NOW, revokedBy: 'a', reason: 'b' }));
  });

  it('rejects invalid creation and signature inputs', () => {
    assert.throws(() => createClientEsignPacket(input({ documentKind: 'w9' as never })));
    assert.throws(() => createClientEsignPacket(input({ expiresAt: '2026-01-01T00:00:00.000Z' })));
    assert.throws(() => createClientEsignPacket(input({ createdAt: 'bad' })));
    assert.throws(() => createClientEsignPacket(input({ pins: { eroPin: '1234' } })));
    assert.throws(() => createClientEsignPacket(input({ pins: { eroPin: '00000' } })));
    assert.throws(() => createClientEsignPacket(input({ pins: null as never })));
    assert.throws(() => createClientEsignPacket(input({ pins: { eroPin: '12345', taxpayerSelfSelectPin: 'abcde' } })));
    assert.throws(() => createClientEsignPacket(input({ signers: [] })));
    assert.throws(() => createClientEsignPacket(input({ signers: [{ role: 'spouse', name: 'John Doe' }] })));
    assert.throws(() => createClientEsignPacket(input({ signers: [{ role: 'taxpayer', name: 'A' }, { role: 'taxpayer', name: 'B' }] })));
    assert.throws(() => createClientEsignPacket(input({ signers: [{ role: 'ero' as never, name: 'A' }] })));
    assert.throws(() => createClientEsignPacket(input({ signers: [{ role: 'taxpayer', name: 'Ja\u200bne' }] })));
    assert.throws(() => createClientEsignPacket(input({ signers: [{ role: 'taxpayer', name: 7 as never }] })));
    assert.throws(() => hashDocumentBytes(42 as never));
    assert.throws(() => hashDocumentBytes(new Uint8Array(33_554_433)));
    const auto = createClientEsignPacket(input({ packetId: undefined, documentBytes: Buffer.from(DOC) }));
    assert.ok(auto.packetId.length > 10);
    const p = createClientEsignPacket(input());
    const base = { role: 'taxpayer' as const, signerName: 'Jane Doe', esignConsent: true, identityMethod: 'in_person' as const, signedAt: '2026-02-02T10:00:00.000Z' };
    assert.throws(() => recordClientSignature(p, { ...base, esignConsent: false }));
    assert.throws(() => recordClientSignature(p, { ...base, identityMethod: 'sms' as never }));
    assert.throws(() => recordClientSignature(p, { ...base, role: 'ero' as never }));
    assert.throws(() => recordClientSignature(p, { ...base, signerName: 'John Doe' }));
    assert.throws(() => recordClientSignature(p, { ...base, signedAt: 'bad' }));
    assert.throws(() => recordClientSignature(p, { ...base, signedAt: '2026-01-01T00:00:00.000Z' }));
    assert.throws(() => recordClientSignature(p, { ...base, signedAt: '2026-04-15T00:00:00.000Z' }));
    const signed = recordClientSignature(p, base);
    assert.throws(() => recordClientSignature(signed, base));
    assert.throws(() => recordClientSignature(signed, { ...base, role: 'spouse', signerName: 'John Doe', signedAt: '2026-02-01T10:00:00.000Z' }));
    assert.throws(() => recordClientSignature(p, { ...base, identityMethod: 'returning_client_pin', selfSelectPin: '11111' }));
    const pinOk = recordClientSignature(p, { ...base, identityMethod: 'returning_client_pin', selfSelectPin: '54321' });
    assert.equal(pinOk.certificates.length, 1);
    const spousePin = recordClientSignature(pinOk, { ...base, role: 'spouse', signerName: 'John Doe', identityMethod: 'returning_client_pin', selfSelectPin: '67890', signedAt: '2026-02-03T00:00:00.000Z' });
    assert.equal(verifyEsignPacket(spousePin, DOC, { now: NOW }).valid, true);
    const solo = createClientEsignPacket(input({ signers: [{ role: 'taxpayer', name: 'Jane Doe' }], pins: { eroPin: '12345' } }));
    assert.throws(() => recordClientSignature(solo, { ...base, identityMethod: 'returning_client_pin', selfSelectPin: '54321' }));
  });

  it('keeps the legacy boolean verifier working', () => {
    const pkt = signInPersonWithPhotoId(
      createEsignPacket({ formType: '8879', taxYear: 2025, taxpayerName: 'T', preparerEfin: '720001', preparerName: 'CPA', agiOrTotalIncomeCents: 1, totalTaxCents: 1, refundOrOwedCents: 0, returnDocumentHash: 'h' }),
      { photoId: { idType: 'passport', issuingAuthority: 'US', idLastFour: '1234', verifiedByPreparer: 'CPA' }, signatureText: '/s/ T' },
    );
    assert.equal(verifyEsignPacket(pkt), true);
    assert.equal(verifyEsignPacket(pkt, DOC).valid, false);
  });

  it('blocks e-file readiness unless the 8879 packet verifies', () => {
    const signed = signBoth(createClientEsignPacket(input()));
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: false }).ready, true);
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: 'yes' as never }).ready, false);
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: true }).ready, false);
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: true, packet: signed }).ready, false);
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: true, packet: signed, currentDocumentBytes: DOC, now: NOW }).ready, true);
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: true, packet: signed, currentDocumentBytes: DOC + 'x', now: NOW }).ready, false);
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: true, packet: signed, currentDocumentBytes: DOC, expectedDocumentKind: 'engagement_letter', now: NOW }).ready, false);
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: true, packet: signed, currentDocumentBytes: DOC, expectedDocumentKind: 'la_8453', now: NOW }).ready, false);
    const la = signBoth(createClientEsignPacket(input({ documentKind: 'la_8453' })));
    assert.equal(evaluateEfileSignaturePreflight({ requiresSignatureAuthorization: true, packet: la, currentDocumentBytes: DOC, expectedDocumentKind: 'la_8453', now: NOW }).ready, true);
    const letter = createClientEsignPacket(input({ documentKind: 'engagement_letter', signers: [{ role: 'taxpayer', name: 'Jane Doe' }] }));
    assert.equal(letter.documentKind, 'engagement_letter');
    const consent = createClientEsignPacket(input({ documentKind: 'irc_7216_consent' }));
    assert.equal(consent.documentKind, 'irc_7216_consent');
  });
});
