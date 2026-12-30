/**
 * Server-rendered Flagship HTML for Sovereign Tax Prep (Dark Obsidian + Crisp Paper-Light).
 * All untrusted client names, document labels, partner IDs, and packet notes are HTML-escaped.
 */
import { injectBillingPanel, injectTaxPrepSupportInfo } from './support-info-panel.ts';
import { renderWorkspaceViews } from './workspace-views.ts';
import {
  TAX_PREP_TUTORIAL_STEPS,
  escapeHtml,
  renderSovereignEmblemSvg,
} from './brand.ts';
import { renderClientScript } from './client-script.ts';
import { renderStylesheet } from './styles.ts';
import { renderClientReturnPanelHtml, renderGovernmentFormPanelHtml, renderPlanningPanelsHtml, renderWorksheetsPanelHtml } from './worksheet-panel.ts';
import { workspaceDate, type WorkspaceSnapshot } from './workspace-store.ts';
import { renderWhatsNewBanner, type WhatsNewView } from './whats-new-panel.ts';
import { renderEntityProfilePanelHtml } from './entity-profile-panel.ts';
import { LICENSE_PERPETUAL_NOTICE, renderLicensePanelHtml, type ActiveLicenseStatus } from './license-panel.ts';

const TOPBAR_EMBLEM_SIZE = 28;

function emptySnapshot(): WorkspaceSnapshot {
  const asOf = workspaceDate();
  return {
    asOf, withinDays: 14, board: [],
    buckets: { asOf, withinDays: 14, overdue: [], dueSoon: [], later: [], completed: [] },
    reviewQueue: [], missingSummary: { engagementsWithBlockers: 0, totalBlockers: 0, rows: [] }, esignPackets: [],
  };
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
  const workspace = renderWorkspaceViews(snapshot);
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
    workspace.stats,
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
    workspace.deadlines,
    workspace.packets,
    renderEntityProfilePanelHtml(),
    renderGovernmentFormPanelHtml(),
    renderClientReturnPanelHtml(),
    COMPUTE_PANEL_HTML,
    renderPlanningPanelsHtml(),
    renderWorksheetsPanelHtml(),
    workspace.compliance,
    renderLicensePanelHtml(license.status, license.csrf),
    '</div>',
    MODALS_HTML,
    `<script>${renderClientScript(TAX_PREP_TUTORIAL_STEPS)}</script></body></html>`,
  ].join('');
  return injectBillingPanel(injectTaxPrepSupportInfo(html), 'tax-prep');
}
