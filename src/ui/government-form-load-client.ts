/**
 * Government Form workstation load, paint, and chrome bindings.
 */
const GF_MAP_JS = `
  var gfStatementVersion = 0;
  function gfClearMappings() {
    gfStatementVersion += 1;
    gfState.tokens = [];
    gfState.mappings = [];
    var tokens = document.getElementById('gf-tokens');
    if (tokens) tokens.replaceChildren();
  }
  function gfResetStatement(data) {
    gfClearMappings();
    var payer = document.getElementById('gf-payer');
    if (payer) payer.value = data.liveReturn ? '' : payer.defaultValue;
    var field = document.getElementById('gf-map-field');
    if (field) field.selectedIndex = 0;
    ['gf-statement', 'gf-map-custom'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
  }
  function gfTokenize() {
    var text = (document.getElementById('gf-statement') || {}).value || '';
    gfClearMappings();
    var version = gfStatementVersion;
    return gfPost('/api/govform/tokenize', { text: text, sourceKind: 'talent' }).then(function (res) {
      if (version !== gfStatementVersion || res.error) return;
      gfState.tokens = res.tokens || [];
      var box = document.getElementById('gf-tokens');
      if (!box) return;
      box.innerHTML = gfState.tokens.map(function (t, i) {
        return '<span class="map-token" data-idx="' + i + '">' + esc(t) + '</span>';
      }).join('');
      box.querySelectorAll('.map-token').forEach(function (el) {
        el.addEventListener('click', function () {
          if (version !== gfStatementVersion) return;
          var field = (document.getElementById('gf-map-custom') || {}).value.trim() || (document.getElementById('gf-map-field') || {}).value || 'amount';
          return gfPost('/api/govform/map', { tokenIndex: Number(el.getAttribute('data-idx')), tokens: gfState.tokens, taxField: field, fieldId: 'map-' + el.getAttribute('data-idx') })
            .then(function (mapped) {
              if (version !== gfStatementVersion || !mapped.mapping) return;
              el.classList.add('mapped');
              gfState.mappings.push(mapped.mapping);
            });
        });
      });
    });
  }
  function gfSaveTemplate() {
    return gfSaveWorkpaper('/api/govform/template', {
      templateId: 'payer-crescent',
      payerName: (document.getElementById('gf-payer') || {}).value || 'Payer',
      statementKind: 'talent',
      mappings: gfState.mappings
    });
  }
`;

