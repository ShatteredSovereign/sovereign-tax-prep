/**
 * Local workspace store and live domain-engine snapshot builder for the Flagship Web UI.
 * Persists custom engagements and client e-signature packets atomically in dataDir (FM-006/FM-031).
 */
import { fail } from '../core/errors.ts';
import type { BoardRow, RiskBuckets } from '../deadlines/index.ts';
import { deadlineSummary } from '../deadlines/board.ts';
import { loadDeadlineEngagements as loadEngagements, saveDeadlineEngagements as saveEngagements } from '../deadlines/store.ts';
import { packetSummaries, type EvaluatedEsignPacket } from '../esign/local-packets.ts';

export { loadEngagements, saveEngagements };
export { loadStoredEsignPackets, saveStoredEsignPackets } from '../esign/local-packets.ts';
export type { StoredEsignPacket, EvaluatedEsignPacket, PacketStatusBadge } from '../esign/local-packets.ts';

const DEFAULT_WITHIN_DAYS = 14;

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
    ...deadlineSummary(engagements, asOf, withinDays, filter),
    esignPackets: packetSummaries(dataDir, nowIso, engagements),
  };
}
