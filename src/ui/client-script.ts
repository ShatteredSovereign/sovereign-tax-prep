/**
 * Zero-dependency browser script for Sovereign Tax Prep Flagship UI:
 * Dark Obsidian / Crisp Paper-Light theme (localStorage), Ctrl+K Quick Jump,
 * Deadline Board filters, 1-click Extension Draft preview, Form 8879 E-Sign filter,
 * Quick Compute, Terms gate, and Replayable Onboarding Tutorial.
 */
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

const TABS_AND_FILTERS_JS = `
  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === name);
    });
    ['deadlines', 'esign', 'entity', 'govform', 'clientreturn', 'compute', 'package', 'whatif', 'estimates', 'worksheets', 'compliance', 'license'].forEach(function (id) {
      var el = document.getElementById('panel-' + id);
      if (el) el.classList.toggle('hidden', id !== name);
    });
  }
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab') || 'deadlines'); });
  });
  function applyBoardFilters() {
    var risk = (document.getElementById('filter-risk') || {}).value || 'all';
    var rtype = (document.getElementById('filter-type') || {}).value || 'all';
    var stage = (document.getElementById('filter-stage') || {}).value || 'all';
    var partner = (document.getElementById('filter-partner') || {}).value || 'all';
    document.querySelectorAll('#board-tbody tr[data-risk]').forEach(function (tr) {
      var okRisk = risk === 'all' || tr.getAttribute('data-risk') === risk;
      var okType = rtype === 'all' || tr.getAttribute('data-type') === rtype;
      var okStage = stage === 'all' || tr.getAttribute('data-stage') === stage;
      var okPartner = partner === 'all' || tr.getAttribute('data-partner') === partner || tr.getAttribute('data-reviewer') === partner;
      tr.classList.toggle('hidden', !(okRisk && okType && okStage && okPartner));
    });
    document.querySelectorAll('#partner-review-queue .review-item').forEach(function (el) {
      var okP = partner === 'all' || el.getAttribute('data-partner') === partner || el.getAttribute('data-reviewer') === partner;
      el.classList.toggle('hidden', !okP);
    });
  }
  ['filter-risk', 'filter-type', 'filter-stage', 'filter-partner'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('change', applyBoardFilters);
  });
  var whatsNewDismiss = document.getElementById('whats-new-dismiss');
  if (whatsNewDismiss) {
    whatsNewDismiss.addEventListener('click', function () {
      fetch('/api/whats-new/dismiss', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
        .then(function () {
          var banner = document.getElementById('whats-new-banner');
          if (banner) banner.remove();
        })
        .catch(function () {});
    });
  }
  var esignFilter = document.getElementById('filter-esign-status');
  if (esignFilter) {
    esignFilter.addEventListener('change', function () {
      var want = esignFilter.value || 'all';
      document.querySelectorAll('#esign-list .esign-card').forEach(function (card) {
        card.classList.toggle('hidden', want !== 'all' && card.getAttribute('data-status') !== want);
      });
    });
  }
`;

