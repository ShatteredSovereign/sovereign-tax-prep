/** In-person attestations over reviewed text. These are never portable filing authorizations. */
import { randomUUID } from 'node:crypto';
import { canonicalJson } from '../compliance/consent/consent-record.ts';
import { fail } from '../core/errors.ts';
import type { DeadlineEngagement } from '../deadlines/index.ts';
import { hashDocumentBytes } from './packet-engine.ts';
import type { ClientSignerRole, ClientSignerSlot } from './packet-types.ts';

type Kind = 'form_8879' | 'la_8453' | 'engagement_letter';
type Body = Readonly<Record<string, unknown>>;
type Evidence = { readonly previous: string; readonly at: string; readonly name: string } &
  ({ readonly action: 'signed'; readonly role: ClientSignerRole; readonly consent: true; readonly reviewed: true }
  | { readonly action: 'revoked'; readonly reason: string });

/** One private record including the original, the client binding and the append-only event chain. */
export interface LocalPacket {
  readonly packetId: string;
  readonly engagementId: string;
  readonly scope: string;
  readonly documentKind: Kind;
  readonly documentText: string;
  readonly documentSha256: string;
  readonly signers: readonly ClientSignerSlot[];
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly events: readonly Evidence[];
  readonly revision: string;
}

const MAX_BYTES = 128 * 1024;
const MAX_LABEL = 160;
const MAX_EVENTS = 3;
const UTC_LENGTH = 'YYYY-MM-DDTHH:mm:ss.sssZ'.length;
const HIDDEN = /[\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|[^\S\t\n ]/u;
const CONTROLS = /\p{Cc}/u;

function digest(value: unknown) {
  return hashDocumentBytes(canonicalJson(value));
}

/** Workflow status and assignments can change without moving a packet to a different client. */
export function engagementScope(row: DeadlineEngagement) {
  return digest([row.engagementId, row.clientId, row.clientName, row.taxYear, row.returnType]);
}

/** Resolve only the exact displayed client, form and year. No automatic fallback by name. */
export function selectedEngagement(rows: readonly DeadlineEngagement[], body: Body) {
  const found = rows.filter(row => row.engagementId === body['engagementId']);
  const row = found[0];
  if (found.length !== 1 || !row || row.archived || !row.clientId.trim() || engagementScope(row) !== body['scope']) {
    fail('INVALID_INPUT', 'The engagement changed or is unavailable. Refresh and select it again.');
  }
  return row;
}

function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_LABEL || HIDDEN.test(value) || CONTROLS.test(value)) {
    fail('INVALID_INPUT', 'Use 1–160 visible characters for each name or reason.');
  }
  return value.trim();
}

/** Preserve the exact UTF-8 text. The local text editor uses LF line endings. */
export function reviewedText(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value) > MAX_BYTES) {
    fail('INVALID_INPUT', 'Enter nonblank document text up to 128 KiB.');
  }
  if (HIDDEN.test(value) || CONTROLS.test(value.replaceAll(/[\t\n]/g, ''))) {
    fail('INVALID_INPUT', 'The document contains hidden characters. Review the plain text before saving.');
  }
  return value;
}

function kind(value: unknown, row: DeadlineEngagement): Kind {
  if (value === 'engagement_letter') return value;
  if (value === 'form_8879' && row.returnType === '1040') return value;
  if (value === 'la_8453' && ['IT-540', 'IT-540B'].includes(row.returnType)) return value;
  fail('INVALID_INPUT', 'Choose a document matching this engagement.');
}

function signerSlots(row: DeadlineEngagement, body: Body): ClientSignerSlot[] {
  const taxpayer = label(body['taxpayer']);
  const slots: ClientSignerSlot[] = [{ role: 'taxpayer', name: taxpayer }];
  if (body['joint'] === false && (body['spouse'] === undefined || body['spouse'] === '')) return slots;
  if (body['joint'] !== true || !['1040', 'IT-540', 'IT-540B'].includes(row.returnType)) {
    fail('INVALID_INPUT', 'Confirm whether this engagement needs a spouse signature.');
  }
  const spouse = label(body['spouse']);
  if (taxpayer.normalize('NFKC').toLowerCase() === spouse.normalize('NFKC').toLowerCase()) {
    fail('INVALID_INPUT', 'The two signer names must be distinct.');
  }
  return [...slots, { role: 'spouse', name: spouse }];
}

function timestamp(value: unknown): string {
  if (typeof value !== 'string' || value.length !== UTC_LENGTH || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString() !== value) fail('INVALID_INPUT', 'Check the packet date and time.');
  return value;
}

