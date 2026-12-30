/** Private legacy storage, local evidence journal and the small public projection used by the board. */
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import type { DeadlineEngagement } from '../deadlines/index.ts';
import { assertNotSymlink, readSafeTextOrNull, writeBoundedJsonAtomic } from '../storage/fs-atomic.ts';
import { hashDocumentBytes, verifyClientEsignPacket } from './packet-engine.ts';
import type { ClientEsignDocumentKind, ClientEsignPacket, ClientSignerRole } from './packet-types.ts';
import { verifyLocalPacket, type LocalPacket } from './local-evidence.ts';

const ORIGINAL = 'esign-packets.json';
const LOCAL = 'local-signature-reviews.json';
const MAX_PACKETS = 5_000;
const AUTHORIZATION = 'Filing authorization needs separate review. Nothing has been filed or sent.';

/** Version-one records stay in their original private file. Never serialize this type to a UI response. */
export interface StoredEsignPacket {
  readonly clientName: string;
  readonly note: string;
  readonly documentText: string;
  readonly requiresSignatureAuthorization: boolean;
  readonly packet: ClientEsignPacket;
}

export type PacketStatusBadge = 'signed' | 'awaiting' | 'expired' | 'revoked' | 'tampered' | 'unverified';

/** Exclude signer identities, document text, notes, certificates, PINs and seal values from general lists. */
export interface EvaluatedEsignPacket {
  readonly clientName: string;
  readonly engagementId?: string;
  readonly taxYear?: number;
  readonly legacy: boolean;
  readonly packet: { readonly packetId: string; readonly documentKind: ClientEsignDocumentKind | null; readonly expiresAt: string };
  readonly status: PacketStatusBadge;
  readonly sha256Verified: boolean;
  readonly missingRoles: readonly ClientSignerRole[];
  readonly preflight: { readonly ready: false; readonly reasons: readonly string[] };
}

function loadArray(dataDir: string, file: string): readonly unknown[] {
  assertNotSymlink(dataDir);
  const text = readSafeTextOrNull(join(dataDir, file));
  if (text === null) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    fail('INVALID_INPUT', 'A saved packet file cannot be read. Review the original file before continuing.');
  }
  if (!Array.isArray(raw)) fail('INVALID_INPUT', file + ' must contain an array.');
  assertSafeJsonObject(raw);
  return raw;
}

/** Load v1 records privately for existing API users. */
export function loadStoredEsignPackets(dataDir: string): readonly StoredEsignPacket[] {
  return loadArray(dataDir, ORIGINAL) as readonly StoredEsignPacket[];
}

/** Retain the v1 persistence contract. The new screen never writes this file. */
export function saveStoredEsignPackets(dataDir: string, packets: readonly StoredEsignPacket[]): void {
  writeBoundedJsonAtomic(join(dataDir, ORIGINAL), packets);
}

/** The UI transaction owns the entire read, validation and bounded write without asynchronous gaps. */
export function readLocalPackets(dataDir: string): readonly LocalPacket[] {
  const packets = loadArray(dataDir, LOCAL) as readonly LocalPacket[];
  const ids = new Set<string>();
  if (packets.length > MAX_PACKETS) fail('INVALID_INPUT', 'The local packet list exceeds its limit.');
  for (const packet of packets) {
    if ((packet as unknown) === null || typeof packet.packetId !== 'string' || !/^[a-f0-9-]{36}$/.test(packet.packetId) || ids.has(packet.packetId)) {
      fail('INVALID_INPUT', 'The local packet list contains a missing or duplicate reference. Review the private file.');
    }
    ids.add(packet.packetId);
  }
  return packets;
}

/** Store the immutable original, decision and updated audit seal in one atomic replacement. */
export function saveLocalPackets(dataDir: string, records: readonly LocalPacket[]) {
  if (records.length > MAX_PACKETS) fail('INVALID_INPUT', 'The local packet list has reached its limit.');
  writeBoundedJsonAtomic(join(dataDir, LOCAL), records);
}