const EXTENSION_AND_COMPUTE_JS = `
  var extModal = document.getElementById('ext-modal');
  var extBody = document.getElementById('ext-body');
  function closeExtModal() { if (extModal) extModal.classList.remove('open'); }
  if (extModal) extModal.addEventListener('click', function (e) { if (e.target === extModal) closeExtModal(); });
  document.addEventListener('click', async function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('.ext-draft-btn') : null;
    if (!btn || !extModal || !extBody) return;
    var payload = {
      clientName: btn.getAttribute('data-client') || 'Client',
      returnType: btn.getAttribute('data-type') || '1040',
      taxYear: Number(btn.getAttribute('data-year') || 2025),
      estimatedTaxLiabilityDollars: 18500,
      paymentsToDateDollars: 14000,
      includeLouisiana: btn.getAttribute('data-type') === '1040'
    };
    var res = await fetch('/api/deadlines/extension-draft', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
    var data = await res.json();
    var drafts = Array.isArray(data.drafts) ? data.drafts : [];
    extBody.innerHTML = drafts.map(function (d) {
      var notices = (d.notices || []).map(function (n) { return '<div class="notice">' + esc(n) + '</div>'; }).join('');
      return '<div class="item"><div class="item-head"><strong>Form ' + esc(d.form) + ' (' + esc(d.jurisdiction) + ' · ' + esc(d.returnType) + ')</strong><span class="pill pill-gold">TY ' + esc(d.taxYear) + ' · DRAFT</span></div>'
        + '<div class="mono">Client: ' + esc(d.clientName) + '</div>'
        + '<div class="mono">Original Due: ' + esc(d.originalDueDate) + ' · Extended Due: ' + esc(d.extendedDueDate) + ' · Payment Due: ' + esc(d.paymentDueDate) + '</div>'
        + '<div class="mono">Est. Liability: ' + fmtUsd(d.estimatedTaxLiabilityCents) + ' · Payments: ' + fmtUsd(d.paymentsToDateCents) + ' · Balance Due: ' + fmtUsd(d.balanceDueWithExtensionCents) + '</div>'
        + notices + '</div>';
    }).join('') || '<div class="mono">Unable to generate extension draft.</div>';
    extModal.classList.add('open');
  });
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
  function localCalendarDate() {
    var now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  }
  var cmpBtn = document.getElementById('cmpGateBtn');
  if (cmpBtn) {
    cmpBtn.addEventListener('click', async function () {
      var out = document.getElementById('cmp-out');
      try {
      var res = await fetch('/api/compliance/gate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          firmId: (document.getElementById('cmp-firm') || {}).value || 'firm-1',
          clientId: (document.getElementById('cmp-client') || {}).value || 'client-1',
          providerId: (document.getElementById('cmp-provider') || {}).value || 'openai',
          purpose: 'disclosure',
          now: localCalendarDate()
        })
      });
      var data = await res.json();
      if (out) out.textContent = (res.ok || (data && typeof data.allowed === 'boolean')) ? JSON.stringify(data, null, 2) : 'The consent check could not be completed. Do not share client information until the check succeeds.';
      } catch (_) {
        if (out) out.textContent = 'The consent check could not be completed. Do not share client information until the check succeeds.';
      }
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

const PALETTE_AND_TUTORIAL_JS = `
  var palette = document.getElementById('cmd-palette');
  var paletteInput = document.getElementById('cmd-input');
  var paletteResults = document.getElementById('cmd-results');
  function collectJumpItems() {
    var items = [
      { label: 'View: Busy-Season Deadline Board', meta: 'Tab', act: function () { switchTab('deadlines'); } },
      { label: 'View: Form 8879 & Engagement E-Sign Packets', meta: 'Tab', act: function () { switchTab('esign'); } },
      { label: 'View: Shared Entity Profile', meta: 'Tab', act: function () { switchTab('entity'); } },
      { label: 'View: Quick Compute (Form 1040 + State)', meta: 'Tab', act: function () { switchTab('compute'); } },
      { label: 'View: Delivery Package', meta: 'Tab', act: function () { switchTab('package'); } },
      { label: 'View: What-If Tax Planning', meta: 'Tab', act: function () { switchTab('whatif'); } },
      { label: 'View: Quarterly Estimated Tax', meta: 'Tab', act: function () { switchTab('estimates'); } },
      { label: 'Action: Replay Onboarding Tutorial', meta: 'Walkthrough', act: function () { openTutorial(0); } },
      { label: 'Action: Toggle Dark Obsidian / Paper-Light', meta: 'Theme', act: function () { if (themeBtn) themeBtn.click(); } }
    ];
    document.querySelectorAll('#board-tbody tr[data-client]').forEach(function (tr) {
      var c = tr.getAttribute('data-client') || '';
      var t = tr.getAttribute('data-type') || '';
      items.push({ label: 'Client: ' + c + ' (' + t + ')', meta: tr.getAttribute('data-stage') || '', act: function () { switchTab('deadlines'); tr.scrollIntoView({ behavior: 'smooth', block: 'center' }); } });
    });
    return items;
  }
  function renderPalette(q) {
    if (!paletteResults) return;
    var needle = (q || '').trim().toLowerCase();
    var matches = collectJumpItems().filter(function (it) { return !needle || it.label.toLowerCase().indexOf(needle) >= 0 || it.meta.toLowerCase().indexOf(needle) >= 0; }).slice(0, 8);
    paletteResults.innerHTML = matches.map(function (it, idx) {
      return '<div class="cmd-item" data-cmd-idx="' + idx + '"><span>' + esc(it.label) + '</span><span class="pill">' + esc(it.meta) + '</span></div>';
    }).join('') || '<div class="mono">No matching commands or clients.</div>';
    paletteResults.querySelectorAll('.cmd-item').forEach(function (el) {
      el.addEventListener('click', function () {
        var m = matches[Number(el.getAttribute('data-cmd-idx') || 0)];
        closePalette();
        if (m) m.act();
      });
    });
  }
  function openPalette() { if (!palette) return; palette.classList.add('open'); if (paletteInput) { paletteInput.value = ''; paletteInput.focus(); } renderPalette(''); }
  function closePalette() { if (palette) palette.classList.remove('open'); }
  var cmdBtn = document.getElementById('cmd-open');
  if (cmdBtn) cmdBtn.addEventListener('click', openPalette);
  if (palette) palette.addEventListener('click', function (e) { if (e.target === palette) closePalette(); });
  if (paletteInput) paletteInput.addEventListener('input', function () { renderPalette(paletteInput.value); });

  var tutModal = document.getElementById('tutorial-modal');
  var tutBody = document.getElementById('tutorial-body');
  var tutIdx = 0;
  function clearHighlight() { document.querySelectorAll('.tut-highlight').forEach(function (el) { el.classList.remove('tut-highlight'); }); }
  function closeTutorial() { clearHighlight(); if (tutModal) tutModal.classList.remove('open'); }
  function openTutorial(idx) {
    if (!tutModal || !tutBody || !tutorialSteps.length) return;
    tutIdx = Math.max(0, Math.min(tutorialSteps.length - 1, idx));
    var step = tutorialSteps[tutIdx];
    clearHighlight();
    if (step.targetId === 'panel-esign') switchTab('esign');
    else if (step.targetId === 'panel-deadlines' || step.targetId === 'missing-docs-strip') switchTab('deadlines');
    var target = document.getElementById(step.targetId);
    if (target) target.classList.add('tut-highlight');
    tutBody.innerHTML = '<div class="mono">Step ' + (tutIdx + 1) + ' of ' + tutorialSteps.length + '</div>'
      + '<h3 style="margin:6px 0 8px;">' + esc(step.title) + '</h3>'
      + '<p style="margin:0;color:var(--ink-secondary);">' + esc(step.body) + '</p>'
      + '<div class="tut-footer"><button type="button" id="tut-skip">Close</button>'
      + '<div><button type="button" id="tut-prev"' + (tutIdx === 0 ? ' disabled' : '') + '>Back</button> '
      + '<button type="button" class="btn-accent" id="tut-next">' + (tutIdx === tutorialSteps.length - 1 ? 'Finish' : 'Next') + '</button></div></div>';
    tutModal.classList.add('open');
    var skip = document.getElementById('tut-skip');
    var prev = document.getElementById('tut-prev');
    var next = document.getElementById('tut-next');
    if (skip) skip.addEventListener('click', closeTutorial);
    if (prev) prev.addEventListener('click', function () { openTutorial(tutIdx - 1); });
    if (next) next.addEventListener('click', function () { if (tutIdx >= tutorialSteps.length - 1) closeTutorial(); else openTutorial(tutIdx + 1); });
  }
  var tutBtn = document.getElementById('replay-tutorial');
  if (tutBtn) tutBtn.addEventListener('click', function () { openTutorial(0); });
  if (tutModal) tutModal.addEventListener('click', function (e) { if (e.target === tutModal) closeTutorial(); });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
    if (e.key === 'Escape') { closePalette(); closeTutorial(); closeExtModal(); }
  });
`;

/** Render the inline zero-dependency client script with embedded tutorial steps. */
export function renderClientScript(steps: readonly TaxPrepTutorialStep[]): string {
  const stepsJson = JSON.stringify(steps).replaceAll('<', '\u003c');
  return [
    '(function () {',
    `  var tutorialSteps = ${stepsJson};`,
    CORE_HELPERS_JS,
    TABS_AND_FILTERS_JS,
    EXTENSION_AND_COMPUTE_JS,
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
