/**
 * Browser script for the Government Form workstation, split-pane drill-down,
 * pop-out BroadcastChannel sync, PY compare, Form 1116, mapping, and LOS.
 */

const GF_CORE_JS = `
  var gfState = { data: null, formId: '1040', boxId: null, workpaperId: null, sourceId: null, split: false, tokens: [], mappings: [] };
  var gfChannel = null;
  try { gfChannel = new BroadcastChannel('sovereign-govform'); } catch (_) { gfChannel = null; }
  function gfMoney(cents) {
    if (cents === null || cents === undefined) return '—';
    var n = Number(cents);
    var neg = n < 0;
    var abs = Math.abs(n);
    var whole = String(Math.floor(abs / 100)).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',');
    var frac = String(abs % 100);
    if (frac.length < 2) frac = '0' + frac;
    return (neg ? '-$' : '$') + whole + '.' + frac;
  }
  function gfPost(path, body) {
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
  }
  function gfBroadcast(msg) {
    if (gfChannel) gfChannel.postMessage(msg);
  }
`;

const GF_RENDER_FORM_JS = `
  function gfFillFormSelect(forms) {
    var sel = document.getElementById('gf-form');
    if (!sel || sel.options.length) return;
    (forms || []).forEach(function (id) {
      var opt = document.createElement('option');
      opt.value = id; opt.textContent = id; sel.appendChild(opt);
    });
  }
  function gfFlagHtml(flags) {
    return (flags || []).map(function (f) { return '<span class="gov-flag">' + esc(f) + '</span>'; }).join('');
  }
  function gfFormHead(showPy) {
    var py = showPy ? '<span class="num py-col">PRIOR YEAR</span>' : '';
    return '<div class="gov-head' + (showPy ? '' : ' gov-nopy') + '"><span>LINE</span><span>DESCRIPTION</span>'
      + py + '<span class="num">CURRENT YEAR</span><span class="gov-flag-slot">FLAG</span></div>';
  }
  function gfRenderBoxes() {
    var data = gfState.data; if (!data) return;
    var showPy = !!(document.getElementById('gf-py-toggle') || {}).checked;
    var title = document.getElementById('gf-form-title');
    var box = document.getElementById('gf-boxes');
    if (title) title.textContent = gfState.formId;
    if (!box) return;
    box.classList.toggle('gov-nopy', !showPy);
    var rows = (data.boxes || []).filter(function (b) { return b.formId === gfState.formId; });
    box.innerHTML = gfFormHead(showPy) + (rows.map(function (b) {
      var py = showPy ? '<span class="py-col">' + gfMoney(b.columns.pyCents) + '</span>' : '';
      var badge = b.reviewBadge ? '<span class="pill pill-amber">OVERRIDE</span>' : '';
      return '<div class="gov-box' + (showPy ? '' : ' gov-nopy') + '" data-box="' + esc(b.boxId) + '" data-kind="' + esc(b.drillDown.kind) + '">'
        + '<span class="mono">' + esc(b.line) + '</span><span>' + esc(b.label) + ' ' + badge + '</span>'
        + py + '<span class="amt">' + gfMoney(b.columns.finalCents) + '</span><span class="gov-flag-slot">' + gfFlagHtml(b.pyFlags) + '</span></div>';
    }).join('') || '<div class="mono">No boxes on this form.</div>');
    box.querySelectorAll('.gov-box').forEach(function (el) {
      el.addEventListener('dblclick', function () { gfOpenBox(el.getAttribute('data-box')); });
      el.addEventListener('click', function () { gfOpenBox(el.getAttribute('data-box')); });
    });
  }
`;

