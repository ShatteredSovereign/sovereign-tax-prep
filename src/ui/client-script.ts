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
    ['deadlines', 'esign', 'entity', 'compute', 'worksheets', 'compliance', 'license'].forEach(function (id) {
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
      var out = document.getElementById('compute-out');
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
      if (out) out.textContent = JSON.stringify(await res.json(), null, 2);
    });
  }
  var cmpBtn = document.getElementById('cmpGateBtn');
  if (cmpBtn) {
    cmpBtn.addEventListener('click', async function () {
      var out = document.getElementById('cmp-out');
      var res = await fetch('/api/compliance/gate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          firmId: (document.getElementById('cmp-firm') || {}).value || 'firm-1',
          clientId: (document.getElementById('cmp-client') || {}).value || 'client-1',
          providerId: (document.getElementById('cmp-provider') || {}).value || 'openai-api',
          purpose: 'disclosure',
          now: '2026-04-06'
        })
      });
      if (out) out.textContent = JSON.stringify(await res.json(), null, 2);
    });
  }
  var termsBtn = document.getElementById('terms-accept-btn');
  if (termsBtn) {
    termsBtn.addEventListener('click', async function () {
      var nameEl = document.getElementById('terms-name');
      var res = await fetch('/api/terms/accept', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ acceptedBy: (nameEl && nameEl.value) || 'Preparer', accepted: true })
      });
      if (res.ok) {
        var b = document.getElementById('terms-banner');
        if (b) b.classList.add('hidden');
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
    ENTITY_PROFILE_CLIENT_SCRIPT,
    LICENSE_CLIENT_SCRIPT,
    '})();',
  ].join('\n');
}
