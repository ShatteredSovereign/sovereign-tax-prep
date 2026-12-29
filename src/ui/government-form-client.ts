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

const GF_IRS_JS = `
  var GF_TITLES = {
    '1040': 'Form 1040', sch1: 'Schedule 1', sch2: 'Schedule 2', sch3: 'Schedule 3',
    schA: 'Schedule A', schB: 'Schedule B', schC: 'Schedule C', schD: 'Schedule D',
    schE: 'Schedule E', schF: 'Schedule F', schSE: 'Schedule SE',
    f1116: 'Form 1116', f4562: 'Form 4562', f4797: 'Form 4797', f6251: 'Form 6251',
    f8582: 'Form 8582', f8949: 'Form 8949', f8959: 'Form 8959', f8960: 'Form 8960',
    f8995A: 'Form 8995-A', los: 'Oil & Gas LOS', statements: 'Non-Standard Statements',
    'cpa-queue': 'CPA Review Queue'
  };
  function gfShowPy() {
    return !!(document.getElementById('gf-py-toggle') || {}).checked;
  }
  function gfFindBox(boxId) {
    return ((gfState.data && gfState.data.boxes) || []).filter(function (b) { return b.boxId === boxId; })[0];
  }
  function gfSetText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value == null ? '' : String(value);
  }
  function gfCheckHtml(on, label) {
    return '<span class="irs-check"><span class="irs-box' + (on ? ' on' : '') + '">' + (on ? 'X' : '') + '</span>' + esc(label) + '</span>';
  }
  function gfFillNames(face) {
    var t = face.taxpayer || {};
    var s = face.spouse || {};
    gfSetText('irs-first-name', t.firstName);
    gfSetText('irs-last-name', t.lastName);
    gfSetText('irs-ssn', t.ssn);
    gfSetText('irs-spouse-first', s.firstName || '');
    gfSetText('irs-spouse-last', s.lastName || '');
    gfSetText('irs-spouse-ssn', s.ssn || '');
    gfSetText('irs-street', t.streetAddress);
    gfSetText('irs-city', t.city);
    gfSetText('irs-state', t.state);
    gfSetText('irs-zip', t.zip);
  }
  function gfFillStatus(face) {
    var fs = face.filingStatus;
    var map = { single: 'irs-fs-single', mfj: 'irs-fs-mfj', mfs: 'irs-fs-mfs', hoh: 'irs-fs-hoh', qss: 'irs-fs-qss' };
    var labels = { single: 'Single', mfj: 'Married filing jointly', mfs: 'Married filing separately (MFS)', hoh: 'Head of household (HOH)', qss: 'Qualifying surviving spouse (QSS)' };
    Object.keys(map).forEach(function (k) {
      var el = document.getElementById(map[k]);
      if (el) el.innerHTML = gfCheckHtml(fs === k, labels[k]);
    });
    var dy = document.getElementById('irs-digital-yes');
    var dn = document.getElementById('irs-digital-no');
    if (dy) dy.innerHTML = gfCheckHtml(!!face.digitalAssetsYes, 'Yes');
    if (dn) dn.innerHTML = gfCheckHtml(!face.digitalAssetsYes, 'No');
    var pecYou = document.getElementById('irs-pec-you');
    var pecSpouse = document.getElementById('irs-pec-spouse');
    if (pecYou) pecYou.innerHTML = gfCheckHtml(!!face.presidentialCampaignYou, 'You');
    if (pecSpouse) pecSpouse.innerHTML = gfCheckHtml(!!face.presidentialCampaignSpouse, 'Spouse');
  }
  function gfFillChecksAndDeps(face) {
    var t = face.taxpayer || {};
    var std = document.getElementById('irs-std-checks');
    if (std) std.innerHTML = '<strong>Standard Deduction</strong> Someone can claim: '
      + gfCheckHtml(!!face.claimedAsDependent, 'You as a dependent') + ' '
      + gfCheckHtml(!!face.spouseClaimedAsDependent, 'Your spouse as a dependent')
      + '. Age/Blindness: ' + gfCheckHtml(!!t.bornBeforeJan2Cutoff, 'You: Were born before January 2, 1961')
      + ' ' + gfCheckHtml(!!t.blind, 'Are blind');
    var body = document.getElementById('irs-deps-body');
    if (!body) return;
    var rows = (face.dependents || []).slice(0, 4);
    while (rows.length < 4) rows.push(null);
    body.innerHTML = rows.map(function (d) {
      if (!d) return '<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>';
      var cred = (d.childTaxCredit ? 'Child tax credit' : '') + (d.otherDependentCredit ? ' Credit for other dependents' : '');
      return '<tr><td>' + esc(d.firstName + ' ' + d.lastName) + '</td><td>' + esc(d.ssn) + '</td><td>' + esc(d.relationship) + '</td><td>' + esc(cred) + '</td></tr>';
    }).join('');
  }
  function gfFillPreparer(face) {
    var prep = face.paidPreparer;
    gfSetText('irs-preparer-name', prep ? prep.preparerName : "Preparer's name");
    gfSetText('irs-preparer-ptin', prep ? prep.ptin : 'PTIN');
    gfSetText('irs-preparer-firm', prep ? (prep.firmName + ' · ' + prep.firmEin) : "Firm's name / EIN / Address / Phone");
  }
  function gfFillIdentity() {
    var face = gfState.data && gfState.data.returnFace;
    if (!face) return;
    gfFillNames(face);
    gfFillStatus(face);
    gfFillChecksAndDeps(face);
    gfFillPreparer(face);
  }
  function gfFillAmounts() {
    var showPy = gfShowPy();
    document.querySelectorAll('.irs-sheet').forEach(function (sheet) {
      sheet.classList.toggle('gov-nopy', !showPy);
    });
    document.querySelectorAll('.irs-amt[data-box]').forEach(function (el) {
      var box = gfFindBox(el.getAttribute('data-box'));
      el.textContent = box ? gfMoney(box.columns.finalCents) : '';
      el.classList.toggle('override', !!(box && box.reviewBadge));
    });
    document.querySelectorAll('.irs-py[data-py]').forEach(function (el) {
      var box = gfFindBox(el.getAttribute('data-py'));
      el.textContent = box ? gfMoney(box.columns.pyCents) : '';
    });
  }
  function gfFormHasValues(formId) {
    return ((gfState.data && gfState.data.boxes) || []).some(function (b) {
      return b.formId === formId && ((b.columns.finalCents || 0) !== 0 || b.reviewBadge);
    });
  }
  function gfFormHasOverride(formId) {
    return ((gfState.data && gfState.data.boxes) || []).some(function (b) { return b.formId === formId && b.reviewBadge; });
  }
  function gfPaintNav() {
    document.querySelectorAll('.gov-nav-item').forEach(function (btn) {
      var id = btn.getAttribute('data-form');
      btn.classList.toggle('active', id === gfState.formId);
      var dot = btn.querySelector('.gov-nav-dot');
      if (!dot) return;
      var support = id === 'los' || id === 'statements' || id === 'cpa-queue';
      var on = support || gfFormHasValues(id);
      dot.classList.toggle('empty', !on);
      dot.classList.toggle('override', gfFormHasOverride(id));
    });
  }
  function gfShowForm(formId) {
    gfState.formId = formId;
    var title = document.getElementById('gf-form-title');
    if (title) title.textContent = GF_TITLES[formId] || formId;
    document.querySelectorAll('[data-form-sheet]').forEach(function (el) {
      el.style.display = el.getAttribute('data-form-sheet') === formId ? '' : 'none';
    });
    gfPaintNav();
    gfBroadcast({ type: 'form', formId: formId });
  }
  function gfBindAmountBoxes() {
    document.querySelectorAll('.irs-amt[data-box]').forEach(function (el) {
      el.addEventListener('dblclick', function (ev) {
        ev.preventDefault();
        gfOpenBox(el.getAttribute('data-box'));
      });
      el.addEventListener('click', function () {
        document.querySelectorAll('.irs-amt').forEach(function (n) { n.style.outline = ''; });
        el.style.outline = '2px solid #1d4ed8';
      });
    });
  }
  function gfFillSheetYear(root, py) {
    root.querySelectorAll('.irs-amt[data-box]').forEach(function (el) {
      var box = gfFindBox(el.getAttribute('data-box'));
      el.textContent = box ? gfMoney(py ? box.columns.pyCents : box.columns.finalCents) : '';
    });
  }
  function gfCloneFormSheets(py) {
    var wrap = document.createElement('div');
    document.querySelectorAll('#gf-boxes [data-form-sheet="' + gfState.formId + '"]').forEach(function (src) {
      if (src.style.display === 'none') return;
      var clone = src.cloneNode(true);
      clone.querySelectorAll('[id]').forEach(function (el) { el.removeAttribute('id'); });
      wrap.appendChild(clone);
    });
    wrap.querySelectorAll('.irs-py').forEach(function (el) { el.style.display = 'none'; });
    wrap.querySelectorAll('.irs-line').forEach(function (el) { el.classList.add('gov-nopy-line'); });
    gfFillSheetYear(wrap, py);
    return wrap;
  }
  function gfRenderCompare() {
    var pane = document.getElementById('gf-compare'); if (!pane || !gfState.data) return;
    pane.innerHTML = '';
    var left = document.createElement('div');
    var right = document.createElement('div');
    left.appendChild(gfCloneFormSheets(true));
    right.appendChild(gfCloneFormSheets(false));
    pane.appendChild(left);
    pane.appendChild(right);
  }
`;