const GF_DRILL_JS = `
  function gfFindBox(boxId) {
    return ((gfState.data && gfState.data.boxes) || []).filter(function (b) { return b.boxId === boxId; })[0];
  }
  function gfRenderWorkpaper(wp) {
    if (!wp) return '<div class="mono">No workpaper.</div>';
    var head = '<table class="wp-grid"><thead><tr><th>ROW</th><th class="num">PY</th><th class="num">AUTO-FLOW</th><th class="num">OVERRIDE</th><th class="num">DELTA</th><th class="num">FINAL</th><th class="src">SOURCE</th></tr></thead><tbody>';
    var body = (wp.rows || []).map(function (r) {
      var ovr = r.columns.overrideCents === null ? '<span class="ovr-blank muted"> </span>' : '<span class="ovr-set">' + gfMoney(r.columns.overrideCents) + '</span>';
      var src = r.source ? '<button type="button" class="btn-sm gf-src" data-src="' + esc(r.source.sourceId) + '">Source</button>' : '';
      return '<tr data-status="' + esc(r.status) + '"><td>' + esc(r.label) + ' <span class="mono">' + esc(r.status) + '</span></td>'
        + '<td class="num">' + gfMoney(r.columns.pyCents) + '</td><td class="num">' + gfMoney(r.columns.autoFlowCents) + '</td>'
        + '<td class="num">' + ovr + '</td><td class="num">' + gfMoney(r.columns.deltaCents) + '</td><td class="num">' + gfMoney(r.columns.finalCents) + '</td><td class="src">' + src + '</td></tr>';
    }).join('');
    var t = wp.totals || {};
    var foot = '<tr><td><strong>TOTAL</strong></td><td class="num">' + gfMoney(t.pyCents) + '</td><td class="num">' + gfMoney(t.autoFlowCents)
      + '</td><td class="num">' + gfMoney(t.overrideCents) + '</td><td class="num">' + gfMoney(t.deltaCents) + '</td><td class="num">' + gfMoney(t.finalCents) + '</td><td class="src"></td></tr>';
    return head + body + foot + '</tbody></table>'
      + '<div class="form-grid" style="margin-top:8px;"><div class="field"><label>Override $</label><input id="gf-ovr-amt" type="number" step="0.01" /></div>'
      + '<div class="field"><label>Reason memo</label><input id="gf-ovr-reason" placeholder="Required reason memo" /></div></div>'
      + '<div class="actions"><button id="gf-ovr-save" type="button" class="btn-accent btn-sm">Save Override Adjustment</button>'
      + '<button id="gf-row-add" type="button" class="btn-sm">Add Row</button>'
      + '<button id="gf-row-archive" type="button" class="btn-sm">Archive Closed Account</button>'
      + '<button id="gf-row-delete" type="button" class="btn-sm">Delete Bad Auto-Flow Row</button></div>';
  }
  function gfRenderSource(sourceId) {
    var src = ((gfState.data && gfState.data.sources) || []).filter(function (s) { return s.sourceId === sourceId; })[0];
    if (!src) return '<div class="mono">Source document not found.</div>';
    return '<div><strong>' + esc(src.title) + '</strong>' + (src.fields || []).map(function (f) {
      return '<div class="sum-row"><span>' + esc(f.label) + '</span><strong>' + esc(f.value) + '</strong></div>';
    }).join('') + '</div>';
  }
`;

const GF_OPEN_JS = `
  function gfOpenBox(boxId) {
    var b = gfFindBox(boxId); if (!b) return;
    gfState.boxId = boxId;
    var detail = document.getElementById('gf-detail');
    var title = document.getElementById('gf-detail-title');
    if (b.drillDown.kind === 'source') {
      gfState.sourceId = (b.drillDown.sources[0] || {}).sourceId || null;
      gfState.workpaperId = null;
      if (title) title.textContent = 'Source document (1-to-1 pass-through)';
      if (detail) detail.innerHTML = gfRenderSource(gfState.sourceId);
    } else {
      gfState.workpaperId = b.drillDown.workpaperId;
      var wp = ((gfState.data && gfState.data.workpapers) || []).filter(function (w) { return w.workpaperId === gfState.workpaperId; })[0];
      if (title) title.textContent = 'Glass-Box Workpaper';
      if (detail) detail.innerHTML = gfRenderWorkpaper(wp);
      gfBindWorkpaperActions(wp);
    }
    gfBroadcast({ type: 'select', boxId: boxId, workpaperId: gfState.workpaperId, sourceId: gfState.sourceId, formId: gfState.formId });
  }
  function gfBindWorkpaperActions(wp) {
    var save = document.getElementById('gf-ovr-save');
    if (save) save.addEventListener('click', function () { gfSaveOverride(wp); });
    document.querySelectorAll('.gf-src').forEach(function (btn) {
      btn.addEventListener('click', function () {
        gfState.sourceId = btn.getAttribute('data-src');
        var detail = document.getElementById('gf-detail');
        if (detail) detail.innerHTML = gfRenderSource(gfState.sourceId) + gfRenderWorkpaper(wp);
        gfBindWorkpaperActions(wp);
        gfBroadcast({ type: 'select', sourceId: gfState.sourceId, workpaperId: gfState.workpaperId });
      });
    });
    var add = document.getElementById('gf-row-add');
    if (add) add.addEventListener('click', function () { gfRowAction('add', wp); });
    var arch = document.getElementById('gf-row-archive');
    if (arch) arch.addEventListener('click', function () { gfRowAction('archive', wp); });
    var del = document.getElementById('gf-row-delete');
    if (del) del.addEventListener('click', function () { gfRowAction('delete', wp); });
  }
`;

