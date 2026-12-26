/**
 * Native IRS Pub 1345 E-Sign Engine Types (Form 8879 / 8878 / 8879-S / 8879-PE / 8879-CORP).
 */
import type { Cents } from '../core/money.ts';
import type { TaxYear } from '../tax-packs/types.ts';

/** Type `AuthorizationFormType`. */
export type AuthorizationFormType = '8879' | '8878' | '8879-S' | '8879-PE' | '8879-CORP';

/** Type `SignerVerificationMethod`. */
export type SignerVerificationMethod =
  | 'in-person-photo-id'
  | 'remote-kba'
  | 'self-select-pin'
  | 'handwritten-fallback';

/** Type `EsignPacketStatus`. */
export type EsignPacketStatus = 'draft' | 'kba-pending' | 'signed' | 'handwritten-required';

/** Type `InPersonPhotoIdRecord`. */
export interface InPersonPhotoIdRecord {
  readonly idType: 'drivers-license' | 'passport' | 'state-id' | 'military-id';
  readonly issuingAuthority: string;
  readonly idLastFour: string;
  readonly verifiedByPreparer: string;
}

/** Type `KbaAnswerSubmission`. */
export interface KbaAnswerSubmission {
  readonly challengeId: string;
  readonly answers: readonly string[];
}

/** Type `KbaVerificationOutcome`. */
export interface KbaVerificationOutcome {
  readonly passed: boolean;
  readonly providerName: string;
  readonly referenceId: string;
}

/** Pluggable KBA adapter (bring-your-own credit-bureau soft-inquiry provider for remote Form 8879). */
export interface KbaAdapter {
  readonly providerName: string;
  readonly verifyAnswers: (submission: KbaAnswerSubmission) => Promise<KbaVerificationOutcome>;
}

/** Type `Pub1345AuditEntry`. */
export interface Pub1345AuditEntry {
  readonly sequence: number;
  readonly event: string;
  readonly signerName: string;
  readonly timestamp: string;
  readonly ipAddress: string;
  readonly method: SignerVerificationMethod;
  readonly returnDocumentHash: string;
  readonly previousEntryHash: string;
  readonly entryHash: string;
}

/** Type `EsignPacket`. */
export interface EsignPacket {
  readonly schemaVersion: '1.0.0';
  readonly packetId: string;
  readonly formType: AuthorizationFormType;
  readonly taxYear: TaxYear;
  readonly taxpayerName: string;
  readonly preparerEfin: string;
  readonly preparerName: string;
  readonly agiOrTotalIncomeCents: Cents;
  readonly totalTaxCents: Cents;
  readonly refundOrOwedCents: Cents;
  readonly returnDocumentHash: string;
  readonly status: EsignPacketStatus;
  readonly verificationMethod: SignerVerificationMethod | null;
  readonly kbaAttemptsUsed: number;
  readonly kbaMaxAttempts: 3;
  readonly photoIdRecord: InPersonPhotoIdRecord | null;
  readonly signatureText: string | null;
  readonly signedAt: string | null;
  readonly auditTrail: readonly Pub1345AuditEntry[];
  readonly sealHash: string;
}