const GF_DRILL_JS = `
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
    return '<div class="mono" style="margin-bottom:6px;">PY | Auto-Flow | Override | Delta | Final</div>' + head + body + foot + '</tbody></table>'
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
  function gfOpenDrawer() {
    var pane = document.getElementById('gf-detail-pane');
    var shell = document.getElementById('gf-shell');
    if (pane) pane.classList.remove('hidden');
    if (shell) shell.classList.remove('gov-drawer-closed');
  }
  function gfOpenBox(boxId) {
    var b = gfFindBox(boxId); if (!b) return;
    gfState.boxId = boxId;
    gfOpenDrawer();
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
      if (title) title.textContent = 'Glass-Box Workpaper · ' + b.formId + ' ' + b.line;
      if (detail) detail.innerHTML = gfRenderWorkpaper(wp);
      gfBindWorkpaperActions(wp);
    }
    gfBroadcast({ type: 'select', boxId: boxId, workpaperId: gfState.workpaperId, sourceId: gfState.sourceId, formId: gfState.formId });
  }
`;

const GF_ACTIONS_JS = `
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
`;

const GF_SIDE_JS = `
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
      return '<div>' + esc(e.timestamp + ' ' + e.action + ' ' + e.rowId + ' — ' + e.detail) + '</div>';
    }).join('') || 'No workpaper audit events.';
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
          var field = (document.getElementById('gf-map-custom') || {}).value.trim() || (document.getElementById('gf-map-field') || {}).value || 'amount';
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

/** Inline client script for the Government Form workstation. */
export const GOVERNMENT_FORM_CLIENT_SCRIPT = [
  GF_CORE_JS,
  GF_IRS_JS,
  GF_DRILL_JS,
  GF_ACTIONS_JS,
  GF_SIDE_JS,
  GF_MAP_JS,
  GF_LOAD_JS,
].join('\n');
