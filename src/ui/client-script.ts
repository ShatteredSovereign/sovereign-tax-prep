/**
 * Zero-dependency browser script for Sovereign Tax Prep Flagship UI:
 * Dark Obsidian / Crisp Paper-Light theme (localStorage), Ctrl+K Quick Jump,
 * Deadline Board filters, extension estimates, Form 8879 E-Sign filter,
 * Quick Compute, Terms gate, and Replayable Onboarding Tutorial.
 */
export { renderWorkstationTabs } from './tab-navigation.ts';
import { TABS_AND_FILTERS_JS, PALETTE_AND_TUTORIAL_JS } from './tab-navigation.ts';
import { WORKSPACE_SCRIPT } from './workspace-views.ts';
import type { TaxPrepTutorialStep } from './brand.ts';
import { WORKSHEETS_CLIENT_SCRIPT } from './worksheet-panel.ts';
import { ENTITY_PROFILE_CLIENT_SCRIPT } from './entity-profile-panel.ts';
import { LICENSE_CLIENT_SCRIPT } from './license-panel.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from './government-form-client.ts';
import { governmentFormLoadScript } from './government-form-load-client.ts';
import { CLIENT_RETURN_CLIENT_SCRIPT } from './client-return-panel.ts';
import { returnWorkspaceClientScript } from './return-workspace-client.ts';