const GF_ACTIONS_JS = `
  function gfSaveOverride(wp) {
    if (!wp || !wp.rows || !wp.rows.length) return;
    var row = wp.rows.filter(function (r) { return r.status === 'active'; })[0];
    var amt = Number((document.getElementById('gf-ovr-amt') || {}).value);
    var reason = (document.getElementById('gf-ovr-reason') || {}).value || '';
    gfPost('/api/govform/override', {
      workpaperId: wp.workpaperId, rowId: row.rowId, formId: wp.formId, line: wp.line,
      overrideDollars: amt, reasonMemo: reason, actor: 'Jordan Hale CPA', seat: 'partner'
    }).then(function () { return gfLoad(); }).then(function () { gfOpenBox(gfState.boxId); });
  }
  function gfRowAction(action, wp) {
    if (!wp || !wp.rows || !wp.rows.length) return;
    var row = wp.rows.filter(function (r) { return r.status === 'active'; })[0];
    gfPost('/api/govform/row', { action: action, workpaperId: wp.workpaperId, rowId: row ? row.rowId : 'manual-1', label: 'Manual row', actor: 'Jordan Hale CPA', seat: 'senior' })
      .then(function () { return gfLoad(); }).then(function () { gfOpenBox(gfState.boxId); });
  }
  function gfRender1116() {
    var box = document.getElementById('gf-1116'); if (!box || !gfState.data) return;
    var rec = gfState.data.form1116 || { rows: [] };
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
        var detail = document.getElementById('gf-detail');
        if (detail) detail.innerHTML = gfRenderSource(gfState.sourceId);
      });
    });
  }
`;

const GF_SIDE_JS = `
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
    if (badge) badge.textContent = items.length ? ('Override review badge: ' + items.length + ' pending') : 'Override review badge: clear';
    if (q) q.innerHTML = items.length ? items.map(function (a) {
      return '<div class="item"><strong>' + esc(a.formId + ' ' + a.line) + '</strong> ' + gfMoney(a.originalCents) + ' → ' + gfMoney(a.newCents)
        + '<div class="mono">' + esc(a.actor + ' / ' + a.seat + ' · ' + a.timestamp) + '</div><div>' + esc(a.reasonMemo) + '</div></div>';
    }).join('') : 'No override adjustments.';
    if (audit) audit.innerHTML = ((gfState.data && gfState.data.audit) || []).map(function (e) {
      return '<div>' + esc(e.timestamp + ' ' + e.action + ' ' + e.rowId + ' — ' + e.detail) + '</div>';
    }).join('') || 'No workpaper audit events.';
  }
  function gfRenderCompare() {
    var pane = document.getElementById('gf-compare'); if (!pane || !gfState.data) return;
    var rows = gfState.data.boxes || [];
    var cmpHead = function (amountLabel, pyClass) {
      return '<div class="gov-head gov-cmp"><span>LINE</span><span>DESCRIPTION</span><span class="num' + (pyClass || '') + '">' + amountLabel + '</span><span class="gov-flag-slot">FLAG</span></div>';
    };
    pane.innerHTML = '<div class="gov-form-paper" id="gf-cmp-py"><h3>Prior Year</h3>' + cmpHead('PRIOR YEAR', ' py-col') + rows.map(function (b) {
      return '<div class="gov-box gov-cmp" data-sync="' + esc(b.boxId) + '"><span class="mono">' + esc(b.formId + ' ' + b.line) + '</span><span>' + esc(b.label) + '</span><span class="amt py-col">' + gfMoney(b.columns.pyCents) + '</span><span class="gov-flag-slot"></span></div>';
    }).join('') + '</div><div class="gov-form-paper" id="gf-cmp-cy"><h3>Current Year</h3>' + cmpHead('CURRENT YEAR') + rows.map(function (b) {
      return '<div class="gov-box gov-cmp" data-sync="' + esc(b.boxId) + '"><span class="mono">' + esc(b.formId + ' ' + b.line) + '</span><span>' + esc(b.label) + '</span><span class="amt">' + gfMoney(b.columns.finalCents) + '</span><span class="gov-flag-slot">' + gfFlagHtml(b.pyFlags) + '</span></div>';
    }).join('') + '</div>';
    var left = document.getElementById('gf-cmp-py');
    var right = document.getElementById('gf-cmp-cy');
    if (left && right) {
      left.addEventListener('scroll', function () { right.scrollTop = left.scrollTop; });
      right.addEventListener('scroll', function () { left.scrollTop = right.scrollTop; });
    }
  }
`;

