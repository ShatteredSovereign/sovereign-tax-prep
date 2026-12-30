/**
 * Server-rendered Flagship HTML for Sovereign Tax Prep (Dark Obsidian + Crisp Paper-Light).
 * All untrusted client names, document labels, partner IDs, and packet notes are HTML-escaped.
 */
import { injectBillingPanel, injectTaxPrepSupportInfo } from './support-info-panel.ts';
import type { BoardRow } from '../deadlines/index.ts';
import {
  TAX_PREP_TUTORIAL_STEPS,
  escapeHtml,
  renderSovereignEmblemSvg,
} from './brand.ts';
import { renderClientScript } from './client-script.ts';
import { renderStylesheet } from './styles.ts';
import { renderClientReturnPanelHtml, renderGovernmentFormPanelHtml, renderPlanningPanelsHtml, renderWorksheetsPanelHtml } from './worksheet-panel.ts';
import { workspaceDate, type EvaluatedEsignPacket, type PacketStatusBadge, type WorkspaceSnapshot } from './workspace-store.ts';
import { renderWhatsNewBanner, type WhatsNewView } from './whats-new-panel.ts';
import { renderEntityProfilePanelHtml } from './entity-profile-panel.ts';
import { LICENSE_PERPETUAL_NOTICE, renderLicensePanelHtml, type ActiveLicenseStatus } from './license-panel.ts';

const TOPBAR_EMBLEM_SIZE = 28;
const SHA_PREVIEW_LEN = 16;

function emptySnapshot(): WorkspaceSnapshot {
  const asOf = workspaceDate();
  return {
    asOf, withinDays: 14, board: [],
    buckets: { asOf, withinDays: 14, overdue: [], dueSoon: [], later: [], completed: [] },
    reviewQueue: [], missingSummary: { engagementsWithBlockers: 0, totalBlockers: 0, rows: [] }, esignPackets: [],
  };
}

function rowRiskKey(row: BoardRow, withinDays: number): 'completed' | 'overdue' | 'dueSoon' | 'later' {
  if (row.stage === 'filed') return 'completed';
  if (row.daysUntilDue < 0) return 'overdue';
  if (row.daysUntilDue <= withinDays) return 'dueSoon';
  return 'later';
}

function renderRiskPill(risk: ReturnType<typeof rowRiskKey>, days: number): string {
  if (risk === 'completed') return '<span class="pill pill-ok">FILED</span>';
  if (risk === 'overdue') return `<span class="pill pill-danger">OVERDUE (${Math.abs(days)}d)</span>`;
  if (risk === 'dueSoon') return `<span class="pill pill-amber">DUE SOON (${days}d)</span>`;
  return `<span class="pill pill-ok">ON TRACK (${days}d)</span>`;
}

function renderBlockersCell(row: BoardRow): string {
  if (row.blockerCount === 0) return '<span class="pill pill-ok">Clear</span>';
  const badges = row.missingDocuments.map((d) => `<span class="pill pill-danger">${escapeHtml(d)}</span>`).join('');
  return `<div><span class="pill pill-amber num">${row.blockerCount} missing</span>${badges}</div>`;
}

function renderBoardRow(row: BoardRow, withinDays: number): string {
  const risk = rowRiskKey(row, withinDays);
  const client = escapeHtml(row.clientName);
  const rtype = escapeHtml(row.returnType);
  const stage = escapeHtml(row.stage);
  const partner = escapeHtml(row.signingPartnerId);
  const reviewer = escapeHtml(row.reviewerId);
  return [
    `<tr data-risk="${risk}" data-type="${rtype}" data-stage="${stage}" data-partner="${partner}" data-reviewer="${reviewer}" data-client="${client}">`,
    `<td><strong>${client}</strong></td>`,
    `<td><span class="pill pill-gold">${rtype}</span> TY ${row.taxYear}</td>`,
    `<td><span class="pill">${stage}</span></td>`,
    `<td>${escapeHtml(row.effectiveDueDate)}<div>${renderRiskPill(risk, row.daysUntilDue)}</div></td>`,
    `<td>${renderBlockersCell(row)}</td>`,
    `<td><div>${partner}</div><div>${reviewer}</div></td>`,
    `<td><button type="button" class="btn-sm ext-draft-btn" data-client="${client}" data-type="${rtype}" data-year="${row.taxYear}">Extension Draft</button></td>`,
    '</tr>',
  ].join('');
}

