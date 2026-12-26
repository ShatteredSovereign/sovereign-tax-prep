/** Client e-signature packet API re-exports used by the CLI and public index. */
export {
  CLIENT_ESIGN_PACKET_SCHEMA,
  createClientEsignPacket,
  hashDocumentBytes,
  recordClientSignature,
  revokeClientEsignPacket,
  verifyClientEsignPacket,
} from './packet-engine.ts';
export { evaluateEfileSignaturePreflight, type EfileSignaturePreflightInput, type EfileSignaturePreflightResult } from './preflight.ts';
export { verifyEsignPacket, type VerifyClientEsignOptions } from './verify.ts';
export type {
  ClientEsignDocumentKind,
  ClientEsignPacket,
  ClientEsignRevocation,
  ClientEsignVerification,
  ClientIdentityMethod,
  ClientSignatureCertificate,
  ClientSignerRole,
  ClientSignerSlot,
  CreateClientEsignPacketInput,
  PractitionerPinFields,
  RecordClientSignatureInput,
} from './packet-types.ts';
