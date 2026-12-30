/**
 * Government Form workstation HTML: CPA shell, IRS paper sheets, and drill-down drawer.
 */
import { renderIrsForm1040Html } from './irs-form-1040-html.ts';
import { renderIrsScheduleSheetsHtml, renderIrsSupportViewsHtml } from './irs-form-html.ts';
import { renderIrsBusinessAndInvestmentHtml } from './irs-form-business-html.ts';
import { individualK1Workpaper } from './individual-k1.ts';
import { toolbar } from './government-form-load-client.ts';
import { yearComparisonPane } from './comparison-client.ts';
import { officerWorkpaper } from './officer-client.ts';
import { formNavigator } from './form-navigation.ts';

/** Render the Government Form workstation panel. */
export function renderGovernmentFormPanelHtml(): string {
  return [
    '<section id="panel-govform" class="hidden">',
    '<div class="card" style="padding:10px;">',
    '<div class="item-head"><div><h2 style="margin:0;">Government Form Workstation</h2>',
    '<div class="mono">Work directly on the IRS form · Double-click a box to drill down · No interview forms</div></div></div>',
    toolbar(),
    '<div id="gf-opening-warning" role="alert"></div>',
    '<div id="gf-shell" class="gov-shell gov-drawer-closed">',
    formNavigator(),
    '<div id="gf-form-pane" class="gov-desk">',
    '<div id="gf-periods" class="gf-periods"></div>',
    '<div id="gf-boxes">',
    renderIrsForm1040Html(),
    renderIrsScheduleSheetsHtml(),
    renderIrsSupportViewsHtml(),
    individualK1Workpaper(),
    officerWorkpaper(),
    renderIrsBusinessAndInvestmentHtml(),
    '</div></div>',
    '<aside id="gf-detail-pane" class="gov-drawer hidden"><h2 id="gf-detail-title">Glass-Box Workpaper</h2>',
    '<div id="gf-detail" class="mono">Double-click a government-form box to drill down.</div></aside>',
    '</div>',
    yearComparisonPane(),
    '</div></section>',
  ].join('');
}

/** Secondary views share workstation amounts and audit history. */
export const GF_SIDE_JS = `
  function gfRender1116() {
    var box = document.getElementById('gf-1116'); if (!box || !gfState.data) return;
    var rec = gfState.data.form1116 || { rows: [] };
    if (gfState.data.liveReturn && !rec.rows.length) {
      box.textContent = 'No foreign tax credit workpaper for this return.';
      return;
    }
    box.innerHTML = '<table class="f1116-table"><thead><tr><th>BASKET</th><th>COUNTRY</th><th>SOURCE</th><th class="num">GROSS</th><th class="num">DED</th><th class="num">TAX PAID</th><th class="num">PY</th><th class="num">AUTO-FLOW</th><th class="num">OVERRIDE</th><th class="num">DELTA</th><th class="num">FINAL</th><th class="num">CF</th></tr></thead><tbody>'
      + (rec.rows || []).map(function (r) {
        return '<tr><td>' + esc(r.basket) + '</td><td>' + esc(r.countryCode) + '</td><td><button type="button" class="btn-sm gf-jump" data-src="' + esc(r.jumpSourceId) + '">' + esc(r.sourceLabel) + '</button></td>'
          + '<td class="num">' + gfMoney(r.foreignGrossIncomeCents) + '</td><td class="num">' + gfMoney(r.apportionedDeductionsCents) + '</td><td class="num">' + gfMoney(r.foreignTaxPaidCents + r.foreignTaxAccruedCents) + '</td>'
          + '<td class="num py-col">' + gfMoney(r.columns.pyCents) + '</td><td class="num">' + gfMoney(r.columns.autoFlowCents) + '</td><td class="num">' + (r.columns.overrideCents === null ? '' : gfMoney(r.columns.overrideCents)) + '</td>'
          + '<td class="num">' + gfMoney(r.columns.deltaCents) + '</td><td class="num">' + gfMoney(r.columns.finalCents) + '</td><td class="num">' + gfMoney(r.carryforwardCents) + '</td></tr>';
      }).join('') + '</tbody></table><div class="mono">Credit allowed: ' + gfMoney(rec.creditAllowedCents) + '</div>';
    box.querySelectorAll('.gf-jump').forEach(function (btn) {
      btn.addEventListener('click', function () {
        gfState.sourceId = btn.getAttribute('data-src');
        gfOpenDrawer();
        var detail = document.getElementById('gf-detail');
        if (detail) detail.innerHTML = gfRenderSource(gfState.sourceId);
      });
    });
  }
  function gfRenderLos() {
    var box = document.getElementById('gf-los'); if (!box || !gfState.data) return;
    box.innerHTML = '<table><thead><tr><th>PROPERTY</th><th>INTEREST</th><th>DEST</th><th class="num">GROSS</th><th class="num">DEPLETION</th><th class="num">NET</th><th class="num">PY</th></tr></thead><tbody>'
      + (gfState.data.oilGas || []).map(function (r) {
        return '<tr><td>' + esc(r.propertyName) + '</td><td>' + esc(r.interestKind) + '</td><td>' + esc(r.destination) + '</td>'
          + '<td class="num">' + gfMoney(r.grossCents) + '</td><td class="num">' + gfMoney(r.depletionCents) + '</td><td class="num">' + gfMoney(r.netCents) + '</td><td class="num py-col">' + gfMoney(r.columns.pyCents) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function gfRenderQueue() {
    var q = document.getElementById('gf-review-queue');
    var badge = document.getElementById('gf-review-badge');
    var audit = document.getElementById('gf-audit');
    var items = (gfState.data && gfState.data.reviewQueue) || [];
    if (badge) badge.textContent = items.length ? ('Override review: ' + items.length + ' pending') : 'Override review: clear';
    if (q) q.innerHTML = items.length ? items.map(function (a) {
      return '<div class="item"><strong>' + esc(a.formId + ' ' + a.line) + '</strong> ' + gfMoney(a.originalCents) + ' → ' + gfMoney(a.newCents)
        + '<div class="mono">' + esc(a.actor + ' / ' + a.seat + ' · ' + a.timestamp) + '</div><div>' + esc(a.reasonMemo) + '</div></div>';
    }).join('') : 'No override adjustments.';
    if (audit) audit.innerHTML = ((gfState.data && gfState.data.audit) || []).map(function (e) {
      var paper = gfState.data.workpapers.find(function (p) { return p.workpaperId === e.workpaperId; });
      var line = paper ? (GF_TITLES[paper.formId] || paper.formId) + ' line ' + paper.line : 'Previous workpaper';
      return '<div>' + esc(e.timestamp + ' · ' + e.actor + ' · ' + line + ' · ' + e.action + ' — ' + e.detail) + '</div>';
    }).join('') || 'No workpaper audit events.';
  }
`;
