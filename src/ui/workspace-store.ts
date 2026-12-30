/**
 * Local workspace store and live domain-engine snapshot builder for the Flagship Web UI.
 * Persists custom engagements and client e-signature packets atomically in dataDir (FM-006/FM-031).
 */
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import {
  buildDeadlineBoard,
  missingDocumentSummary,
  partnerReviewQueue,
  riskBuckets,
  type BoardRow,
  type DeadlineEngagement,
  type RiskBuckets,
} from '../deadlines/index.ts';
import {
  evaluateEfileSignaturePreflight,
  hashDocumentBytes,
  verifyClientEsignPacket,
  type ClientEsignPacket,
  type ClientEsignVerification,
  type EfileSignaturePreflightResult,
} from '../esign/packet-api.ts';
import { readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';

const DEADLINES_FILE = 'deadlines.json';
const ESIGN_FILE = 'esign-packets.json';
const DEFAULT_WITHIN_DAYS = 14;

/** Stored e-signature packet wrapper carrying bound document text and preparer metadata. */
export interface StoredEsignPacket {
  readonly clientName: string;
  readonly note: string;
  readonly documentText: string;
  readonly requiresSignatureAuthorization: boolean;
  readonly packet: ClientEsignPacket;
}

/** UI view status for one e-signature packet. */
export type PacketStatusBadge = 'signed' | 'awaiting' | 'expired' | 'revoked' | 'tampered';

/** Evaluated e-signature packet row with live SHA-256 verification and fail-closed preflight. */
export interface EvaluatedEsignPacket {
  readonly clientName: string;
  readonly note: string;
  readonly packet: ClientEsignPacket;
  readonly status: PacketStatusBadge;
  readonly sha256Verified: boolean;
  readonly verification: ClientEsignVerification;
  readonly preflight: EfileSignaturePreflightResult;
}

/** Complete live snapshot rendered by the Flagship UI and returned by GET /api/workspace. */
export interface WorkspaceSnapshot {
  readonly asOf: string;
  readonly withinDays: number;
  readonly board: readonly BoardRow[];
  readonly buckets: RiskBuckets;
  readonly reviewQueue: readonly BoardRow[];
  readonly missingSummary: {
    readonly engagementsWithBlockers: number;
    readonly totalBlockers: number;
    readonly rows: readonly BoardRow[];
  };
  readonly esignPackets: readonly EvaluatedEsignPacket[];
}

/** Use the workstation's calendar date for deadlines, independent of the UTC day. */
export function workspaceDate(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return [now.getFullYear(), month, day].join('-');
}

/** Load persisted deadline engagements from dataDir. A new workspace has no engagements. */
export function loadEngagements(dataDir: string): readonly DeadlineEngagement[] {
  const raw = readJsonFileOrNull(join(dataDir, DEADLINES_FILE));
  if (raw === null) return [];
  if (!Array.isArray(raw)) fail('INVALID_INPUT', 'deadlines.json must contain an array');
  return raw as readonly DeadlineEngagement[];
}

/** Atomically save deadline engagements to dataDir/deadlines.json. */
export function saveEngagements(dataDir: string, engagements: readonly DeadlineEngagement[]): void {
  writeJsonAtomic(join(dataDir, DEADLINES_FILE), engagements);
}

/** Load persisted e-sign packets from dataDir. Never generate signature records on read. */
export function loadStoredEsignPackets(dataDir: string): readonly StoredEsignPacket[] {
  const raw = readJsonFileOrNull(join(dataDir, ESIGN_FILE));
  if (raw === null) return [];
  if (!Array.isArray(raw)) fail('INVALID_INPUT', 'esign-packets.json must contain an array');
  return raw as readonly StoredEsignPacket[];
}

/** Atomically save e-sign packets to dataDir/esign-packets.json. */
export function saveStoredEsignPackets(dataDir: string, packets: readonly StoredEsignPacket[]): void {
  writeJsonAtomic(join(dataDir, ESIGN_FILE), packets);
}

function classifyPacketStatus(
  packet: ClientEsignPacket,
  verification: ClientEsignVerification,
  sha256Verified: boolean,
  nowIso: string,
): PacketStatusBadge {
  if (packet.revocation !== null) return 'revoked';
  if (!sha256Verified) return 'tampered';
  if (Date.parse(nowIso) > Date.parse(packet.expiresAt)) return 'expired';
  if (verification.valid) return 'signed';
  return 'awaiting';
}

function evaluateStoredPacket(entry: StoredEsignPacket, nowIso: string): EvaluatedEsignPacket {
  const verification = verifyClientEsignPacket(entry.packet, entry.documentText, { now: nowIso });
  const preflight = evaluateEfileSignaturePreflight({
    requiresSignatureAuthorization: entry.requiresSignatureAuthorization,
    expectedDocumentKind: entry.packet.documentKind === 'la_8453' ? 'la_8453' : 'form_8879',
    packet: entry.packet,
    currentDocumentBytes: entry.documentText,
    now: nowIso,
  });
  const sha256Verified = hashDocumentBytes(entry.documentText) === entry.packet.documentSha256;
  return {
    clientName: entry.clientName,
    note: entry.note,
    packet: entry.packet,
    status: classifyPacketStatus(entry.packet, verification, sha256Verified, nowIso),
    sha256Verified,
    verification,
    preflight,
  };
}

/** Options for building a live workspace snapshot. */
export interface WorkspaceSnapshotOptions {
  readonly asOf?: string;
  readonly withinDays?: number;
  readonly signingPartnerId?: string;
  readonly reviewerId?: string;
  readonly nowIso?: string;
}

/** Build the live WorkspaceSnapshot from dataDir using the real deadlines & e-sign engines. */
export function buildWorkspaceSnapshot(
  dataDir: string,
  options: WorkspaceSnapshotOptions = {},
): WorkspaceSnapshot {
  const now = options.nowIso === undefined ? new Date() : new Date(options.nowIso);
  if (!Number.isFinite(now.getTime())) fail('INVALID_INPUT', 'Invalid workspace timestamp.');
  const asOf = options.asOf ?? workspaceDate(now);
  const withinDays = options.withinDays ?? DEFAULT_WITHIN_DAYS;
  const nowIso = now.toISOString();
  const engagements = loadEngagements(dataDir);
  const filter = {
    ...(options.signingPartnerId ? { signingPartnerId: options.signingPartnerId } : {}),
    ...(options.reviewerId ? { reviewerId: options.reviewerId } : {}),
  };
  return {
    asOf,
    withinDays,
    board: buildDeadlineBoard(engagements, asOf),
    buckets: riskBuckets(engagements, asOf, withinDays),
    reviewQueue: partnerReviewQueue(engagements, asOf, filter),
    missingSummary: missingDocumentSummary(engagements, asOf),
    esignPackets: loadStoredEsignPackets(dataDir).map((p) => evaluateStoredPacket(p, nowIso)),
  };
}