const PLANNING_CLIENT_SCRIPT = `
  function fieldVal(id, fallback) {
    var el = document.getElementById(id);
    return el && el.value != null && el.value !== '' ? el.value : fallback;
  }
  function fieldNum(id, fallback) {
    var n = Number(fieldVal(id, fallback));
    return Number.isFinite(n) ? n : Number(fallback);
  }
  function bpsPct(bps) {
    return (Number(bps || 0) / 100).toFixed(2) + '%';
  }
  function summaryRow(label, value) {
    return '<div class="sum-row"><span>' + esc(label) + '</span><strong class="num">' + esc(value) + '</strong></div>';
  }
  function renderComputeSummary(data) {
    var box = document.getElementById('compute-summary');
    var audit = document.getElementById('compute-out');
    if (audit) audit.textContent = JSON.stringify(data, null, 2);
    if (!box) return;
    var s = data && data.summary ? data.summary : null;
    if (!s) { box.innerHTML = '<div class="mono">Compute failed.</div>'; return; }
    box.innerHTML = '<div class="cpa-summary-card">'
      + '<div class="item-head"><strong>CPA Return Summary</strong><span class="pill pill-gold">TY ' + esc(s.taxYear) + '</span></div>'
      + summaryRow('Filing Status', s.filingStatus)
      + summaryRow('State', s.stateCode)
      + summaryRow('Gross Income', fmtUsd(s.grossIncomeCents))
      + summaryRow('AGI', fmtUsd(s.agiCents))
      + summaryRow('Deductions', fmtUsd(s.deductionAmountCents))
      + summaryRow('Taxable Income', fmtUsd(s.taxableIncomeCents))
      + summaryRow('Federal Tax', fmtUsd(s.federalTaxCents))
      + summaryRow('State Tax', fmtUsd(s.stateTaxCents))
      + summaryRow('Withholding', fmtUsd(s.withholdingCents))
      + summaryRow('Federal Refund / Balance Due', fmtUsd(s.federalRefundCents) + ' / ' + fmtUsd(s.federalBalanceDueCents))
      + summaryRow('State Refund / Balance Due', fmtUsd(s.stateRefundCents) + ' / ' + fmtUsd(s.stateBalanceDueCents))
      + summaryRow('Effective Rate', bpsPct(s.effectiveRateBps))
      + summaryRow('Marginal Bracket', bpsPct(s.marginalBracketBps))
      + '</div>';
  }
  function injectPackageHtml(html) {
    var preview = document.getElementById('pkg-preview');
    if (!preview) return;
    var doc = new DOMParser().parseFromString(html, 'text/html');
    preview.innerHTML = '';
    Array.prototype.forEach.call(doc.querySelectorAll('style'), function (styleEl) {
      var scoped = document.createElement('style');
      scoped.textContent = String(styleEl.textContent || '').split('body').join('.pkg-preview');
      preview.appendChild(scoped);
    });
    Array.prototype.forEach.call(doc.body.childNodes, function (node) { preview.appendChild(document.importNode(node, true)); });
    document.body.classList.add('print-package-mode');
  }
  var pkgBtn = document.getElementById('pkg-generate-btn');
  if (pkgBtn) {
    pkgBtn.addEventListener('click', async function () {
      var res = await fetch('/api/delivery-package', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          packageType: fieldVal('pkg-type', 'client'),
          taxYear: fieldNum('pkg-year', 2025),
          filingStatus: fieldVal('pkg-status', 'single'),
          stateCode: fieldVal('pkg-state', 'LA'),
          wagesDollars: fieldNum('pkg-wages', 90000),
          fedWithheldDollars: fieldNum('pkg-fed', 13000),
          stateWithheldDollars: fieldNum('pkg-st', 2500),
          taxpayerName: fieldVal('pkg-name', 'Jordan Mercer')
        })
      });
      var data = await res.json();
      if (data && data.html) injectPackageHtml(data.html);
    });
  }
  var pkgPrint = document.getElementById('pkg-print-btn');
  if (pkgPrint) pkgPrint.addEventListener('click', function () { window.print(); });
  function renderWhatIfCards(payload) {
    var box = document.getElementById('wi-cards');
    if (!box) return;
    var cards = payload && Array.isArray(payload.cards) ? payload.cards : [];
    box.innerHTML = cards.map(function (c) {
      var delta = Number(c.deltaTaxCents || 0);
      var pct = c.deltaTaxBps == null ? 'n/a' : bpsPct(c.deltaTaxBps);
      var sign = delta > 0 ? '+' : '';
      return '<div class="item cmp-card"><div class="item-head"><strong>' + esc(c.name) + '</strong>'
        + (c.isBaseline ? '<span class="pill">Baseline</span>' : '<span class="pill pill-gold">Scenario</span>')
        + '</div><div class="mono">Combined Tax: ' + fmtUsd(c.totalTaxCents) + '</div>'
        + '<div class="num">Tax Delta: ' + sign + fmtUsd(delta) + ' (' + pct + ')</div></div>';
    }).join('') || '<div class="mono">No comparison cards returned.</div>';
  }
  var wiBtn = document.getElementById('wi-run-btn');
  if (wiBtn) {
    wiBtn.addEventListener('click', async function () {
      var res = await fetch('/api/plan/what-if', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: fieldVal('wi-kind', 'exit'),
          taxYear: fieldNum('wi-year', 2025),
          filingStatus: fieldVal('wi-status', 'mfj'),
          stateCode: fieldVal('wi-state', 'LA'),
          wagesDollars: fieldNum('wi-wages', 180000),
          salePriceDollars: fieldNum('wi-sale', 1000000),
          basisDollars: fieldNum('wi-basis', 500000),
          iraBalanceDollars: fieldNum('wi-ira', 250000),
          profitDollars: fieldNum('wi-profit', 200000),
          officerSalaryDollars: fieldNum('wi-salary', 80000)
        })
      });
      renderWhatIfCards(await res.json());
    });
  }
  function renderEstimateVouchers(data) {
    var summary = document.getElementById('es-summary');
    var box = document.getElementById('es-vouchers');
    if (summary) {
      summary.textContent = 'Method: ' + (data.selectedMethod || '') + ' · Safe harbor ' + bpsPct(data.safeHarborRateBps)
        + ' · Required annual ' + fmtUsd(data.requiredAnnualPaymentCents)
        + ' · Net ES required ' + fmtUsd(data.netEstimatedTaxRequiredCents);
    }
    if (!box) return;
    var rows = Array.isArray(data.installments) ? data.installments : [];
    var stateRows = data.stateSchedule && Array.isArray(data.stateSchedule.installments) ? data.stateSchedule.installments : [];
    box.innerHTML = rows.map(function (q) {
      return '<div class="item voucher-card"><div class="item-head"><strong>' + esc(q.formLabel) + ' Q' + esc(q.quarter) + '</strong><span class="pill">' + esc(q.status) + '</span></div>'
        + '<div class="mono">Due ' + esc(q.dueDate) + '</div>'
        + '<div class="num">Scheduled ' + fmtUsd(q.scheduledAmountCents) + ' · Remaining ' + fmtUsd(q.remainingDueCents) + '</div></div>';
    }).join('') + stateRows.map(function (q) {
      return '<div class="item voucher-card"><div class="item-head"><strong>' + esc(q.formLabel) + ' Q' + esc(q.quarter) + '</strong><span class="pill pill-gold">State</span></div>'
        + '<div class="mono">Due ' + esc(q.dueDate) + '</div>'
        + '<div class="num">Scheduled ' + fmtUsd(q.scheduledAmountCents) + ' · Remaining ' + fmtUsd(q.remainingDueCents) + '</div></div>';
    }).join('');
  }
  var esBtn = document.getElementById('es-run-btn');
  if (esBtn) {
    esBtn.addEventListener('click', async function () {
      var res = await fetch('/api/estimates', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taxYear: fieldNum('es-year', 2025),
          filingStatus: fieldVal('es-status', 'single'),
          stateCode: fieldVal('es-state', 'LA'),
          priorYearAgiDollars: fieldNum('es-py-agi', 120000),
          priorYearTaxDollars: fieldNum('es-py-tax', 18000),
          currentYearProjectedTaxDollars: fieldNum('es-cy-tax', 22000),
          projectedWithholdingDollars: fieldNum('es-wh', 8000),
          statePriorYearTaxDollars: fieldNum('es-st-py', 3200),
          stateCurrentYearTaxDollars: fieldNum('es-st-cy', 3600),
          q1PaidDollars: fieldNum('es-q1', 0),
          q2PaidDollars: fieldNum('es-q2', 0),
          annualizedQ1IncomeDollars: fieldNum('es-ai', 0)
        })
      });
      renderEstimateVouchers(await res.json());
    });
  }
`;

