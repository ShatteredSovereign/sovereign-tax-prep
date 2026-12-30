/** A review always reopens the selected engagement and its saved evidence. No caller-supplied packets or clocks. */
import { fail, TaxPrepError } from '../core/errors.ts';
import type { DeadlineEngagement } from '../deadlines/index.ts';
import {
  newLocalPacket, recordLocalDecision, reviewedText, selectedEngagement, verifyLocalPacket, type LocalPacket,
} from './local-evidence.ts';
import { readLocalPackets, saveLocalPackets } from './local-packets.ts';

type Request = Readonly<Record<string, unknown>>;
const FIELDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['create', ['documentKind', 'taxpayer', 'joint', 'spouse', 'documentText', 'expiresAt', 'reviewed']],
  ['open', ['packetId']],
  ['sign', ['packetId', 'revision', 'role', 'name', 'consent', 'reviewed']],
  ['revoke', ['packetId', 'revision', 'name', 'reason', 'confirm']],
  ['compare', ['packetId', 'revision', 'currentDocumentText']],
]);

function checkRequest(body: Request) {
  const action = body['action'];
  const fields = typeof action === 'string' ? FIELDS.get(action) : undefined;
  if (!fields) fail('INVALID_INPUT', 'Select a packet action.');
  const allowed = new Set(['action', 'engagementId', 'scope', ...fields]);
  if (Object.keys(body).some(key => !allowed.has(key))) fail('INVALID_INPUT', 'Unexpected packet fields.');
}

function openPacket(packets: readonly LocalPacket[], body: Request, row: DeadlineEngagement, now: string) {
  const p = packets.find(candidate => candidate.packetId === body['packetId']);
  if (!p || p.engagementId !== row.engagementId) fail('INVALID_INPUT', 'Select a packet for this engagement.');
  if (body['action'] !== 'open' && p.revision !== body['revision']) {
    fail('INVALID_INPUT', 'This packet changed. Reopen it before continuing.');
  }
  const check = verifyLocalPacket(p, row, now);
  return { p, check };
}

function create(packets: readonly LocalPacket[], row: DeadlineEngagement, body: Request, now: string) {
  const next = newLocalPacket(row, body, now);
  for (const packet of packets) {
    if (packet.engagementId !== next.engagementId || packet.documentKind !== next.documentKind) continue;
    const check = verifyLocalPacket(packet, row, now);
    if (!check.revoked && !check.expired) fail('INVALID_INPUT', 'This engagement already has a current packet of this kind. Review it first.');
  }
  return next;
}

function detail(p: LocalPacket, check: ReturnType<typeof verifyLocalPacket>) {
  return {
    packetId: p.packetId, revision: p.revision, documentKind: p.documentKind, documentText: p.documentText,
    createdAt: p.createdAt, expiresAt: p.expiresAt, ...check,
    signers: p.signers.map(slot => ({ role: slot.role, name: slot.name })),
    history: p.events.map(event => event.action === 'signed'
      ? { action: event.action, at: event.at, role: event.role }
      : { action: event.action, at: event.at, name: event.name, reason: event.reason }),
  };
}

function change(packets: readonly LocalPacket[], row: DeadlineEngagement, body: Request, now: string) {
  if (body['action'] === 'create') return create(packets, row, body, now);
  const { p, check } = openPacket(packets, body, row, now);
  if (check.revoked) fail('INVALID_INPUT', 'This packet was revoked.');
  return recordLocalDecision(p, row, body, now);
}

/** Authority comes from the local server clock and the saved engagement, never from the browser. */
export function reviewPacket(dataDir: string, rows: readonly DeadlineEngagement[], body: Request) {
  checkRequest(body);
  const row = selectedEngagement(rows, body);
  const packets = readLocalPackets(dataDir);
  const now = new Date().toISOString();
  if (body['action'] === 'compare') fail('INVALID_INPUT', 'Use the separate comparison check.');
  if (body['action'] === 'open') {
    const { p, check } = openPacket(packets, body, row, now);
    return detail(p, check);
  }
  const next = change(packets, row, body, now);
  const check = verifyLocalPacket(next, row, now);
  const updated = body['action'] === 'create'
    ? [...packets, next] : packets.map(packet => packet.packetId === next.packetId ? next : packet);
  saveLocalPackets(dataDir, updated);
  return detail(next, check);
}

function outcome(check: ReturnType<typeof verifyLocalPacket>, documentMatches: boolean) {
  if (!documentMatches) return 'The current text differs from the original. The original is unchanged.';
  if (check.revoked) return 'The text matches, but the packet was revoked.';
  if (check.expired) return 'The text matches, but the packet expired.';
  if (check.missingRoles.length) return 'The text matches. Signatures still needed from ' + check.missingRoles.join(' and ') + '.';
  return 'The text matches and all local signatures are present.';
}

/** Explicitly withhold filing readiness even after a successful offline signature comparison. */
export function localPreflight(dataDir: string, rows: readonly DeadlineEngagement[], body: Request) {
  const separate = 'Filing authorization needs separate review.';
  try {
    const request = { ...body, action: 'compare' };
    checkRequest(request);
    const row = selectedEngagement(rows, request);
    const { p, check } = openPacket(readLocalPackets(dataDir), request, row, new Date().toISOString());
    const documentMatches = reviewedText(body['currentDocumentText']) === p.documentText;
    const signaturesVerified = documentMatches && !check.revoked && !check.expired && check.missingRoles.length === 0;
    return { ready: false, documentMatches, signaturesVerified, reasons: [outcome(check, documentMatches), separate] };
  } catch (error: unknown) {
    if (!(error instanceof TaxPrepError) || error.code !== 'INVALID_INPUT') throw error;
    return { ready: false, signaturesVerified: false, reasons: ['Reopen the original packet and check the current text.', separate] };
  }
}
