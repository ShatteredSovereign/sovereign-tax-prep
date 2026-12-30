/**
 * Browser script for the Government Form workstation, split-pane drill-down,
 * pop-out BroadcastChannel sync, PY compare, Form 1116, mapping, and LOS.
 */
import { FORM_YEAR_CLIENT } from './irs-form-1040-html.ts';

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
    var context = gfContext(gfState.data);
    var reading = path === '/api/govform/workstation';
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({}, body, { context: context })) })
      .then(function (r) { return r.json(); }).then(function (data) {
        if (reading) return data;
        if (context !== gfContext(gfState.data)) return { error: 'The open return changed.' };
        rwError('gf-action-status', data.error || '');
        return data;
      });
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
    f8995A: 'Form 8995-A', f6781: 'Form 6781', f7203: 'Form 7203',
    f1120s: 'Form 1120-S', f1120sK: 'Schedule K', f1120sL: 'Schedule L', f1120sM1: 'Schedule M-1', f1120sM2: 'Schedule M-2', f1120sK1: 'Schedule K-1',
    f1065: 'Form 1065', f1065K: 'Schedule K', f1065L: 'Schedule L', f1065M1: 'Schedule M-1', f1065M2: 'Schedule M-2', f1065K1: 'Schedule K-1', partnerBasis: 'Partner Outside Basis',
    'wp-identity': 'Identity', 'wp-w2': 'W-2 / wages', 'wp-schc': 'Schedule C workpaper', 'wp-sche': 'Schedule E workpaper',
    'wp-4562': 'Form 4562 assets', 'wp-4797': 'Form 4797 sales', 'wp-invest': 'Brokerage / crypto',
    'wp-k1': 'Schedule K-1 received', 'wp-8582': 'Form 8582 inputs', 'wp-biz': 'Business amounts', 'wp-schl': 'Schedule L workpaper',
    'wp-owner': 'Owners and basis', 'wp-takeover': 'Prior-year takeover', 'wp-tieout': 'Internal checks',
    los: 'Oil & Gas LOS', statements: 'Non-Standard Statements', 'cpa-queue': 'CPA Review Queue'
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
      + '. Age/Blindness: ' + gfCheckHtml(!!t.bornBeforeJan2Cutoff, 'You were born before January 2, ' + face.seniorCutoff)
      + ' ' + gfCheckHtml(!!t.blind, 'Are blind')
      + (!face.spouse ? '' : ' ' + gfCheckHtml(face.spouse.bornBeforeJan2Cutoff, 'Spouse was born before January 2, ' + face.seniorCutoff)
        + ' ' + gfCheckHtml(face.spouse.blind, 'Spouse is blind'));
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
  function gfDepreciationLines(year) {
    document.querySelectorAll('[data-box-row^="f4562:"]').forEach(function (row) {
      var line = row.getAttribute('data-box-row').split(':')[1];
      var old = year === 2024;
      row.style.display = old && ['19j', '20e', '23b'].includes(line) ? 'none' : '';
      if (line === '23a' || line === '23') {
        line = old ? '23' : '23a';
        row.setAttribute('data-box-row', 'f4562:' + line);
        row.querySelector('.ln').textContent = line;
        row.querySelector('[data-box]').setAttribute('data-box', 'f4562:' + line);
        row.querySelector('[data-py]').setAttribute('data-py', 'f4562:' + line);
      }
      var box = gfFindBox('f4562:' + line);
      if (box) row.querySelector('.lbl').textContent = box.label;
    });
  }
  function gfTaxLayout(year) {
    var edition = year >= 2026 ? 'split' : 'combined';
    document.querySelectorAll('#gf-boxes [data-tax-edition]').forEach(function (root) {
      if (root.dataset.taxEdition === edition) return;
      var alternate = root.nextElementSibling.content;
      var current = Array.from(root.childNodes);
      root.replaceChildren(...Array.from(alternate.childNodes));
      alternate.replaceChildren(...current);
      root.dataset.taxEdition = edition;
      gfBindAmountBoxes(root);
    });
  }
  function gfFillAmounts() {
    var showPy = gfShowPy();
    var year = gfState.data.workspace ? gfState.data.workspace.taxYear : gfState.data.returnFace && gfState.data.returnFace.taxYear;
    gfDepreciationLines(year);
    gfTaxLayout(year);
    document.querySelectorAll('.irs-sheet').forEach(function (sheet) {
      var beginning = sheet.classList.contains('irs-boy-eoy');
      var hasPrior = Array.from(sheet.querySelectorAll('[data-py]')).some(function (cell) {
        var b = gfFindBox(cell.getAttribute('data-py'));
        return b && b.columns.pyCents != null;
      });
      sheet.classList.toggle('gov-nopy', !beginning && (!showPy || !hasPrior));
      var title = sheet.querySelector('.irs-title');
      if (title) title.textContent = GF_TITLES[sheet.getAttribute('data-form-sheet')] || 'Tax worksheet';
    });
    document.querySelectorAll('.irs-amt[data-box]').forEach(function (el) {
      var box = gfFindBox(el.getAttribute('data-box'));
      var full = !!(el.closest('[data-full-form]'));
      el.textContent = !box ? (full ? 'Unsupported' : '') : (box.unsupported ? 'Unsupported' : gfMoney(box.columns.finalCents));
      el.classList.toggle('override', !!(box && box.reviewBadge));
      el.classList.toggle('unsupported', !box || !!box.unsupported);
    });
    if (typeof gfScheduleAnswers === 'function') gfScheduleAnswers();
    gfApplyFormYear(gfState.data.returnFace, gfState.data.boxes);
    document.querySelectorAll('.irs-py[data-py]').forEach(function (el) {
      var box = gfFindBox(el.getAttribute('data-py'));
      var sheet = el.closest('.irs-sheet');
      var boy = !!(sheet && sheet.classList.contains('irs-boy-eoy'));
      if (!box) { el.textContent = boy || el.closest('[data-full-form]') ? 'Unsupported' : ''; return; }
      if (box.unsupported && (box.columns.pyCents === null || box.columns.pyCents === undefined)) { el.textContent = 'Unsupported'; return; }
      el.textContent = gfMoney(box.columns.pyCents);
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
  function gfReturnForm() {
    return (gfState.data && (gfState.data.returnForm || (gfState.data.workspace && gfState.data.workspace.form))) || '1040';
  }
  function gfNavAllowed(btn) {
    var allowed = (btn.getAttribute('data-returns') || '1040').split(' ');
    return allowed.indexOf(gfReturnForm()) >= 0;
  }
  function gfPaintNav() {
    document.querySelectorAll('.gov-nav-item').forEach(function (btn) {
      var id = btn.getAttribute('data-form');
      var show = gfNavAllowed(btn);
      btn.style.display = show ? '' : 'none';
      btn.classList.toggle('active', id === gfState.formId);
      var dot = btn.querySelector('.gov-nav-dot');
      if (!dot) return;
      var support = id === 'los' || id === 'statements' || id === 'cpa-queue' || (id && id.indexOf('wp-') === 0);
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
  function gfBindAmountBoxes(scope) {
    (scope || document).querySelectorAll('.irs-amt[data-box]').forEach(function (el) {
      if (el.gfBound) return;
      el.gfBound = true;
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
    if (py) {
      root.querySelectorAll('[data-medicare-note]').forEach(function (note) { note.hidden = true; });
      root.querySelectorAll('[data-basis-ratio],[data-basis-gain],[data-basis-column]').forEach(function (el) {
        el.textContent = '—';
      });
      var supporting = root.querySelectorAll('[data-basis-note],[data-account-check],[data-book-explanation],[data-capital-explanation]');
      supporting.forEach(function (el, index) { el.textContent = index ? '' : 'Prior-year supporting details are unavailable.'; });
    }
    root.querySelectorAll('.irs-amt[data-box]').forEach(function (el) {
      var box = gfFindBox(el.getAttribute('data-box'));
      if (!box) { el.textContent = el.closest('[data-full-form]') ? 'Unsupported' : ''; return; }
      var missing = box.unsupported && (!py || box.columns.pyCents == null);
      el.textContent = missing ? 'Unsupported' : gfMoney(py ? box.columns.pyCents : box.columns.finalCents);
    });
    if (typeof gfContractStatus === 'function') gfContractStatus(root, py);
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
    var live = gfState.data && gfState.data.liveReturn;
    var notice = live ? '<p class="rw-review">Proposed adjustments stay in this workpaper for review. Edit the source entries to change the return and its carryovers.</p>' : '';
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
    if (live) head = head.replace('>FINAL<', '>PROPOSED<');
    return notice + head + body + foot + '</tbody></table>'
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
    if (b.unsupported) {
      if (title) title.textContent = (GF_TITLES[b.formId] || 'Form') + ' · ' + b.line;
      if (detail) detail.textContent = b.boxId === '1040:25c'
        ? 'Enter Boxes 5 and 6 on each W-2 to reconcile Additional Medicare withholding on Form 8959.'
        : b.label + ' is unsupported. Check this line separately. The estimate excludes this item.';
      return;
    }
    if (b.drillDown.kind === 'source') {
      gfState.sourceId = (b.drillDown.sources[0] || {}).sourceId || null;
      gfState.workpaperId = null;
      if (title) title.textContent = 'Source document (1-to-1 pass-through)';
      if (detail) detail.innerHTML = gfRenderSource(gfState.sourceId);
    } else {
      gfState.workpaperId = b.drillDown.workpaperId;
      var wp = ((gfState.data && gfState.data.workpapers) || []).filter(function (w) { return w.workpaperId === gfState.workpaperId; })[0];
      if (title) title.textContent = 'Workpaper · ' + (GF_TITLES[b.formId] || 'Form') + ' ' + b.line;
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
    return gfSaveWorkpaper('/api/govform/override', {
      workpaperId: wp.workpaperId, rowId: row.rowId, formId: wp.formId, line: wp.line,
      overrideDollars: amt, reasonMemo: reason, actor: 'Preparer', seat: 'staff'
    });
  }
  function gfRowAction(action, wp) {
    if (!wp || !wp.rows || !wp.rows.length) return;
    var row = wp.rows.filter(function (r) { return r.status === 'active'; })[0];
    return gfSaveWorkpaper('/api/govform/row', { action: action, workpaperId: wp.workpaperId, rowId: row ? row.rowId : 'manual-1', label: 'Manual row', actor: 'Preparer', seat: 'staff' });
  }
  function gfSaveWorkpaper(path, body) {
    var request = gfRequest;
    var box = gfState.boxId;
    return gfPost(path, body).then(function (saved) {
      if (request !== gfRequest) return;
      if (!saved || saved.error) {
        gfSetText('gf-review-badge', saved && saved.error || 'Could not confirm the change.');
        return;
      }
      return gfLoad().then(function () {
        if (request + 1 === gfRequest && box && box === gfState.boxId) gfOpenBox(box);
      });
    });
  }
`;

const GF_SIDE_JS = `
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
      return '<div>' + esc(e.timestamp + ' ' + e.action + ' ' + e.rowId + ' — ' + e.detail) + '</div>';
    }).join('') || 'No workpaper audit events.';
  }
`;

/** Inline client script for the Government Form workstation. */
export const GOVERNMENT_FORM_CLIENT_SCRIPT = [
  GF_CORE_JS,
  FORM_YEAR_CLIENT,
  GF_IRS_JS,
  GF_DRILL_JS,
  GF_ACTIONS_JS,
  GF_SIDE_JS,
].join('\n');