function uniqueOwners(rows: readonly BoardRow[]): readonly string[] {
  const set = new Set<string>();
  for (const r of rows) {
    set.add(r.signingPartnerId);
    set.add(r.reviewerId);
  }
  return [...set].sort();
}

function renderReviewQueue(rows: readonly BoardRow[]): string {
  if (rows.length === 0) return '<div class="mono">No returns currently waiting in Partner Review.</div>';
  return rows.map((r) => [
    `<div class="item review-item" data-partner="${escapeHtml(r.signingPartnerId)}" data-reviewer="${escapeHtml(r.reviewerId)}">`,
    `<div class="item-head"><strong>${escapeHtml(r.clientName)}</strong><span class="pill pill-gold">${escapeHtml(r.returnType)}</span></div>`,
    `<div class="mono">Partner: ${escapeHtml(r.signingPartnerId)} · Reviewer: ${escapeHtml(r.reviewerId)}</div>`,
    `<div class="mono num">Due: ${escapeHtml(r.effectiveDueDate)} (${r.daysUntilDue}d)</div>`,
    '</div>',
  ].join('')).join('');
}

function renderMissingStrip(snap: WorkspaceSnapshot): string {
  if (!snap.board.length) return '<div class="mono">No document checklists yet.</div>';
  if (snap.missingSummary.rows.length === 0) return '<div class="mono">All active engagements have complete client docs.</div>';
  return snap.missingSummary.rows.map((r) => [
    '<div class="item">',
    `<div class="item-head"><strong>${escapeHtml(r.clientName)}</strong><span class="pill pill-danger num">${r.blockerCount} missing</span></div>`,
    `<div class="mono">${escapeHtml(r.missingDocuments.join(', '))}</div>`,
    '</div>',
  ].join('')).join('');
}

const PACKET_STATUS_PILLS: ReadonlyMap<PacketStatusBadge, string> = new Map<PacketStatusBadge, string>([
  ['signed', '<span class="pill pill-ok">FULLY SIGNED</span>'],
  ['awaiting', '<span class="pill pill-amber">AWAITING SIGNER</span>'],
  ['expired', '<span class="pill pill-danger">EXPIRED</span>'],
  ['revoked', '<span class="pill pill-danger">REVOKED</span>'],
  ['tampered', '<span class="pill pill-danger">TAMPER DETECTED</span>'],
]);

function renderEsignCard(item: EvaluatedEsignPacket): string {
  const statusPill = PACKET_STATUS_PILLS.get(item.status) ?? '<span class="pill">UNKNOWN</span>';
  const shaPill = item.sha256Verified
    ? '<span class="pill pill-ok">SHA-256 VERIFIED</span>'
    : '<span class="pill pill-danger">SHA-256 MISMATCH</span>';
  const preflightPill = item.preflight.ready
    ? '<span class="pill pill-ok">E-FILE PREFLIGHT: READY</span>'
    : '<span class="pill pill-danger">E-FILE PREFLIGHT: BLOCKED</span>';
  const signersHtml = item.packet.signers.map((s) => {
    const signed = item.verification.signedRoles.includes(s.role);
    const cls = signed ? 'pill-ok' : 'pill-amber';
    return `<span class="pill ${cls}">${escapeHtml(s.role)}: ${escapeHtml(s.name)} (${signed ? 'signed' : 'pending'})</span>`;
  }).join('');
  const reasonsHtml = item.preflight.reasons.length > 0
    ? `<div class="mono" style="margin-top:6px;color:var(--danger);">Preflight: ${escapeHtml(item.preflight.reasons.join(' | '))}</div>`
    : '';
  return [
    `<div class="item esign-card" data-status="${escapeHtml(item.status)}">`,
    `<div class="item-head"><div><strong>${escapeHtml(item.clientName)}</strong> <span class="pill pill-gold">${escapeHtml(item.packet.documentKind)}</span></div><div>${statusPill}${shaPill}${preflightPill}</div></div>`,
    `<div class="mono">Packet: ${escapeHtml(item.packet.packetId)} · SHA-256: ${escapeHtml(item.packet.documentSha256.slice(0, SHA_PREVIEW_LEN))}... · Expires: ${escapeHtml(item.packet.expiresAt)}</div>`,
    `<div style="margin-top:6px;">${signersHtml}</div>`,
    item.note ? `<div class="mono" style="margin-top:6px;">Note: ${escapeHtml(item.note)}</div>` : '',
    reasonsHtml,
    '</div>',
  ].join('');
}

