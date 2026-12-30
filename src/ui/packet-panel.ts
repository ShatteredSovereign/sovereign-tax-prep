/** Desktop packet workspace. Only an explicit open action may display the underlying document. */
import type { DeadlineEngagement } from '../deadlines/index.ts';
import { engagementScope } from '../esign/local-evidence.ts';
import type { EvaluatedEsignPacket, PacketStatusBadge } from '../esign/local-packets.ts';
import { escapeHtml as esc } from './brand.ts';
import type { WorkspaceSnapshot } from './workspace-store.ts';

const STATUS: ReadonlyMap<PacketStatusBadge, string> = new Map([
  ['signed', 'Signed'], ['awaiting', 'Awaiting signer'], ['expired', 'Expired'],
  ['revoked', 'Revoked'], ['tampered', 'TAMPER DETECTED'],
  ['unverified', 'Cannot verify'],
]);
const KINDS: ReadonlyMap<string, string> = new Map([
  ['form_8879', 'Form 8879'], ['la_8453', 'Louisiana IT-8453'],
  ['engagement_letter', 'Engagement letter'], ['irc_7216_consent', 'Consent record'],
]);

/** Choice values never contain a taxpayer identification number or a document. */
export function packetOptions(rows: readonly DeadlineEngagement[]) {
  const options = rows.map(row => {
    const title = [row.clientName, row.returnType, String(row.taxYear), row.engagementId].join(' · ');
    return '<option value="' + esc(row.engagementId) + '" data-scope="' + engagementScope(row) +
      '" data-form="' + esc(row.returnType) + '">' + esc(title) + '</option>';
  });
  return '<option value="">' + (rows.length ? 'Select an engagement' : 'Create an engagement on the Deadline Board first') +
    '</option>' + options.join('');
}

function awaiting(item: EvaluatedEsignPacket) {
  return item.missingRoles.length && item.status === 'awaiting' ? ' · Pending ' + item.missingRoles.join(' and ') : '';
}

function evidenceLabel(item: EvaluatedEsignPacket) {
  if (item.sha256Verified) return 'SHA-256 VERIFIED';
  return item.status === 'tampered' ? 'SHA-256 MISMATCH' : 'Review required';
}

function packetCard(item: EvaluatedEsignPacket): string {
  const packet = item.packet;
  const kind = KINDS.get(packet.documentKind ?? '') ?? 'Review required';
  const badge = evidenceLabel(item);
  const due = packet.expiresAt ? ' · Expires ' + esc(packet.expiresAt) : '';
  const action = item.engagementId ? '<button type="button" class="btn-sm" data-open-packet="' +
    esc(packet.packetId) + '" data-engagement="' + esc(item.engagementId) + '">Review packet</button>' : '';
  const scope = item.legacy ? ' · Earlier record, read only' : '';
  const signer = awaiting(item);
  return [
    '<div class="item esign-card" data-status="' + item.status + '"><div class="item-head"><strong>',
    esc([item.clientName, item.taxYear, kind, item.engagementId].filter(Boolean).join(' · ')) + '</strong>' + action + '</div>',
    '<span class="pill">' + (STATUS.get(item.status) ?? 'Check record') + '</span> <span class="mono">' + badge + scope + due + esc(signer) + '</span>',
    '<div>' + esc(item.preflight.reasons.join(' ')) + '</div></div>',
  ].join('');
}

/** All dynamic values are escaped on every refresh, including after a deadline-board change. */
export function packetCards(items: readonly EvaluatedEsignPacket[]) {
  return items.map(packetCard).join('') || '<div class="mono">No e-signature packets recorded yet.</div>';
}

