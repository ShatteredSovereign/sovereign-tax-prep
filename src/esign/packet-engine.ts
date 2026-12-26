/**
 * Zero-SaaS client e-signature packet engine.
 * Binds each signature to the exact SHA-256 of the document bytes, chains signature
 * certificates, and verifies fail-closed against the current document bytes.
 * Tamper-evident, not a substitute for a qualified trust-service signature.
 */
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { canonicalJson } from '../compliance/consent/consent-record.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type {
  ClientEsignPacket,
  ClientEsignVerification,
  ClientSignatureCertificate,
  ClientSignerRole,
  ClientSignerSlot,
  CreateClientEsignPacketInput,
  PractitionerPinFields,
  RecordClientSignatureInput,
} from './packet-types.ts';

/** Schema tag for client e-signature packets. */
export const CLIENT_ESIGN_PACKET_SCHEMA = 'sovereign.client-esign-packet.v1' as const;

const GENESIS = 'GENESIS';
const PIN_RE = /^\d{5}$/;
const SHA_RE = /^[a-f0-9]{64}$/;
const MAX_DOCUMENT_BYTES = 33_554_432;
const MAX_NOTE = 500;
const MAX_TIMESTAMP_CHARS = 40;
const MAX_TEXT_CHARS = 200;
const DOCUMENT_KINDS: ReadonlySet<string> = new Set(['form_8879', 'engagement_letter', 'irc_7216_consent', 'la_8453']);
const IDENTITY_METHODS: ReadonlySet<string> = new Set(['in_person', 'knowledge_based', 'prior_year_agi', 'returning_client_pin']);
const ROLES: ReadonlySet<string> = new Set(['taxpayer', 'spouse']);

/** SHA-256 hex digest of exact document bytes (strings are encoded as UTF-8). */
export function hashDocumentBytes(bytes: Uint8Array | string): string {
  if (typeof bytes !== 'string' && !(bytes instanceof Uint8Array)) {
    fail('INVALID_INPUT', 'Document must be bytes or a string');
  }
  const buf = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes;
  if (buf.byteLength > MAX_DOCUMENT_BYTES) fail('INVALID_INPUT', 'Document exceeds 32 MiB limit');
  return createHash('sha256').update(buf).digest('hex');
}

function byteLength(bytes: Uint8Array | string): number {
  return typeof bytes === 'string' ? Buffer.byteLength(bytes, 'utf8') : bytes.byteLength;
}

