/**
 * Zero-SaaS client e-signature packet types (Form 8879, engagement letters,
 * IRC section 7216 consents, Louisiana IT-8453).
 */

/** Document kinds a client e-signature packet can bind to. */
export type ClientEsignDocumentKind = 'form_8879' | 'engagement_letter' | 'irc_7216_consent' | 'la_8453';

/** Signer slots on a packet. */
export type ClientSignerRole = 'taxpayer' | 'spouse';

/** Identity verification method recorded with a client signature. */
export type ClientIdentityMethod = 'in_person' | 'knowledge_based' | 'prior_year_agi' | 'returning_client_pin';

/** Required signer slot declared when the packet is created. */
export interface ClientSignerSlot {
  readonly role: ClientSignerRole;
  readonly name: string;
}

/** Practitioner PIN fields (IRS Pub 1345): 5-digit ERO PIN and optional 5-digit taxpayer Self-Select PIN. */
export interface PractitionerPinFields {
  readonly eroPin: string;
  readonly taxpayerSelfSelectPin?: string;
  readonly spouseSelfSelectPin?: string;
}

/** One hash-chained signature certificate entry. */
export interface ClientSignatureCertificate {
  readonly sequence: number;
  readonly role: ClientSignerRole;
  readonly signerName: string;
  readonly esignConsent: true;
  readonly identityMethod: ClientIdentityMethod;
  readonly signedAt: string;
  readonly deviceNote: string | null;
  readonly documentSha256: string;
  readonly previousEntryHash: string;
  readonly entryHash: string;
}

/** Revocation record. */
export interface ClientEsignRevocation {
  readonly revokedAt: string;
  readonly revokedBy: string;
  readonly reason: string;
}

/** Portable tamper-evident client e-signature packet. */
export interface ClientEsignPacket {
  readonly schema: 'sovereign.client-esign-packet.v1';
  readonly packetId: string;
  readonly documentKind: ClientEsignDocumentKind;
  readonly documentSha256: string;
  readonly documentByteLength: number;
  readonly signers: readonly ClientSignerSlot[];
  /** True for married-filing-jointly returns; the spouse slot is then mandatory. */
  readonly jointFiling: boolean;
  readonly pins: PractitionerPinFields;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly certificates: readonly ClientSignatureCertificate[];
  readonly revocation: ClientEsignRevocation | null;
  readonly sealHash: string;
}

/** Input for creating an unsigned packet. */
export interface CreateClientEsignPacketInput {
  readonly documentKind: ClientEsignDocumentKind;
  readonly documentBytes: Uint8Array | string;
  readonly signers: readonly ClientSignerSlot[];
  /** True for married-filing-jointly returns; the spouse slot is then mandatory. */
  readonly jointFiling?: boolean;
  readonly pins: PractitionerPinFields;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly packetId?: string;
}

/** Input for recording one client signature. */
export interface RecordClientSignatureInput {
  readonly role: ClientSignerRole;
  readonly signerName: string;
  readonly esignConsent: boolean;
  readonly identityMethod: ClientIdentityMethod;
  readonly signedAt: string;
  readonly deviceNote?: string;
  /** Self-Select PIN entered by the signer, when the PIN method is used. */
  readonly selfSelectPin?: string;
}

/** Verification outcome; `valid` is true only when every check passes. */
export interface ClientEsignVerification {
  readonly valid: boolean;
  readonly reasons: readonly string[];
  readonly signedRoles: readonly ClientSignerRole[];
  readonly missingRoles: readonly ClientSignerRole[];
}