function editor() {
  return [
    '<details id="ep-new"><summary>Create a local packet</summary><div class="form-grid">',
    '<label>Document<select id="ep-kind"><option value="">Select a document</option>',
    '<option value="engagement_letter">Engagement letter</option>',
    '<option value="form_8879">Form 8879</option><option value="la_8453">Louisiana IT-8453</option></select></label>',
    '<label>Expires at (local time)<input type="datetime-local" id="ep-expiry"></label>',
    '<label>Required signers<select id="ep-mode"><option value="">Select signers</option>',
    '<option value="one">One signer</option><option value="joint">Taxpayer and spouse</option></select></label>',
    '<label>Taxpayer or authorized signer<input id="ep-taxpayer" maxlength="160" autocomplete="off"></label>',
    '<label id="ep-spouse-label" hidden>Spouse<input id="ep-spouse" maxlength="160" autocomplete="off"></label></div>',
    '<label>Original plain-text document (up to 128 KiB, LF line endings)',
    '<textarea id="ep-document" rows="6" style="width:100%" spellcheck="false" autocomplete="off"></textarea></label>',
    '<label><input type="checkbox" id="ep-checked"> I reviewed the text, engagement, expiration and required signers.</label>',
    '<div class="actions"><button type="button" id="ep-create" class="btn-accent">Save original packet</button></div></details>',
  ].join('');
}

function decisions() {
  return [
    '<fieldset id="ep-signing"><legend>Sign in person</legend><div class="form-grid">',
    '<label>My signer slot<select id="ep-role"></select></label>',
    '<label>Type your own name<input id="ep-name" autocomplete="off" maxlength="160"></label></div>',
    '<label><input type="checkbox" id="ep-personal"> I am the selected signer and I reviewed the original text above.</label><br>',
    '<label><input type="checkbox" id="ep-consent"> I consent to electronic signing and intend to sign this exact document.</label>',
    '<div class="actions"><button type="button" class="btn-accent" id="ep-sign">Record my local signature</button></div></fieldset>',
    '<details id="ep-withdraw"><summary>Revoke this packet</summary><div class="form-grid">',
    '<label>Your name<input id="ep-actor" autocomplete="off" maxlength="160"></label>',
    '<label>Reason<input id="ep-reason" autocomplete="off" maxlength="160"></label></div>',
    '<label><input id="ep-confirm" type="checkbox"> I confirm permanent revocation. The original and history will remain available.</label>',
    '<div class="actions"><button type="button" id="ep-revoke">Record revocation</button></div></details>',
  ].join('');
}

function review() {
  return [
    '<section id="ep-review" hidden><h3 id="ep-title"></h3>',
    '<p id="ep-history" style="white-space:pre-wrap"></p><strong>Saved original</strong>',
    '<pre id="ep-copy" tabindex="0" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:18rem;overflow:auto"></pre>',
    decisions(),
    '<label>Paste the current document here for comparison with the saved original',
    '<textarea id="ep-current" rows="4" autocomplete="off" spellcheck="false" style="width:100%"></textarea></label>',
    '<div class="actions"><button type="button" id="ep-compare">Check text and signatures</button>',
    '<button type="button" id="ep-close">Close review</button></div>',
    '<p id="ep-result" role="status"></p></section>',
  ].join('');
}

/** Render the initial list without ever embedding private document contents in the HTML. */
export function renderEsignPanel(snap: WorkspaceSnapshot): string {
  const filters = [...STATUS].map(([key, title]) => '<option value="' + key + '">' + title + '</option>').join('');
  return [
    '<section id="panel-esign" class="card hidden"><h2>Client e-sign packets</h2>',
    '<p>Private review on this computer. Each signer must sign personally. Identity is not independently verified. ',
    'Do not enter PINs or credentials. Filing authorization needs separate review. Nothing is filed, sent or authorized for disclosure.</p>',
    '<div class="actions"><button type="button" id="ep-refresh">Refresh engagements and packets</button>',
    '<label>Engagement<select id="ep-client">' + packetOptions(snap.board) + '</select></label></div>',
    editor(), '<p id="ep-status" role="status" tabindex="-1"></p>', review(),
    '<label>Filter saved packets<select id="filter-esign-status"><option value="all">All statuses</option>' + filters + '</select></label>',
    '<div id="esign-list">' + packetCards(snap.esignPackets) + '</div></section>',
  ].join('');
}
