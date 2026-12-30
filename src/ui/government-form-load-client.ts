/**
 * Government Form workstation load, paint, and chrome bindings.
 */
export const GF_LOAD_JS = `
  function gfPaint() {
    if (!gfState.data) return;
    gfFillIdentity();
    gfFillAmounts();
    gfShowForm(gfState.formId);
    gfRender1116();
    gfRenderLos();
    gfRenderQueue();
    var tpls = document.getElementById('gf-templates');
    if (tpls) tpls.textContent = ((gfState.data.payerTemplates) || []).map(function (t) { return t.payerName; }).join(', ') || 'No payer templates saved.';
    var stmt = document.getElementById('gf-statement');
    if (stmt && !stmt.value) stmt.value = gfState.data.sampleStatement || '';
    if (gfState.data.tieOut && typeof rwPaintTieOut === 'function') rwPaintTieOut(gfState.data.tieOut);
    if (gfState.data.workspace && typeof rwPaintLists === 'function') rwPaintLists(gfState.data.workspace);
    if (typeof gfPaint8949 === 'function') gfPaint8949();
    var openForm = gfState.data.returnForm === '1120-S' ? 'f1120s' : gfState.data.returnForm === '1065' ? 'f1065' : gfState.formId;
    if (gfState.data.returnForm && gfState.formId === '1040' && gfState.data.returnForm !== '1040') gfShowForm(openForm);
    else if (typeof gfPaintNav === 'function') gfPaintNav();
  }
  function gfLoad() {
    return gfPost('/api/govform/workstation', {}).then(function (data) { gfState.data = data; gfPaint(); });
  }
  function gfPopout(view) {
    window.open('/gov/popout?view=' + encodeURIComponent(view), 'sovereign-' + view, 'width=900,height=1000');
  }
  function gfBindChrome() {
    document.body.classList.toggle('govform-open', false);
    document.querySelectorAll('.gov-nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () { gfShowForm(btn.getAttribute('data-form')); });
    });
    document.querySelectorAll('.gov-nav-label').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.parentElement;
        if (group) group.classList.toggle('collapsed');
      });
    });
    var py = document.getElementById('gf-py-toggle');
    if (py) py.addEventListener('change', function () { gfFillAmounts(); });
    var cmp = document.getElementById('gf-compare-btn');
    if (cmp) cmp.addEventListener('click', function () {
      var pane = document.getElementById('gf-compare');
      var desk = document.getElementById('gf-form-pane');
      var drawer = document.getElementById('gf-detail-pane');
      if (pane) pane.classList.toggle('hidden');
      var comparing = !!(pane && !pane.classList.contains('hidden'));
      if (desk) desk.classList.toggle('hidden', comparing);
      if (drawer && comparing) drawer.classList.add('hidden');
      gfRenderCompare();
    });
    var split = document.getElementById('gf-split-btn');
    if (split) split.addEventListener('click', function () {
      gfState.split = !gfState.split;
      var shell = document.getElementById('gf-shell');
      if (shell) shell.classList.toggle('gov-split', gfState.split);
      if (gfState.split) gfOpenDrawer();
    });
    var pf = document.getElementById('gf-popout-form'); if (pf) pf.addEventListener('click', function () { gfPopout('form'); });
    var pw = document.getElementById('gf-popout-wp'); if (pw) pw.addEventListener('click', function () { gfPopout('workpaper'); });
    var ps = document.getElementById('gf-popout-src'); if (ps) ps.addEventListener('click', function () { gfPopout('source'); });
    var exp = document.getElementById('gf-export-xlsx');
    if (exp) exp.addEventListener('click', function () {
      fetch('/api/govform/export-xlsx', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.blob(); }).then(function (blob) {
          var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sovereign-workpaper-binder.xlsx'; a.click();
        });
    });
    var tok = document.getElementById('gf-tokenize'); if (tok) tok.addEventListener('click', gfTokenize);
    var sav = document.getElementById('gf-save-template'); if (sav) sav.addEventListener('click', gfSaveTemplate);
    document.querySelectorAll('.tab[data-tab="govform"]').forEach(function (t) {
      t.addEventListener('click', function () { document.body.classList.add('govform-open'); gfLoad(); });
    });
    document.querySelectorAll('.tab[data-tab]').forEach(function (t) {
      t.addEventListener('click', function () {
        if (t.getAttribute('data-tab') !== 'govform') document.body.classList.remove('govform-open');
      });
    });
    gfBindAmountBoxes();
    gfShowForm('1040');
    if (gfChannel) gfChannel.onmessage = function (ev) {
      var msg = ev.data || {};
      if (msg.formId) gfShowForm(msg.formId);
      if (msg.boxId) gfOpenBox(msg.boxId);
    };
  }
  gfBindChrome();
`;

/** Return the workstation load script used by the local Web UI. */
export function governmentFormLoadScript(): string {
  return GF_LOAD_JS;
}

const SHARED_FORMS = new Set(['f4562', 'f4797', 'wp-identity', 'wp-4562', 'wp-4797', 'wp-takeover', 'wp-tieout', 'cpa-queue']);

function businessFormOwner(formId: string): string | null {
  if (formId.startsWith('f1120s') || formId === 'f7203') return '1120-S';
  if (formId.startsWith('f1065') || formId === 'partnerBasis') return '1065';
  return null;
}

/** True when a form id belongs on the open return. */
export function formBelongsToReturn(formId: string, returnForm: string): boolean {
  if (SHARED_FORMS.has(formId) || formId.startsWith('wp-')) return true;
  const owner = businessFormOwner(formId);
  if (owner !== null) return owner === returnForm;
  return returnForm === '1040';
}

/** Default form opened for a return type. */
export function defaultFormForReturn(returnForm: string): string {
  if (returnForm === '1120-S') return 'f1120s';
  if (returnForm === '1065') return 'f1065';
  return '1040';
}
