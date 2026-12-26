/**
 * Unified e-sign verification entry point.
 * Legacy Pub 1345 packets: verifyEsignPacket(packet) -> boolean (seal + audit chain).
 * Client e-signature packets: verifyEsignPacket(packet, currentDocumentBytes, options?) -> fail-closed result.
 */
import { verifyEsignPacket as verifyLegacyEsignPacket } from './engine.ts';
import type { EsignPacket } from './types.ts';
import { verifyClientEsignPacket } from './packet-engine.ts';
import type { ClientEsignPacket, ClientEsignVerification } from './packet-types.ts';

/** Options for client e-signature packet verification. */
export interface VerifyClientEsignOptions {
  readonly now?: string;
}

/** Verify the seal and audit chain of a legacy Pub 1345 e-sign packet. */
export function verifyEsignPacket(packet: EsignPacket | ClientEsignPacket): boolean | ClientEsignVerification;
/** Verify a client e-signature packet against the current document bytes (fail-closed). */
export function verifyEsignPacket(
  packet: EsignPacket | ClientEsignPacket,
  currentDocumentBytes: Uint8Array | string,
  options?: VerifyClientEsignOptions,
): ClientEsignVerification;
/** Dispatch legacy boolean verification or fail-closed client packet verification. */
export function verifyEsignPacket(
  packet: EsignPacket | ClientEsignPacket,
  currentDocumentBytes?: Uint8Array | string,
  options?: VerifyClientEsignOptions,
): boolean | ClientEsignVerification {
  if (currentDocumentBytes === undefined) {
    if ('schema' in packet) {
      return { valid: false, reasons: ['current document bytes are required to verify a client e-signature packet'], signedRoles: [], missingRoles: [] };
    }
    return verifyLegacyEsignPacket(packet);
  }
  return verifyClientEsignPacket(packet as ClientEsignPacket, currentDocumentBytes, options ?? {});
}
