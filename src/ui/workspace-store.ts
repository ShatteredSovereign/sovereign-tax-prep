/**
 * Local workspace store and live domain-engine snapshot builder for the Flagship Web UI.
 * Persists custom engagements and client e-signature packets atomically in dataDir (FM-006/FM-031).
 */
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import {
  buildDeadlineBoard,
  createEngagement,
  missingDocumentSummary,
  partnerReviewQueue,
  riskBuckets,
  setDocumentStatus,
  transitionStage,
  type BoardRow,
  type DeadlineEngagement,
  type RiskBuckets,
} from '../deadlines/index.ts';
import {
  createClientEsignPacket,
  evaluateEfileSignaturePreflight,
  hashDocumentBytes,
  recordClientSignature,
  revokeClientEsignPacket,
  verifyClientEsignPacket,
  type ClientEsignPacket,
  type ClientEsignVerification,
  type EfileSignaturePreflightResult,
} from '../esign/packet-api.ts';
import { readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';

const DEADLINES_FILE = 'deadlines.json';
const ESIGN_FILE = 'esign-packets.json';
const DEFAULT_AS_OF = '2026-04-06';
const DEFAULT_WITHIN_DAYS = 14;
const DEFAULT_NOW_ISO = '2026-04-06T14:00:00Z';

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

function receiveAllDocs(engagement: DeadlineEngagement): DeadlineEngagement {
  return engagement.checklist.reduce(
    (acc, item) => setDocumentStatus(acc, item.itemId, 'received'),
    engagement,
  );
}

function defaultIndividualEngagements(): readonly DeadlineEngagement[] {
  const indivDueSoon = receiveAllDocs(createEngagement({
    engagementId: 'ENG-2025-102', clientId: 'CLI-DUPUIS', clientName: 'Catherine Dupuis',
    taxYear: 2025, returnType: '1040', signingPartnerId: 'partner-castille',
    preparerId: 'prep-tolbert', reviewerId: 'rev-castille',
    requestedDocuments: ['W-2', '1099-R', 'SSA-1099'],
  }));
  const laState = receiveAllDocs(createEngagement({
    engagementId: 'ENG-2025-103', clientId: 'CLI-CALCASIEU', clientName: 'Calcasieu Marine Partners',
    taxYear: 2025, returnType: 'IT-540', signingPartnerId: 'partner-jones',
    preparerId: 'prep-tolbert', reviewerId: 'rev-jones',
    requestedDocuments: ['Federal 1040', 'LA W-2'],
  }));
  return [
    transitionStage(transitionStage(indivDueSoon, 'in_prep'), 'partner_review'),
    transitionStage(transitionStage(transitionStage(laState, 'in_prep'), 'partner_review'), 'awaiting_8879'),
  ];
}

function buildDefaultEngagements(): readonly DeadlineEngagement[] {
  const sCorp = createEngagement({
    engagementId: 'ENG-2025-101', clientId: 'CLI-BAYOU', clientName: 'Bayou Fabrication LLC',
    taxYear: 2025, returnType: '1120S', signingPartnerId: 'partner-castille',
    preparerId: 'prep-tolbert', reviewerId: 'rev-castille',
    requestedDocuments: ['Trial Balance', 'Fixed Asset Rollforward', 'K-1 Basis'],
  });
  const firstDocId = sCorp.checklist[0]?.itemId ?? '';
  const cCorp = createEngagement({
    engagementId: 'ENG-2025-104', clientId: 'CLI-GULF', clientName: 'Gulf Coast Seafood Inc.',
    taxYear: 2025, returnType: '1120', signingPartnerId: 'partner-castille',
    preparerId: 'prep-tolbert', reviewerId: 'rev-castille',
    requestedDocuments: ['Audited Financials', 'Depreciation Schedule'],
  });
  return [
    transitionStage(setDocumentStatus(sCorp, firstDocId, 'received'), 'missing_docs'),
    ...defaultIndividualEngagements(),
    transitionStage(cCorp, 'extended'),
  ];
}

function signedSamplePacket(): StoredEsignPacket {
  const documentText = 'IRS Form 8879 | TY2025 | Catherine Dupuis | AGI $84,200 | Tax $9,410';
  const packet = recordClientSignature(
    createClientEsignPacket({
      packetId: 'PKT-8879-201',
      documentKind: 'form_8879',
      documentBytes: documentText,
      signers: [{ role: 'taxpayer', name: 'Catherine Dupuis' }],
      pins: { eroPin: '72001', taxpayerSelfSelectPin: '48291' },
      createdAt: '2026-04-01T10:00:00Z',
      expiresAt: '2026-04-20T23:59:59Z',
    }),
    {
      role: 'taxpayer',
      signerName: 'Catherine Dupuis',
      esignConsent: true,
      identityMethod: 'prior_year_agi',
      signedAt: '2026-04-02T15:30:00Z',
      deviceNote: 'Signed in Lake Charles office',
    },
  );
  return { clientName: 'Catherine Dupuis', note: 'Ready for IRS MeF release', documentText, requiresSignatureAuthorization: true, packet };
}

function awaitingSamplePacket(): StoredEsignPacket {
  const documentText = 'IRS Form 8879 | TY2025 | Marcus & Elena Landry | MFJ | AGI $162,500';
  const packet = recordClientSignature(
    createClientEsignPacket({
      packetId: 'PKT-8879-202',
      documentKind: 'form_8879',
      documentBytes: documentText,
      jointFiling: true,
      signers: [
        { role: 'taxpayer', name: 'Marcus Landry' },
        { role: 'spouse', name: 'Elena Landry' },
      ],
      pins: { eroPin: '72001', taxpayerSelfSelectPin: '11223', spouseSelfSelectPin: '44556' },
      createdAt: '2026-04-03T09:00:00Z',
      expiresAt: '2026-04-18T23:59:59Z',
    }),
    {
      role: 'taxpayer',
      signerName: 'Marcus Landry',
      esignConsent: true,
      identityMethod: 'returning_client_pin',
      selfSelectPin: '11223',
      signedAt: '2026-04-04T11:15:00Z',
    },
  );
  return { clientName: 'Marcus & Elena Landry', note: 'Spouse signature pending', documentText, requiresSignatureAuthorization: true, packet };
}

function expiredSamplePacket(): StoredEsignPacket {
  const documentText = '2025 Tax Preparation Engagement Letter | Bayou Fabrication LLC';
  const packet = createClientEsignPacket({
    packetId: 'PKT-ENG-203',
    documentKind: 'engagement_letter',
    documentBytes: documentText,
    signers: [{ role: 'taxpayer', name: 'Bayou Fabrication LLC' }],
    pins: { eroPin: '72001' },
    createdAt: '2026-02-01T09:00:00Z',
    expiresAt: '2026-03-15T23:59:59Z',
  });
  return { clientName: 'Bayou Fabrication LLC', note: 'Engagement letter expired before intake', documentText, requiresSignatureAuthorization: false, packet };
}

function revokedSamplePacket(): StoredEsignPacket {
  const documentText = 'IRS Form 8879 | TY2025 | Gulf Coast Seafood (Superseded Draft)';
  const packet = revokeClientEsignPacket(
    createClientEsignPacket({
      packetId: 'PKT-8879-204',
      documentKind: 'form_8879',
      documentBytes: documentText,
      signers: [{ role: 'taxpayer', name: 'Gulf Coast Seafood Inc.' }],
      pins: { eroPin: '72001' },
      createdAt: '2026-03-20T09:00:00Z',
      expiresAt: '2026-04-20T23:59:59Z',
    }),
    {
      revokedAt: '2026-04-01T16:00:00Z',
      revokedBy: 'partner-castille',
      reason: 'Amended K-1 received; re-issued updated Form 8879',
    },
  );
  return { clientName: 'Gulf Coast Seafood Inc.', note: 'Superseded by revised return', documentText, requiresSignatureAuthorization: true, packet };
}

function buildDefaultEsignPackets(): readonly StoredEsignPacket[] {
  return [signedSamplePacket(), awaitingSamplePacket(), expiredSamplePacket(), revokedSamplePacket()];
}

/** Load persisted deadline engagements from dataDir, or return realistic busy-season defaults. */
export function loadEngagements(dataDir: string): readonly DeadlineEngagement[] {
  const raw = readJsonFileOrNull(join(dataDir, DEADLINES_FILE));
  if (raw === null) return buildDefaultEngagements();
  if (!Array.isArray(raw)) fail('INVALID_INPUT', 'deadlines.json must contain an array');
  return raw as readonly DeadlineEngagement[];
}

/** Atomically save deadline engagements to dataDir/deadlines.json. */
export function saveEngagements(dataDir: string, engagements: readonly DeadlineEngagement[]): void {
  writeJsonAtomic(join(dataDir, DEADLINES_FILE), engagements);
}

/** Load persisted e-sign packets from dataDir, or return realistic defaults. */
export function loadStoredEsignPackets(dataDir: string): readonly StoredEsignPacket[] {
  const raw = readJsonFileOrNull(join(dataDir, ESIGN_FILE));
  if (raw === null) return buildDefaultEsignPackets();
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
  if (nowIso > packet.expiresAt) return 'expired';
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
  const asOf = options.asOf ?? DEFAULT_AS_OF;
  const withinDays = options.withinDays ?? DEFAULT_WITHIN_DAYS;
  const nowIso = options.nowIso ?? DEFAULT_NOW_ISO;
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