function renderTopbar(): string {
  return [
    '<header class="topbar"><div class="brand">',
    renderSovereignEmblemSvg(TOPBAR_EMBLEM_SIZE),
    '<div><div>Sovereign Tax Prep</div><div class="brand-sub">CPA Busy-Season Workstation · Works privately offline</div></div></div>',
    '<div class="actions"><button id="cmd-open" type="button">Quick Jump <span class="kbd">Ctrl+K</span></button>',
    '<button id="replay-tutorial" type="button">Replay Tutorial</button>',
    '<button id="theme-toggle" type="button">Paper-Light</button></div></header>',
  ].join('');
}

function renderStats(snap: WorkspaceSnapshot): string {
  const readyCount = snap.esignPackets.filter((p) => p.preflight.ready).length;
  const readiness = snap.esignPackets.length ? `${readyCount}/${snap.esignPackets.length}` : '—';
  return [
    '<section class="stats">',
    `<div class="stat"><div class="stat-label">Overdue Returns</div><div class="stat-val danger">${snap.buckets.overdue.length}</div></div>`,
    `<div class="stat"><div class="stat-label">Due Within ${snap.withinDays}d</div><div class="stat-val amber">${snap.buckets.dueSoon.length}</div></div>`,
    `<div class="stat"><div class="stat-label">On Track / Extended</div><div class="stat-val emerald">${snap.buckets.later.length}</div></div>`,
    `<div class="stat"><div class="stat-label">Missing-Docs Blockers</div><div class="stat-val">${snap.missingSummary.totalBlockers}</div></div>`,
    `<div class="stat"><div class="stat-label">8879 E-File Ready</div><div class="stat-val emerald">${readiness}</div></div>`,
    '</section>',
  ].join('');
}

