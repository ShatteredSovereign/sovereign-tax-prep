/** Tab names are trusted static labels with HTML entities. Quick Jump reads their displayed text. */
const tabs = [
  ['deadlines', 'Busy-Season Deadline Board'],
  ['esign', 'Form 8879 &amp; E-Sign Packets'],
  ['entity', 'Entity Profile'],
  ['govform', 'Government Form Workstation'],
  ['clientreturn', 'Return Setup &amp; Tax Packet'],
  ['compute', 'Quick Compute (1040 + State)'],
  ['package', 'Delivery Package'],
  ['whatif', 'What-If Tax Planning'],
  ['estimates', 'Quarterly Estimates'],
  ['worksheets', 'Glass-Box Worksheets &amp; Overrides'],
  ['compliance', 'Compliance &amp; §7216'],
  ['license', 'License &amp; Updates'],
] as const;

/** Tie every tab to the panel it activates, including keyboard and palette entry. */
export function renderWorkstationTabs(): string {
  const controls = tabs.map(([id, label]) => {
    const active = id === 'deadlines';
    return `<button type="button" role="tab" aria-selected="${String(active)}" aria-controls="panel-${id}" class="tab${active ? ' active' : ''}" data-tab="${id}">${label}</button>`;
  });
  return '<nav class="tabs" role="tablist" aria-label="Tax Prep">' + controls.join('') + '</nav>';
}

/** Move to the selected work area, even when activated by a button at the bottom of another panel. */
export const TABS_AND_FILTERS_JS = `
  function switchTab(name) {
    var panel = document.getElementById('panel-' + name);
    if (!panel) return;
    document.body.classList.toggle('govform-open', name === 'govform');
    document.querySelectorAll('.tab').forEach(function (b) {
      var id = b.getAttribute('data-tab');
      var selected = id === name;
      b.classList.toggle('active', selected);
      b.setAttribute('aria-selected', String(selected));
      var el = document.getElementById('panel-' + id);
      if (el) el.classList.toggle('hidden', !selected);
    });
    panel.setAttribute('tabindex', '-1');
    panel.focus({preventScroll:true});
    panel.scrollIntoView({block:'start'});
  }
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab') || 'deadlines'); });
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
`;

/** Quick Jump invokes the same handlers as a direct click, including return refresh. */
export const PALETTE_AND_TUTORIAL_JS = `
  var palette = document.getElementById('cmd-palette');
  var paletteInput = document.getElementById('cmd-input');
  var paletteResults = document.getElementById('cmd-results');
  function collectJumpItems() {
    var items = Array.from(document.querySelectorAll('.tab[data-tab]'), function (button) {
      return { label: button.textContent.trim(), meta: 'Tab', act: function () { button.click(); } };
    });
    items.push(
      { label: 'Replay tutorial', meta: 'Walkthrough', act: function () { openTutorial(0); } },
      { label: 'Switch theme', meta: 'Theme', act: function () { if (themeBtn) themeBtn.click(); } }
    );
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
    if (e.key === 'Escape') { closePalette(); closeTutorial(); }
  });
`;
