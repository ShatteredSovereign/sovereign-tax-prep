/** Render the deadline, signature review and consent panels together in the private workstation. */
import type { WorkspaceSnapshot } from './workspace-store.ts';
import { renderDeadlinePanel, DEADLINE_CLIENT } from './deadline-panel.ts';
import { renderEsignPanel } from './packet-panel.ts';
import { COMPLIANCE_PANEL_HTML } from './compliance-panel.ts';
import { PACKET_CLIENT_SCRIPT } from './packet-client.ts';
import { COMPLIANCE_CLIENT_SCRIPT } from './compliance-client.ts';

function renderStats(snap: WorkspaceSnapshot): string {
  const forms = snap.esignPackets.filter(item => item.packet.documentKind === 'form_8879');
  const signed = forms.filter(item => item.status === 'signed' && !item.legacy).length;
  const readiness = forms.length ? `${signed}/${forms.length}` : '—';
  return [
    '<section class="stats">',
    `<div class="stat"><div class="stat-label">Overdue Returns</div><div id="dl-overdue" class="stat-val danger">${snap.buckets.overdue.length}</div></div>`,
    `<div class="stat"><div class="stat-label">Due Within ${snap.withinDays}d</div><div id="dl-soon" class="stat-val amber">${snap.buckets.dueSoon.length}</div></div>`,
    `<div class="stat"><div class="stat-label">On Track / Extended</div><div id="dl-later" class="stat-val emerald">${snap.buckets.later.length}</div></div>`,
    `<div class="stat"><div class="stat-label">Missing-Docs Blockers</div><div id="dl-blockers" class="stat-val">${snap.missingSummary.totalBlockers}</div></div>`,
    `<div class="stat"><div class="stat-label">8879 signed locally</div><div id="esign-count" class="stat-val">${readiness}</div></div>`,
    '</section>',
  ].join('');
}

/** The board and its counts must describe the same engagement snapshot. */
export function renderWorkspaceViews(snapshot: WorkspaceSnapshot) {
  return {
    stats: renderStats(snapshot),
    deadlines: renderDeadlinePanel(snapshot),
    packets: renderEsignPanel(snapshot),
    compliance: COMPLIANCE_PANEL_HTML,
  };
}

export const WORKSPACE_SCRIPT = [DEADLINE_CLIENT, PACKET_CLIENT_SCRIPT, COMPLIANCE_CLIENT_SCRIPT].join('\n');