function renderDeadlinePanel(snap: WorkspaceSnapshot): string {
  const owners = uniqueOwners(snap.board)
    .map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`)
    .join('');
  const rowsHtml = snap.board.map((r) => renderBoardRow(r, snap.withinDays)).join('') ||
    '<tr><td colspan="7" style="text-align:center;padding:24px">No deadline engagements yet. Saved engagements will appear here.</td></tr>';
  return [
    '<section id="panel-deadlines" class="grid"><div><div class="card">',
    `<h2>Busy-Season Deadline &amp; Extension Board <span class="mono">As of ${escapeHtml(snap.asOf)}</span></h2>`,
    '<div class="filters">',
    '<select id="filter-risk" aria-label="Risk bucket"><option value="all">All Risk Buckets</option><option value="overdue">Overdue</option><option value="dueSoon">Due Soon</option><option value="later">On Track</option><option value="completed">Filed</option></select>',
    '<select id="filter-type" aria-label="Return type"><option value="all">All Return Types</option><option value="1040">1040</option><option value="1120S">1120S</option><option value="1065">1065</option><option value="1120">1120</option><option value="1041">1041</option><option value="IT-540">IT-540</option><option value="IT-540B">IT-540B</option></select>',
    '<select id="filter-stage" aria-label="Workflow stage"><option value="all">All Stages</option><option value="intake">intake</option><option value="missing_docs">missing_docs</option><option value="in_prep">in_prep</option><option value="partner_review">partner_review</option><option value="awaiting_8879">awaiting_8879</option><option value="ready_to_efile">ready_to_efile</option><option value="extended">extended</option><option value="filed">filed</option></select>',
    `<select id="filter-partner" aria-label="Partner or reviewer"><option value="all">All Partners / Reviewers</option>${owners}</select>`,
    '</div>',
    '<table><thead><tr><th>Client</th><th>Return</th><th>Stage</th><th>Effective Due</th><th>Missing documents</th><th>Owner</th><th>Extension</th></tr></thead>',
    `<tbody id="board-tbody">${rowsHtml}</tbody></table></div></div>`,
    '<aside><div class="card" id="partner-review-queue"><h2>Partner Review Queue</h2>',
    renderReviewQueue(snap.reviewQueue),
    '</div><div class="card" id="missing-docs-strip"><h2>Missing-Docs Blockers</h2>',
    renderMissingStrip(snap),
    '</div></aside></section>',
  ].join('');
}

function renderEsignPanel(snap: WorkspaceSnapshot): string {
  const cards = snap.esignPackets.map(renderEsignCard).join('') || '<div class="mono">No e-signature packets recorded yet.</div>';
  return [
    '<section id="panel-esign" class="card hidden">',
    '<h2>Form 8879 &amp; Engagement Letter E-Signature Packets',
    '<select id="filter-esign-status" aria-label="E-sign status"><option value="all">All Statuses</option><option value="awaiting">Awaiting Signer</option><option value="signed">Fully Signed</option><option value="expired">Expired</option><option value="revoked">Revoked</option></select></h2>',
    `<div id="esign-list">${cards}</div></section>`,
  ].join('');
}

const COMPLIANCE_PANEL_HTML = [
  '<section id="panel-compliance" class="hidden"><div id="compliance-card" class="card">',
  '<h2>Compliance — Engagement Letters, GLBA &amp; IRC §7216 Consent Gate</h2>',
  '<p class="mono">Calculations on this computer do not require additional consent. Before sending tax information to an online AI service, the client must sign a current consent form under IRC §7216.</p>',
  '<div class="form-grid">',
  '<div class="field"><label for="cmp-firm">Firm ID</label><input id="cmp-firm" value="firm-1" /></div>',
  '<div class="field"><label for="cmp-client">Client ID</label><input id="cmp-client" value="client-1" /></div>',
  '<div class="field"><label for="cmp-provider">AI service</label><select id="cmp-provider"><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="xai">xAI</option><option value="gemini">Google Gemini</option><option value="openrouter">OpenRouter</option><option value="ollama-local">Assistant on this computer</option></select></div>',
  '</div><button id="cmpGateBtn" class="btn-accent" type="button">Check client consent</button>',
  '<pre id="cmp-out" class="out" style="margin-top:12px;">Check whether this client has agreed to share tax information with this AI service.</pre>',
  '</div></section>',
].join('');

const COMPUTE_PANEL_HTML = [
  '<section id="panel-compute" class="card hidden"><h2>Quick Compute — Form 1040 + State</h2>',
  '<div class="form-grid">',
  '<div class="field"><label for="qc-year">Tax Year</label><select id="qc-year"><option value="2025">2025</option><option value="2024">2024</option><option value="2026">2026</option></select></div>',
  '<div class="field"><label for="qc-mode">Mode</label><select id="qc-mode"><option value="cpa">CPA / Preparer</option><option value="diy">DIY</option></select></div>',
  '<div class="field"><label for="qc-status">Filing Status</label><select id="qc-status"><option value="single">Single</option><option value="mfj">MFJ</option><option value="hoh">HOH</option></select></div>',
  '<div class="field"><label for="qc-state">State</label><input id="qc-state" value="LA" maxlength="2" /></div>',
  '<div class="field"><label for="qc-wages">W-2 Wages ($)</label><input id="qc-wages" type="number" value="90000" /></div>',
  '<div class="field"><label for="qc-fed">Fed Withheld ($)</label><input id="qc-fed" type="number" value="13000" /></div>',
  '<div class="field"><label for="qc-st">State Withheld ($)</label><input id="qc-st" type="number" value="2500" /></div>',
  '</div><button id="compute-btn" class="btn-accent" type="button">Compute Federal + State Return</button>',
  '<div id="compute-summary" class="cpa-summary" style="margin-top:12px;"><div class="mono">Click Compute to run the deterministic Form 1040 + State engine.</div></div>',
  '<details id="compute-audit" style="margin-top:12px;"><summary>View calculation details</summary><pre id="compute-out" class="out">Calculation details appear here after you calculate the return.</pre></details></section>',
].join('');

const MODALS_HTML = [
  '<div id="cmd-palette" class="modal-backdrop" role="dialog" aria-label="Quick Jump"><div class="modal">',
  '<h3>Quick Jump <span class="kbd">Ctrl+K</span></h3>',
  '<input id="cmd-input" type="search" style="width:100%" placeholder="Jump to client, return type, view, or action..." />',
  '<div id="cmd-results" style="margin-top:8px;"></div></div></div>',
  '<div id="ext-modal" class="modal-backdrop" role="dialog" aria-label="Extension Draft Preview"><div class="modal">',
  '<h3>Extension Draft Preview (Form 4868 / 7004 / LA R-2868)</h3><div id="ext-body"></div></div></div>',
  '<div id="tutorial-modal" class="modal-backdrop" role="dialog" aria-label="Onboarding Tutorial"><div class="modal">',
  '<div id="tutorial-body"></div></div></div>',
].join('');

const HIDDEN_WHATS_NEW: WhatsNewView = { show: false, version: '0.2.1', text: '' };

const COMMUNITY_LICENSE: ActiveLicenseStatus = {
  status: 'community', tier: 'free', licenseType: 'community', entitledThrough: null,
  snapshotBranch: null, productSku: null, keyFingerprint: null, activatedAt: null,
  perpetualFallbackGuaranteed: true, notice: LICENSE_PERPETUAL_NOTICE,
};

/** License status and CSRF token rendered into the local Web UI. */
interface LicenseUiView {
  readonly status: ActiveLicenseStatus;
  readonly csrf: string;
}

const DEFAULT_LICENSE_VIEW: LicenseUiView = { status: COMMUNITY_LICENSE, csrf: '' };

interface TermsView {
  readonly accepted: boolean;
  readonly text: string;
}

function termsBanner(view: TermsView): string {
  if (view.accepted) return '';
  return [
    '<div id="terms-banner" class="banner" data-cpa-preserve>',
    '<div>Preparer review is required before filing.',
    view.text ? `<details><summary>Read Terms of Use</summary><pre class="out" style="white-space:pre-wrap">${escapeHtml(view.text)}</pre></details>` : '',
    '</div><div><label for="terms-name">Your name </label><input id="terms-name" required style="margin-right:6px;" />',
    '<button id="terms-accept-btn" class="btn-accent btn-sm" type="button">Accept Terms</button>',
    '<div id="terms-error" role="alert"></div></div></div>',
  ].join('');
}

/** Render the standalone Flagship Local Web UI HTML document. */
export function renderWebUiHtml(
  snapshot: WorkspaceSnapshot = emptySnapshot(),
  whatsNew: WhatsNewView = HIDDEN_WHATS_NEW,
  license: LicenseUiView = DEFAULT_LICENSE_VIEW,
  terms: TermsView = { accepted: false, text: '' },
): string {
  const html = [
    '<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<meta name="csrf-token" content="${escapeHtml(license.csrf)}" />`,
    '<link rel="icon" href="/icon.png" />',
    `<title>Sovereign Tax Prep — CPA Workstation</title><style>${renderStylesheet()}</style></head><body>`,
    renderTopbar(),
    '<div class="shell">',
    renderWhatsNewBanner(whatsNew),
    termsBanner(terms),
    renderStats(snapshot),
    '<nav class="tabs" role="tablist">',
    '<button type="button" class="tab active" data-tab="deadlines">Busy-Season Deadline Board</button>',
    '<button type="button" class="tab" data-tab="esign">Form 8879 &amp; E-Sign Packets</button>',
    '<button type="button" class="tab" data-tab="entity">Entity Profile</button>',
    '<button type="button" class="tab" data-tab="govform">Government Form Workstation</button>',
    '<button type="button" class="tab" data-tab="clientreturn">Return Setup &amp; Tax Packet</button>',
    '<button type="button" class="tab" data-tab="compute">Quick Compute (1040 + State)</button>',
    '<button type="button" class="tab" data-tab="package">Delivery Package</button>',
    '<button type="button" class="tab" data-tab="whatif">What-If Tax Planning</button>',
    '<button type="button" class="tab" data-tab="estimates">Quarterly Estimates</button>',
    '<button type="button" class="tab" data-tab="worksheets">Glass-Box Worksheets &amp; Overrides</button>',
    '<button type="button" class="tab" data-tab="compliance">Compliance &amp; §7216</button>',
    '<button type="button" class="tab" data-tab="license">License &amp; Updates</button>',
    '</nav>',
    renderDeadlinePanel(snapshot),
    renderEsignPanel(snapshot),
    renderEntityProfilePanelHtml(),
    renderGovernmentFormPanelHtml(),
    renderClientReturnPanelHtml(),
    COMPUTE_PANEL_HTML,
    renderPlanningPanelsHtml(),
    renderWorksheetsPanelHtml(),
    COMPLIANCE_PANEL_HTML,
    renderLicensePanelHtml(license.status, license.csrf),
    '</div>',
    MODALS_HTML,
    `<script>${renderClientScript(TAX_PREP_TUTORIAL_STEPS)}</script></body></html>`,
  ].join('');
  return injectBillingPanel(injectTaxPrepSupportInfo(html), 'tax-prep');
}