/** A new packet fixes the original text, scope, expiration, kind and signer list in one revision. */
export function newLocalPacket(row: DeadlineEngagement, body: Body, now: string): LocalPacket {
  const documentText = reviewedText(body['documentText']);
  const expiresAt = timestamp(body['expiresAt']);
  if (body['reviewed'] !== true) fail('INVALID_INPUT', 'Confirm the document and signer list before creating this packet.');
  if (expiresAt <= now) fail('INVALID_INPUT', 'Choose a future expiration.');
  const header = {
    packetId: randomUUID(), engagementId: row.engagementId, scope: engagementScope(row),
    documentKind: kind(body['documentKind'], row), documentText, documentSha256: hashDocumentBytes(documentText),
    signers: signerSlots(row, body), createdAt: now, expiresAt,
  };
  return { ...header, events: [], revision: digest(header) };
}

function requireSlot(packet: LocalPacket, role: unknown, name: string) {
  const slot = packet.signers.find(candidate => candidate.role === role);
  if (!slot || slot.name !== name) fail('INVALID_INPUT', 'Type your own name exactly as shown for the selected signer.');
  return slot.role;
}

function checkConsent(event: Extract<Evidence, { action: 'signed' }>) {
  if ((event.consent as unknown) !== true || (event.reviewed as unknown) !== true) {
    fail('INVALID_INPUT', 'Missing signature consent.');
  }
}

function verifyEvent(packet: LocalPacket, event: Evidence, signed: Set<ClientSignerRole>) {
  if (label(event.name) !== event.name) fail('INVALID_INPUT', 'Invalid signer.');
  if (event.action === 'revoked') {
    label(event.reason);
    return;
  }
  if ((event.action as unknown) !== 'signed') fail('INVALID_INPUT', 'Invalid signing action.');
  checkConsent(event);
  const role = requireSlot(packet, event.role, event.name);
  if (signed.has(role) || event.at >= packet.expiresAt) fail('INVALID_INPUT', 'Invalid signature timing or duplicate.');
  signed.add(role);
}

function verifyOriginal(packet: LocalPacket, row: DeadlineEngagement) {
  kind(packet.documentKind, row);
  const [first, second] = packet.signers;
  const slots = signerSlots(row, { taxpayer: first?.name, spouse: second?.name, joint: !!second });
  if (digest(slots) !== digest(packet.signers) || hashDocumentBytes(reviewedText(packet.documentText)) !== packet.documentSha256) {
    fail('INVALID_INPUT', 'Invalid packet evidence.');
  }
}

function verifyHeader(packet: LocalPacket, row: DeadlineEngagement, now: string) {
  const { events, revision, ...header } = packet;
  if (!revision) fail('INVALID_INPUT', 'Missing packet revision.');
  if (!Array.isArray(events) || events.length > MAX_EVENTS) fail('INVALID_INPUT', 'Invalid packet history.');
  if (timestamp(packet.createdAt) > now || timestamp(packet.expiresAt) <= packet.createdAt) {
    fail('INVALID_INPUT', 'Invalid packet chronology.');
  }
  if (packet.scope !== engagementScope(row) || row.engagementId !== packet.engagementId) {
    fail('INVALID_INPUT', 'Packet belongs to a different engagement.');
  }
  verifyOriginal(packet, row);
  return digest(header);
}

/** Check all links before classifying a pending or expired record or releasing a document for review. */
export function verifyLocalPacket(packet: LocalPacket, row: DeadlineEngagement, now: string) {
  let previous = verifyHeader(packet, row, timestamp(now));
  let at = packet.createdAt;
  let revoked = false;
  const signed = new Set<ClientSignerRole>();
  for (const event of packet.events) {
    if (revoked || event.previous !== previous || timestamp(event.at) < at || event.at > now) {
      fail('INVALID_INPUT', 'Packet history could not be verified.');
    }
    verifyEvent(packet, event, signed);
    revoked = event.action === 'revoked';
    at = event.at;
    previous = digest(event);
  }
  if (packet.revision !== previous) fail('INVALID_INPUT', 'Packet revision could not be verified.');
  const missingRoles = packet.signers.map(slot => slot.role).filter(role => !signed.has(role));
  return { signedRoles: [...signed], missingRoles, revoked, expired: now >= packet.expiresAt };
}

function nextEvent(packet: LocalPacket, body: Body, now: string): Evidence {
  const base = { previous: packet.revision, at: now, name: label(body['name']) };
  if (body['action'] === 'revoke' && body['confirm'] === true) {
    return { ...base, action: 'revoked', reason: label(body['reason']) };
  }
  if (body['action'] !== 'sign' || body['consent'] !== true || body['reviewed'] !== true) {
    fail('INVALID_INPUT', 'The signer must review the document and consent personally.');
  }
  if (now >= packet.expiresAt) fail('INVALID_INPUT', 'This packet has expired.');
  const role = requireSlot(packet, body['role'], base.name);
  return { ...base, action: 'signed', role, consent: true, reviewed: true };
}

/** A change appends one decision. It never replaces a signed copy or an earlier decision. */
export function recordLocalDecision(packet: LocalPacket, row: DeadlineEngagement, body: Body, now: string) {
  const event = nextEvent(packet, body, now);
  const next = { ...packet, events: [...packet.events, event], revision: digest(event) };
  verifyLocalPacket(next, row, now);
  return next;
}
