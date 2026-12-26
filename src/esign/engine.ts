/**
 * Native IRS Pub 1345 Tamper-Evident E-Sign Engine.
 * Enforces SHA-256 document binding, chained Pub 1345 audit trail,
 * in-person photo-ID verification, and IRS 3-attempt KBA cap with handwritten fallback.
 */
import { createHash, randomUUID } from 'node:crypto';
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import type { TaxYear } from '../tax-packs/types.ts';
import type {
  AuthorizationFormType,
  EsignPacket,
  InPersonPhotoIdRecord,
  KbaAdapter,
  KbaAnswerSubmission,
  Pub1345AuditEntry,
  SignerVerificationMethod,
} from './types.ts';

/** Constant `IRS_KBA_MAX_ATTEMPTS`. */
export const IRS_KBA_MAX_ATTEMPTS = 3 as const;

function sha256(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

function hashAuditEntry(base: Omit<Pub1345AuditEntry, 'entryHash'>): string {
  return sha256(JSON.stringify(base));
}

function computeSealHash(packet: Omit<EsignPacket, 'sealHash'>): string {
  return sha256(JSON.stringify(packet));
}

function appendAudit(
  trail: readonly Pub1345AuditEntry[],
  entry: Omit<Pub1345AuditEntry, 'sequence' | 'previousEntryHash' | 'entryHash'>,
): readonly Pub1345AuditEntry[] {
  const prev = trail.length > 0 ? trail[trail.length - 1]?.entryHash ?? 'GENESIS' : 'GENESIS';
  const base: Omit<Pub1345AuditEntry, 'entryHash'> = {
    sequence: trail.length + 1,
    ...entry,
    previousEntryHash: prev,
  };
  return [...trail, { ...base, entryHash: hashAuditEntry(base) }];
}

function sealPacket(base: Omit<EsignPacket, 'sealHash'> & { sealHash?: string }): EsignPacket {
  const clean: Omit<EsignPacket, 'sealHash'> & { sealHash?: string } = { ...base };
  delete clean.sealHash;
  return { ...clean, sealHash: computeSealHash(clean) };
}

/** Operation `createEsignPacket`. */
export function createEsignPacket(input: {
  readonly formType: AuthorizationFormType;
  readonly taxYear: TaxYear;
  readonly taxpayerName: string;
  readonly preparerEfin: string;
  readonly preparerName: string;
  readonly agiOrTotalIncomeCents: Cents;
  readonly totalTaxCents: Cents;
  readonly refundOrOwedCents: Cents;
  readonly returnDocumentHash: string;
  readonly ipAddress?: string;
}): EsignPacket {
  const base: Omit<EsignPacket, 'sealHash'> = {
    schemaVersion: '1.0.0',
    packetId: randomUUID(),
    formType: input.formType,
    taxYear: input.taxYear,
    taxpayerName: input.taxpayerName.trim(),
    preparerEfin: input.preparerEfin.trim(),
    preparerName: input.preparerName.trim(),
    agiOrTotalIncomeCents: input.agiOrTotalIncomeCents,
    totalTaxCents: input.totalTaxCents,
    refundOrOwedCents: input.refundOrOwedCents,
    returnDocumentHash: input.returnDocumentHash,
    status: 'draft',
    verificationMethod: null,
    kbaAttemptsUsed: 0,
    kbaMaxAttempts: IRS_KBA_MAX_ATTEMPTS,
    photoIdRecord: null,
    signatureText: null,
    signedAt: null,
    auditTrail: appendAudit([], {
      event: 'PACKET_CREATED',
      signerName: input.taxpayerName.trim(),
      timestamp: new Date().toISOString(),
      ipAddress: input.ipAddress ?? '127.0.0.1',
      method: 'in-person-photo-id',
      returnDocumentHash: input.returnDocumentHash,
    }),
  };
  return sealPacket(base);
}

/** Sign a Form 8879 packet in person after verifying government photo ID locally. */
export function signInPersonWithPhotoId(
  packet: EsignPacket,
  input: {
    readonly photoId: InPersonPhotoIdRecord;
    readonly signatureText: string;
    readonly ipAddress?: string;
  },
): EsignPacket {
  if (!verifyEsignPacket(packet)) {
    fail('INVALID_INPUT', 'Cannot sign tampered e-sign packet.');
  }
  const now = new Date().toISOString();
  const trail = appendAudit(packet.auditTrail, {
    event: `SIGNED_IN_PERSON_ID_${input.photoId.idType}`,
    signerName: packet.taxpayerName,
    timestamp: now,
    ipAddress: input.ipAddress ?? '127.0.0.1',
    method: 'in-person-photo-id',
    returnDocumentHash: packet.returnDocumentHash,
  });
  return sealPacket({
    ...packet,
    status: 'signed',
    verificationMethod: 'in-person-photo-id',
    photoIdRecord: input.photoId,
    signatureText: input.signatureText.trim(),
    signedAt: now,
    auditTrail: trail,
  });
}

/** Run one remote KBA verification attempt; locks to handwritten-fallback on the 3rd failure (IRS Pub 1345). */
export async function runRemoteKbaAttempt(
  packet: EsignPacket,
  adapter: KbaAdapter,
  submission: KbaAnswerSubmission,
  options: { readonly signatureText: string; readonly ipAddress: string },
): Promise<EsignPacket> {
  if (!verifyEsignPacket(packet)) {
    fail('INVALID_INPUT', 'Cannot run KBA on tampered e-sign packet.');
  }
  if (packet.status === 'handwritten-required' || packet.kbaAttemptsUsed >= IRS_KBA_MAX_ATTEMPTS) {
    fail('KBA_LOCKED', 'IRS Pub 1345 3-attempt KBA limit reached. Taxpayer must sign Form 8879 with a handwritten signature.');
  }
  const outcome = await adapter.verifyAnswers(submission);
  const attempts = packet.kbaAttemptsUsed + 1;
  const now = new Date().toISOString();

  if (outcome.passed) {
    const trail = appendAudit(packet.auditTrail, {
      event: `SIGNED_REMOTE_KBA_${outcome.providerName}_${outcome.referenceId}`,
      signerName: packet.taxpayerName,
      timestamp: now,
      ipAddress: options.ipAddress,
      method: 'remote-kba',
      returnDocumentHash: packet.returnDocumentHash,
    });
    return sealPacket({
      ...packet,
      status: 'signed',
      verificationMethod: 'remote-kba',
      kbaAttemptsUsed: attempts,
      signatureText: options.signatureText.trim(),
      signedAt: now,
      auditTrail: trail,
    });
  }

  return recordKbaFailure(packet, attempts, now, options.ipAddress);
}

function recordKbaFailure(packet: EsignPacket, attempts: number, now: string, ipAddress: string): EsignPacket {
  const exhausted = attempts >= IRS_KBA_MAX_ATTEMPTS;
  const method: SignerVerificationMethod = exhausted ? 'handwritten-fallback' : 'remote-kba';
  const trail = appendAudit(packet.auditTrail, {
    event: exhausted ? 'KBA_FAILED_3X_HANDWRITTEN_FALLBACK' : `KBA_FAILED_ATTEMPT_${attempts}`,
    signerName: packet.taxpayerName,
    timestamp: now,
    ipAddress,
    method,
    returnDocumentHash: packet.returnDocumentHash,
  });
  return sealPacket({
    ...packet,
    status: exhausted ? 'handwritten-required' : 'kba-pending',
    verificationMethod: exhausted ? 'handwritten-fallback' : null,
    kbaAttemptsUsed: attempts,
    auditTrail: trail,
  });
}

function isValidAuditEntry(entry: Pub1345AuditEntry, expectedSeq: number, expectedPrev: string): boolean {
  const { entryHash, ...entryBase } = entry;
  if (entry.sequence !== expectedSeq || entry.previousEntryHash !== expectedPrev) return false;
  return hashAuditEntry(entryBase) === entryHash;
}

/** Verify cryptographic seal and full chained IRS Pub 1345 audit trail. */
export function verifyEsignPacket(packet: EsignPacket): boolean {
  const { sealHash, ...rest } = packet;
  if (computeSealHash(rest) !== sealHash) return false;
  let expectedPrev = 'GENESIS';
  for (let i = 0; i < packet.auditTrail.length; i += 1) {
    const entry = packet.auditTrail[i];
    if (!entry || !isValidAuditEntry(entry, i + 1, expectedPrev)) return false;
    expectedPrev = entry.entryHash;
  }
  return true;
}