const CORE_HELPERS_JS = `
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtUsd(cents) {
    var n = Number(cents || 0) / 100;
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  var root = document.documentElement;
  var themeBtn = document.getElementById('theme-toggle');
  function applyTheme(t) {
    var val = t === 'light' ? 'light' : 'dark';
    root.setAttribute('data-theme', val);
    if (themeBtn) themeBtn.textContent = val === 'light' ? 'Dark Obsidian' : 'Paper-Light';
    try { localStorage.setItem('sovereign-tax-prep:theme', val); } catch (_) {}
  }
  try { applyTheme(localStorage.getItem('sovereign-tax-prep:theme') || 'dark'); } catch (_) { applyTheme('dark'); }
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      applyTheme(root.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
    });
  }
`;

const COMPUTE_AND_TERMS_JS = `
  var computeBtn = document.getElementById('compute-btn');
  if (computeBtn) {
    computeBtn.addEventListener('click', async function () {
      var res = await fetch('/api/quick-compute', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taxYear: Number((document.getElementById('qc-year') || {}).value || 2025),
          filingMode: (document.getElementById('qc-mode') || {}).value || 'cpa',
          filingStatus: (document.getElementById('qc-status') || {}).value || 'single',
          stateCode: (document.getElementById('qc-state') || {}).value || 'LA',
          wagesDollars: Number((document.getElementById('qc-wages') || {}).value || 0),
          fedWithheldDollars: Number((document.getElementById('qc-fed') || {}).value || 0),
          stateWithheldDollars: Number((document.getElementById('qc-st') || {}).value || 0)
        })
      });
      renderComputeSummary(await res.json());
    });
  }
  var termsBtn = document.getElementById('terms-accept-btn');
  if (termsBtn) {
    termsBtn.addEventListener('click', async function () {
      var nameEl = document.getElementById('terms-name');
      var error = document.getElementById('terms-error');
      var name = nameEl.value.trim();
      if (!name) { error.textContent = 'Enter your name to accept the terms.'; nameEl.focus(); return; }
      termsBtn.disabled = true;
      error.textContent = '';
      try {
        var res = await fetch('/api/terms/accept', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ acceptedBy: name, accepted: true })
        });
        if (!res.ok) throw new Error();
        var b = document.getElementById('terms-banner');
        if (b) b.classList.add('hidden');
      } catch (_) {
        error.textContent = 'Acceptance could not be confirmed. Please try again.';
      } finally {
        termsBtn.disabled = false;
      }
    });
  }
`;

/** Render the inline zero-dependency client script with embedded tutorial steps. */
export function renderClientScript(steps: readonly TaxPrepTutorialStep[]): string {
  const stepsJson = JSON.stringify(steps).replaceAll('<', '\u003c');
  return [
    '(function () {',
    `  var tutorialSteps = ${stepsJson};`,
    CORE_HELPERS_JS,
    TABS_AND_FILTERS_JS,
    WORKSPACE_SCRIPT,
    COMPUTE_AND_TERMS_JS,
    PALETTE_AND_TUTORIAL_JS,
    WORKSHEETS_CLIENT_SCRIPT,
    GOVERNMENT_FORM_CLIENT_SCRIPT,
    governmentFormLoadScript(),
    CLIENT_RETURN_CLIENT_SCRIPT,
    returnWorkspaceClientScript(),
    ENTITY_PROFILE_CLIENT_SCRIPT,
    LICENSE_CLIENT_SCRIPT,
    PLANNING_CLIENT_SCRIPT,
    '})();',
  ].join('\n');
}