const GF_MAP_JS = `
  function gfTokenize() {
    var text = (document.getElementById('gf-statement') || {}).value || '';
    gfPost('/api/govform/tokenize', { text: text, sourceKind: 'talent' }).then(function (res) {
      gfState.tokens = res.tokens || [];
      var box = document.getElementById('gf-tokens');
      if (!box) return;
      box.innerHTML = gfState.tokens.map(function (t, i) {
        return '<span class="map-token" data-idx="' + i + '">' + esc(t) + '</span>';
      }).join('');
      box.querySelectorAll('.map-token').forEach(function (el) {
        el.addEventListener('click', function () {
          var field = (document.getElementById('gf-map-field') || {}).value || 'amount';
          gfPost('/api/govform/map', { tokenIndex: Number(el.getAttribute('data-idx')), tokens: gfState.tokens, taxField: field, fieldId: 'map-' + el.getAttribute('data-idx') })
            .then(function (mapped) { el.classList.add('mapped'); gfState.mappings.push(mapped.mapping); });
        });
      });
    });
  }
  function gfSaveTemplate() {
    gfPost('/api/govform/template', {
      templateId: 'payer-crescent',
      payerName: (document.getElementById('gf-payer') || {}).value || 'Payer',
      statementKind: 'talent',
      mappings: gfState.mappings
    }).then(function () { return gfLoad(); });
  }
`;

const GF_LOAD_JS = `
  function gfPaint() {
    if (!gfState.data) return;
    gfFillFormSelect(gfState.data.forms);
    gfRenderBoxes();
    gfRender1116();
    gfRenderLos();
    gfRenderQueue();
    var tpls = document.getElementById('gf-templates');
    if (tpls) tpls.textContent = ((gfState.data.payerTemplates) || []).map(function (t) { return t.payerName; }).join(', ') || 'No payer templates saved.';
    var stmt = document.getElementById('gf-statement');
    if (stmt && !stmt.value) stmt.value = gfState.data.sampleStatement || '';
  }
  function gfLoad() {
    return gfPost('/api/govform/workstation', {}).then(function (data) { gfState.data = data; gfPaint(); });
  }
  function gfPopout(view) {
    window.open('/gov/popout?view=' + encodeURIComponent(view), 'sovereign-' + view, 'width=720,height=800');
  }
  function gfBindChrome() {
    var formSel = document.getElementById('gf-form');
    if (formSel) formSel.addEventListener('change', function () { gfState.formId = formSel.value; gfRenderBoxes(); gfBroadcast({ type: 'form', formId: gfState.formId }); });
    var py = document.getElementById('gf-py-toggle');
    if (py) py.addEventListener('change', function () { gfRenderBoxes(); });
    var cmp = document.getElementById('gf-compare-btn');
    if (cmp) cmp.addEventListener('click', function () {
      var pane = document.getElementById('gf-compare');
      if (pane) pane.classList.toggle('hidden');
      gfRenderCompare();
    });
    var split = document.getElementById('gf-split-btn');
    if (split) split.addEventListener('click', function () {
      gfState.split = !gfState.split;
      var shell = document.getElementById('gf-shell');
      if (shell) shell.classList.toggle('gov-split', gfState.split);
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
      t.addEventListener('click', function () { gfLoad(); });
    });
    if (gfChannel) gfChannel.onmessage = function (ev) {
      var msg = ev.data || {};
      if (msg.formId) { gfState.formId = msg.formId; gfRenderBoxes(); }
      if (msg.boxId) gfOpenBox(msg.boxId);
    };
  }
  gfBindChrome();
`;

/** Inline client script for the Government Form workstation. */
export const GOVERNMENT_FORM_CLIENT_SCRIPT = [
  GF_CORE_JS,
  GF_RENDER_FORM_JS,
  GF_DRILL_JS,
  GF_OPEN_JS,
  GF_ACTIONS_JS,
  GF_SIDE_JS,
  GF_MAP_JS,
  GF_LOAD_JS,
].join('\n');