function preflight(status: PacketStatusBadge, kind: ClientEsignDocumentKind) {
  const review = kind === 'engagement_letter' || kind === 'irc_7216_consent'
    ? 'This document is not a filing authorization.' : AUTHORIZATION;
  const reasons = status === 'signed' ? [review] : ['Local signature check is blocked.', review];
  return { ready: false, reasons } as const;
}

function unavailable(legacy: boolean, changed = false): EvaluatedEsignPacket {
  return {
    legacy, clientName: 'Unverified packet', status: changed ? 'tampered' : 'unverified', sha256Verified: false, missingRoles: [],
    packet: { packetId: '', documentKind: null, expiresAt: '' },
    preflight: { ready: false, reasons: ['The original document, engagement or audit history could not be verified.'] },
  };
}

function changedDocument(documentText: unknown, savedHash: unknown): boolean {
  return typeof documentText === 'string' && typeof savedHash === 'string' && hashDocumentBytes(documentText) !== savedHash;
}

function invalidDates(p: ClientEsignPacket, now: string) {
  const created = Date.parse(p.createdAt);
  const end = Date.parse(p.expiresAt);
  if (!Number.isFinite(created) || !Number.isFinite(end) || created >= end || created > Date.parse(now)) return true;
  return p.certificates.some(c => Date.parse(c.signedAt) < created || Date.parse(c.signedAt) > Date.parse(now));
}

function status(revoked: boolean, expired: boolean, pending: number): PacketStatusBadge {
  if (revoked) return 'revoked';
  if (expired) return 'expired';
  return pending ? 'awaiting' : 'signed';
}

function legacySummary(entry: StoredEsignPacket, now: string): EvaluatedEsignPacket {
  try {
    const p = entry.packet;
    if (typeof entry.clientName !== 'string') return unavailable(true);
    const check = verifyClientEsignPacket(p, entry.documentText, { now });
    const expected = ['packet revoked', 'packet expired', 'missing required signature(s): ' + check.missingRoles.join(', ')];
    if (check.reasons.some(reason => !expected.includes(reason))) {
      return unavailable(true, changedDocument(entry.documentText, p.documentSha256));
    }
    if (invalidDates(p, now)) return unavailable(true);
    const current = status(p.revocation !== null, Date.parse(now) >= Date.parse(p.expiresAt), check.missingRoles.length);
    return {
      legacy: true, clientName: entry.clientName, status: current, missingRoles: check.missingRoles,
      sha256Verified: hashDocumentBytes(entry.documentText) === p.documentSha256,
      packet: { packetId: '', documentKind: p.documentKind, expiresAt: p.expiresAt },
      preflight: preflight(current, p.documentKind),
    };
  } catch {
    // Malformed imported records remain visible as blocked records without exposing their contents.
    return unavailable(true);
  }
}

function localSummary(p: LocalPacket, row: DeadlineEngagement | undefined, now: string): EvaluatedEsignPacket {
  if (!row) return unavailable(false);
  try {
    const check = verifyLocalPacket(p, row, now);
    const current = status(check.revoked, check.expired, check.missingRoles.length);
    return {
      legacy: false, clientName: row.clientName, engagementId: row.archived ? undefined : row.engagementId, taxYear: row.taxYear,
      packet: { packetId: p.packetId, documentKind: p.documentKind, expiresAt: p.expiresAt },
      status: current, missingRoles: check.missingRoles, sha256Verified: true,
      preflight: preflight(current, p.documentKind),
    };
  } catch {
    // Never classify broken history or an invalid scope as an outstanding signature.
    return unavailable(false, changedDocument(p.documentText, p.documentSha256));
  }
}

/** An offline review and an unlinked legacy file cannot establish readiness for an actual return. */
export function packetSummaries(dataDir: string, now: string, rows: readonly DeadlineEngagement[]) {
  const byId = new Map(rows.map(row => [row.engagementId, row]));
  if (byId.size !== rows.length) fail('INVALID_INPUT', 'Check duplicate engagement references.');
  return [
    ...readLocalPackets(dataDir).map(p => localSummary(p, byId.get(p.engagementId), now)),
    ...loadStoredEsignPackets(dataDir).map(item => legacySummary(item, now)),
  ];
}
