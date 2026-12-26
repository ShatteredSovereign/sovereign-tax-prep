/**
 * E-file readiness preflight: a return that requires Form 8879 (or LA IT-8453)
 * cannot be e-file ready unless its client e-signature packet verifies.
 */
import type { ClientEsignDocumentKind, ClientEsignPacket, ClientEsignVerification } from './packet-types.ts';
import { verifyClientEsignPacket } from './packet-engine.ts';

/** Input for the e-file signature preflight. */
export interface EfileSignaturePreflightInput {
  readonly requiresSignatureAuthorization: boolean;
  readonly expectedDocumentKind?: ClientEsignDocumentKind;
  readonly packet?: ClientEsignPacket | null;
  readonly currentDocumentBytes?: Uint8Array | string;
  readonly now?: string;
}

/** Preflight result; `ready` is false whenever a required signature is not verified. */
export interface EfileSignaturePreflightResult {
  readonly ready: boolean;
  readonly reasons: readonly string[];
  readonly verification: ClientEsignVerification | null;
}

const SIGNATURE_KINDS: ReadonlySet<string> = new Set(['form_8879', 'la_8453']);

function documentKindProblem(packet: ClientEsignPacket, expected: ClientEsignDocumentKind): string | null {
  if (!SIGNATURE_KINDS.has(expected)) return `${expected} is not an e-file signature authorization`;
  if (packet.documentKind !== expected) return `packet is for ${packet.documentKind}, expected ${expected}`;
  return null;
}

function blocked(reason: string): EfileSignaturePreflightResult {
  return { ready: false, reasons: [reason], verification: null };
}

/** Fail-closed e-file readiness check for signature authorizations. */
export function evaluateEfileSignaturePreflight(input: EfileSignaturePreflightInput): EfileSignaturePreflightResult {
  const flag: unknown = input.requiresSignatureAuthorization;
  if (flag !== true) {
    return flag === false
      ? { ready: true, reasons: [], verification: null }
      : blocked('requiresSignatureAuthorization must be boolean');
  }
  const packet = input.packet;
  const bytes = input.currentDocumentBytes;
  if (!packet) return blocked('signature authorization packet missing');
  if (bytes === undefined) return blocked('current signature authorization document bytes missing');
  const kindProblem = documentKindProblem(packet, input.expectedDocumentKind ?? 'form_8879');
  if (kindProblem !== null) return blocked(kindProblem);
  const verification = verifyClientEsignPacket(packet, bytes, input.now !== undefined ? { now: input.now } : {});
  return { ready: verification.valid, reasons: verification.reasons, verification };
}