/** Bind statements and comparison views to the open return. */
export const GF_LOAD_JS = GF_MAP_JS + `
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
    var comparison = document.getElementById('gf-compare');
    if (comparison && !comparison.classList.contains('hidden')) gfRenderCompare();
  }
  var gfRequest = 0;
  var gfPendingReturn = '';
  function gfContext(data) {
    var ws = data && data.workspace;
    if (!ws) return '';
    var index = ws.business.selectedOwner || 0;
    var parts = [ws.returnId || 'original', ws.form, ws.taxYear, index];
    if ((ws.business.owners || [])[index]) parts.push((ws.business.ownerReviewIds || {})[index] || 'linked');
    return parts.join('/');
  }
  function gfCloseComparison() {
    gfComparisonMode(false);
    var compare = document.getElementById('gf-compare');
    var desk = document.getElementById('gf-form-pane');
    if (compare) {
      compare.replaceChildren();
      compare.classList.add('hidden');
      compare.style.display = 'none';
    }
    if (desk) desk.classList.remove('hidden');
  }
  function gfClearReturnViews(data) {
    gfCloseComparison();
    gfResetStatement(data);
    gfSetText('gf-action-status', '');
    gfClearSelection();
  }
  function gfClearSelection() {
    gfState.boxId = gfState.workpaperId = gfState.sourceId = null;
    gfState.split = false;
    var pane = document.getElementById('gf-detail-pane');
    var shell = document.getElementById('gf-shell');
    if (pane) pane.classList.add('hidden');
    if (shell) {
      shell.classList.remove('gov-split');
      shell.classList.add('gov-drawer-closed');
    }
    var detail = document.getElementById('gf-detail');
    if (detail) detail.replaceChildren();
    gfSetText('gf-detail-title', 'Select an amount');
  }
  function gfWorkstationStatus(message) {
    var shell = document.getElementById('gf-shell');
    if (shell) {
      // The workstation grid rule comes after the shared hidden class.
      shell.classList.toggle('hidden', !!message);
      shell.style.display = message ? 'none' : '';
    }
    ['gf-compare-btn', 'gf-popout-form', 'gf-popout-wp', 'gf-popout-src', 'gf-export-xlsx', 'gf-split-btn'].forEach(function (id) {
      var control = document.getElementById(id);
      if (control) control.disabled = !!message;
    });
    if (message) {
      gfSetText('gf-form-title', message);
      gfSetText('gf-review-badge', '');
    }
  }
  function gfLoadFailed(request) {
    if (request !== gfRequest) return;
    gfPauseDetached(true);
    gfPendingReturn = '';
    gfClearReturnViews({ liveReturn: true });
    gfState.data = null;
    gfWorkstationStatus('Unable to verify the return. Reopen it from Client Return.');
  }
  function gfLoad(expectedWorkspace) {
    var request = ++gfRequest;
    gfPauseDetached(true);
    if (expectedWorkspace && gfChannel) gfChannel.postMessage({ type: 'govform-invalidated' });
    if (expectedWorkspace) gfPendingReturn = gfContext({ workspace: expectedWorkspace });
    var expected = gfPendingReturn;
    var previous = gfState.data;
    if (expected && expected !== gfContext(gfState.data)) {
      gfClearReturnViews({ liveReturn: true });
      gfState.data = null;
      gfWorkstationStatus('Opening return…');
    }
    return gfPost('/api/govform/workstation', {}).then(function (data) {
      if (request !== gfRequest) return;
      if (!data || data.error || (expected && expected !== gfContext(data))) {
        gfLoadFailed(request);
        return;
      }
      if (gfContext(previous) !== gfContext(data)) {
        if (data.workspace && (!previous || !previous.workspace ||
            previous.workspace.returnId !== data.workspace.returnId || previous.returnForm !== data.returnForm)) {
          gfState.formId = data.returnForm === '1120-S' ? 'f1120s' : data.returnForm === '1065' ? 'f1065' : '1040';
        }
        gfClearReturnViews(data);
      }
      gfPendingReturn = '';
      gfState.data = data;
      gfPaint();
      if (gfState.workpaperId && gfState.boxId) gfOpenBox(gfState.boxId);
      gfWorkstationStatus('');
      gfPauseDetached(false);
    }).catch(function () { gfLoadFailed(request); });
  }
  function gfPopout(view) {
    var existing = gfDetached.get(view);
    if (existing && !existing.child.closed && existing.ready) {
      gfPaintDetached(existing, view);
      existing.child.focus();
      return;
    }
    var child = window.open('/gov/popout?view=' + encodeURIComponent(view), '_blank', 'width=900,height=1000');
    if (child) gfDetached.set(view, { child: child, ready: false });
    else gfSetText('gf-action-status', 'This window could not open. Review the form and its details here.');
  }
  function gfBindChrome() {
    gfCloseComparison();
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
    if (py) py.addEventListener('change', function () { gfFillAmounts(); gfSyncDetached(); });
    var cmp = document.getElementById('gf-compare-btn');
    if (cmp) cmp.addEventListener('click', function () {
      var pane = document.getElementById('gf-compare');
      var desk = document.getElementById('gf-form-pane');
      var drawer = document.getElementById('gf-detail-pane');
      if (!pane || !pane.classList.contains('hidden')) { gfCloseComparison(); return; }
      gfComparisonMode(true);
      pane.classList.remove('hidden');
      pane.style.display = '';
      if (desk) desk.classList.add('hidden');
      if (drawer) drawer.classList.add('hidden');
      gfRenderCompare();
      pane.scrollIntoView({ block: 'nearest' });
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
      var context = gfContext(gfState.data);
      var ws = gfState.data && gfState.data.workspace;
      var suffix = ws && ws.live ? '-' + ws.form + '-' + ws.taxYear : '';
      rwError('gf-action-status', '');
      fetch('/api/govform/export-xlsx', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({context:context}) })
        .then(function (r) { if (!r.ok) throw new Error('Export failed.'); return r.blob(); }).then(function (blob) {
          if (context !== gfContext(gfState.data)) return;
          var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sovereign-workpaper-binder' + suffix + '.xlsx'; a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        }).catch(function () { rwError('gf-action-status', 'Could not export. Check the open client and year.'); });
    });
    var text = document.getElementById('gf-statement'); if (text) text.addEventListener('input', gfClearMappings);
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
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('message', gfDetachedReady);
      window.addEventListener('pagehide', function () { gfPauseDetached(true); });
    }
    if (gfChannel) gfChannel.onmessage = function (ev) {
      if (!ev.data || ev.data.type !== 'govform-invalidated') return;
      gfLoadFailed(++gfRequest);
      gfWorkstationStatus('The return changed in another window. Reopen it from Client Return.');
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
  if (formId.startsWith('f1120s') || formId === 'f7203' || formId === 'f1125e') return '1120-S';
  if (formId.startsWith('f1065') || formId === 'partnerBasis') return '1065';
  return null;
}

/** True when a form id belongs on the open return. */
export function formBelongsToReturn(formId: string, returnForm: string): boolean {
  if (formId === 'wp-officers') return returnForm === '1120-S';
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