function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  if (!SHA_RE.test(a) || !SHA_RE.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function parseTimestamp(value: unknown): number {
  if (typeof value !== 'string' || value.length > MAX_TIMESTAMP_CHARS) return Number.NaN;
  return Date.parse(value);
}

function assertTimestamp(value: string, label: string): string {
  if (!Number.isFinite(parseTimestamp(value))) fail('INVALID_INPUT', `${label} must be a valid ISO-8601 timestamp`);
  return value;
}

function cleanText(value: unknown, label: string, max = MAX_TEXT_CHARS): string {
  if (typeof value !== 'string') fail('INVALID_INPUT', `${label} must be a string`);
  const clean = sanitizeText(value);
  if (clean.length === 0 || clean.length > max || clean !== value.trim()) {
    fail('INVALID_INPUT', `${label} must be 1-${max} visible characters without hidden characters`);
  }
  return clean;
}

function assertPin(pin: unknown, label: string): string {
  if (typeof pin !== 'string' || !PIN_RE.test(pin) || pin === '00000') {
    fail('INVALID_INPUT', `${label} must be a 5-digit PIN other than 00000`);
  }
  return pin;
}

function normalizePins(pins: PractitionerPinFields): PractitionerPinFields {
  if ((pins as unknown) === null || typeof pins !== 'object') fail('INVALID_INPUT', 'pins are required');
  return {
    eroPin: assertPin(pins.eroPin, 'eroPin'),
    ...(pins.taxpayerSelfSelectPin !== undefined ? { taxpayerSelfSelectPin: assertPin(pins.taxpayerSelfSelectPin, 'taxpayerSelfSelectPin') } : {}),
    ...(pins.spouseSelfSelectPin !== undefined ? { spouseSelfSelectPin: assertPin(pins.spouseSelfSelectPin, 'spouseSelfSelectPin') } : {}),
  };
}

function normalizeSigners(signers: readonly ClientSignerSlot[]): readonly ClientSignerSlot[] {
  if (!Array.isArray(signers) || signers.length === 0 || signers.length > 2) {
    fail('INVALID_INPUT', 'signers must list the taxpayer and optionally the spouse');
  }
  const roles = new Set<string>();
  const out = (signers as readonly ClientSignerSlot[]).map((slot) => {
    if (!ROLES.has(slot.role)) fail('INVALID_INPUT', `Unknown signer role: ${slot.role}`);
    if (roles.has(slot.role)) fail('INVALID_INPUT', `Duplicate signer role: ${slot.role}`);
    roles.add(slot.role);
    return { role: slot.role, name: cleanText(slot.name, 'signer name') };
  });
  if (!roles.has('taxpayer')) fail('INVALID_INPUT', 'A taxpayer signer slot is required');
  return out;
}

function assertJointHasSpouse(signers: readonly ClientSignerSlot[], jointFiling: boolean): void {
  if (jointFiling && !signers.some((s) => s.role === 'spouse')) {
    fail('INVALID_INPUT', 'Joint returns require a spouse signer slot (both spouses must sign Form 8879)');
  }
}

function sealOf(packet: Omit<ClientEsignPacket, 'sealHash'>): string {
  return sha256Text(canonicalJson(packet));
}

function reseal(packet: ClientEsignPacket): ClientEsignPacket {
  const rest: Partial<ClientEsignPacket> = { ...packet };
  Reflect.deleteProperty(rest, 'sealHash');
  return { ...(rest as Omit<ClientEsignPacket, 'sealHash'>), sealHash: sealOf(rest as Omit<ClientEsignPacket, 'sealHash'>) };
}

function certificateHash(cert: Omit<ClientSignatureCertificate, 'entryHash'>): string {
  return sha256Text(canonicalJson(cert));
}

/** Create an unsigned client e-signature packet bound to the document's SHA-256. */
export function createClientEsignPacket(input: CreateClientEsignPacketInput): ClientEsignPacket {
  if (!DOCUMENT_KINDS.has(input.documentKind)) fail('INVALID_INPUT', `Unknown document kind: ${input.documentKind}`);
  const createdAt = assertTimestamp(input.createdAt, 'createdAt');
  const expiresAt = assertTimestamp(input.expiresAt, 'expiresAt');
  if (parseTimestamp(expiresAt) <= parseTimestamp(createdAt)) fail('INVALID_INPUT', 'expiresAt must be after createdAt');
  const signers = normalizeSigners(input.signers);
  const jointFiling = (input.jointFiling as unknown) === true;
  assertJointHasSpouse(signers, jointFiling);
  const packet: ClientEsignPacket = {
    schema: CLIENT_ESIGN_PACKET_SCHEMA,
    packetId: input.packetId !== undefined ? cleanText(input.packetId, 'packetId') : randomUUID(),
    documentKind: input.documentKind,
    documentSha256: hashDocumentBytes(input.documentBytes),
    documentByteLength: byteLength(input.documentBytes),
    signers,
    jointFiling,
    pins: normalizePins(input.pins),
    createdAt,
    expiresAt,
    certificates: [],
    revocation: null,
    sealHash: '',
  };
  return reseal(packet);
}

function chainBreakIndex(certs: readonly ClientSignatureCertificate[]): number {
  let prev = GENESIS;
  for (let i = 0; i < certs.length; i += 1) {
    const cert = certs[i];
    if (cert === undefined || !isLinkedCertificate(cert, i + 1, prev)) return i;
    prev = cert.entryHash;
  }
  return -1;
}

function isLinkedCertificate(cert: ClientSignatureCertificate, sequence: number, prev: string): boolean {
  if ((cert as unknown) === null || typeof cert !== 'object') return false;
  const { entryHash, ...base } = cert;
  if (cert.sequence !== sequence || cert.previousEntryHash !== prev) return false;
  return typeof entryHash === 'string' && safeEqualHex(certificateHash(base), entryHash);
}

function integrityReasons(packet: ClientEsignPacket): string[] {
  const reasons: string[] = [];
  if ((packet.schema as string) !== CLIENT_ESIGN_PACKET_SCHEMA) reasons.push('unknown packet schema');
  const { sealHash, ...rest } = packet;
  if (typeof sealHash !== 'string' || !safeEqualHex(sealOf(rest), sealHash)) reasons.push('packet seal mismatch (packet altered)');
  const certs: readonly ClientSignatureCertificate[] = Array.isArray(packet.certificates) ? packet.certificates : [];
  const broken = chainBreakIndex(certs);
  if (broken >= 0) reasons.push(`certificate chain broken at sequence ${broken + 1}`);
  return reasons;
}

function slotPin(packet: ClientEsignPacket, role: ClientSignerRole): string | undefined {
  return role === 'spouse' ? packet.pins.spouseSelfSelectPin : packet.pins.taxpayerSelfSelectPin;
}

function assertSignable(packet: ClientEsignPacket, input: RecordClientSignatureInput): ClientSignerSlot {
  if (integrityReasons(packet).length > 0) fail('INVALID_INPUT', 'Cannot sign a tampered e-signature packet');
  if (packet.revocation !== null) fail('INVALID_INPUT', 'Cannot sign a revoked e-signature packet');
  if ((input.esignConsent as unknown) !== true) fail('INVALID_INPUT', 'Explicit ESIGN/UETA electronic-signature consent is required');
  if (!IDENTITY_METHODS.has(input.identityMethod)) fail('INVALID_INPUT', `Unknown identity method: ${input.identityMethod}`);
  const slot = packet.signers.find((s) => s.role === input.role);
  if (!slot) fail('INVALID_INPUT', `No signer slot for role: ${input.role}`);
  if (packet.certificates.some((c) => c.role === input.role)) fail('INVALID_INPUT', `Role ${input.role} has already signed`);
  return slot;
}

function assertSignatureTiming(packet: ClientEsignPacket, signedAt: string): void {
  const t = parseTimestamp(assertTimestamp(signedAt, 'signedAt'));
  if (t < parseTimestamp(packet.createdAt)) fail('INVALID_INPUT', 'signedAt is before packet creation');
  if (t >= parseTimestamp(packet.expiresAt)) fail('INVALID_INPUT', 'Cannot sign an expired e-signature packet');
  const last = packet.certificates[packet.certificates.length - 1];
  if (last && t < parseTimestamp(last.signedAt)) fail('INVALID_INPUT', 'signedAt precedes the previous signature');
}

function assertSelfSelectPin(packet: ClientEsignPacket, input: RecordClientSignatureInput): void {
  if (input.identityMethod !== 'returning_client_pin') return;
  const expected = slotPin(packet, input.role);
  if (expected === undefined || typeof input.selfSelectPin !== 'string' || input.selfSelectPin !== expected) {
    fail('INVALID_INPUT', 'Self-Select PIN does not match the PIN recorded for this signer');
  }
}

/** Record one client signature, binding it to the packet's document SHA-256 in the hash chain. */
export function recordClientSignature(packet: ClientEsignPacket, input: RecordClientSignatureInput): ClientEsignPacket {
  const slot = assertSignable(packet, input);
  const signerName = cleanText(input.signerName, 'signerName');
  if (signerName !== slot.name) fail('INVALID_INPUT', `Signer name does not match the ${input.role} slot`);
  assertSignatureTiming(packet, input.signedAt);
  assertSelfSelectPin(packet, input);
  const deviceNote = input.deviceNote === undefined ? null : cleanText(input.deviceNote, 'deviceNote', MAX_NOTE);
  const prev = packet.certificates[packet.certificates.length - 1]?.entryHash ?? GENESIS;
  const base: Omit<ClientSignatureCertificate, 'entryHash'> = {
    sequence: packet.certificates.length + 1,
    role: input.role,
    signerName,
    esignConsent: true,
    identityMethod: input.identityMethod,
    signedAt: input.signedAt,
    deviceNote,
    documentSha256: packet.documentSha256,
    previousEntryHash: prev,
  };
  const cert: ClientSignatureCertificate = { ...base, entryHash: certificateHash(base) };
  return reseal({ ...packet, certificates: [...packet.certificates, cert] });
}

/** Revoke a packet; verification fails closed afterwards. */
export function revokeClientEsignPacket(
  packet: ClientEsignPacket,
  input: { readonly revokedAt: string; readonly revokedBy: string; readonly reason: string },
): ClientEsignPacket {
  if (integrityReasons(packet).length > 0) fail('INVALID_INPUT', 'Cannot revoke a tampered e-signature packet');
  if (packet.revocation !== null) fail('INVALID_INPUT', 'Packet is already revoked');
  return reseal({
    ...packet,
    revocation: {
      revokedAt: assertTimestamp(input.revokedAt, 'revokedAt'),
      revokedBy: cleanText(input.revokedBy, 'revokedBy'),
      reason: cleanText(input.reason, 'reason', MAX_NOTE),
    },
  });
}

function documentReasons(packet: ClientEsignPacket, currentDocumentBytes: Uint8Array | string): string[] {
  let currentHash: string;
  try {
    currentHash = hashDocumentBytes(currentDocumentBytes);
  } catch {
    // intentional-fallback: unreadable or oversized document bytes fail verification closed.
    return ['current document bytes are unreadable or exceed the size limit'];
  }
  if (!safeEqualHex(currentHash, packet.documentSha256)) {
    return ['document altered after packet creation (SHA-256 mismatch)'];
  }
  return [];
}

function signatureReasons(packet: ClientEsignPacket, nowMs: number): string[] {
  const reasons: string[] = [];
  const expires = parseTimestamp(packet.expiresAt);
  if (!Number.isFinite(expires) || nowMs >= expires) reasons.push('packet expired');
  if (packet.revocation !== null) reasons.push('packet revoked');
  if ((packet.jointFiling as unknown) === true && !packet.signers.some((s) => s.role === 'spouse')) reasons.push('joint packet is missing the spouse signer slot');
  reasons.push(...certificateReasons(packet, expires));
  return reasons;
}

function signedOutsideWindow(signedAt: string, expires: number): boolean {
  const t = parseTimestamp(signedAt);
  return !Number.isFinite(t) || t >= expires;
}

function oneCertificateReasons(packet: ClientEsignPacket, cert: ClientSignatureCertificate, expires: number): string[] {
  if ((cert as unknown) === null || typeof cert !== 'object') return ['malformed signature certificate'];
  const reasons: string[] = [];
  const seq = cert.sequence;
  if (cert.documentSha256 !== packet.documentSha256) reasons.push(`signature ${seq} bound to a different document`);
  const slot = packet.signers.find((sl) => sl.role === cert.role);
  if (slot === undefined || slot.name !== cert.signerName) reasons.push(`signature ${seq} does not match a declared signer slot`);
  if ((cert.esignConsent as unknown) !== true) reasons.push(`signature ${seq} lacks ESIGN/UETA consent`);
  if (signedOutsideWindow(cert.signedAt, expires)) reasons.push(`signature ${seq} signed at or after expiry`);
  return reasons;
}

function certificateReasons(packet: ClientEsignPacket, expires: number): string[] {
  const roles = packet.certificates.map((c) => (c as ClientSignatureCertificate | null)?.role);
  const dup = roles.length !== new Set(roles).size ? ['duplicate signer role in certificate chain'] : [];
  return [...dup, ...packet.certificates.flatMap((cert) => oneCertificateReasons(packet, cert, expires))];
}

function isPacketShape(packet: unknown): packet is ClientEsignPacket {
  if (typeof packet !== 'object' || packet === null) return false;
  const p = packet as Partial<ClientEsignPacket>;
  return Array.isArray(p.certificates) && Array.isArray(p.signers) && typeof p.pins === 'object';
}

/** Verify a client e-signature packet against the current document bytes; fails closed. */
export function verifyClientEsignPacket(
  packet: ClientEsignPacket,
  currentDocumentBytes: Uint8Array | string,
  options: { readonly now?: string } = {},
): ClientEsignVerification {
  if (!isPacketShape(packet)) {
    return { valid: false, reasons: ['malformed packet'], signedRoles: [], missingRoles: [] };
  }
  const reasons = [...integrityReasons(packet), ...documentReasons(packet, currentDocumentBytes)];
  const nowMs = options.now === undefined ? Date.now() : parseTimestamp(options.now);
  if (!Number.isFinite(nowMs)) reasons.push('verification time is invalid');
  reasons.push(...signatureReasons(packet, nowMs));
  const signedRoles = packet.certificates.map((c) => (c as ClientSignatureCertificate | null)?.role).filter((r): r is ClientSignerRole => packet.signers.some((s) => s.role === r));
  const missingRoles = packet.signers.map((s) => s.role).filter((r) => !signedRoles.includes(r));
  if (missingRoles.length > 0) reasons.push(`missing required signature(s): ${missingRoles.join(', ')}`);
  return { valid: reasons.length === 0, reasons, signedRoles, missingRoles };
}
