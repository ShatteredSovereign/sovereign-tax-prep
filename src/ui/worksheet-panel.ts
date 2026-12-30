/**
 * Glass-Box Calculation Worksheets, Partner Override Audit, Open Review Notes,
 * Right-Click-First Context Menu, and Toggleable Hover Tooltips UI panel.
 *
 * 3-Gesture CPA Interaction Model:
 * - Double-click any return line: instant pass-through drill-down to Calculation Worksheet
 * - Right-click any line/cell: role-gated 3-tier checkmarks, cell review notes, overrides,
 *   zero-PII Override Support Package, and Copy Formula/IRS Citation
 * - Hover (when Hover Tooltips toggle is ON): formula + data flow + IRS citation preview
 */
export { renderPlanningPanelsHtml } from './planning-panels.ts';
export { renderGovernmentFormPanelHtml } from './government-form-panel.ts';
export { renderClientReturnPanelHtml } from './client-return-panel.ts';

/** Render the Glass-Box Calculation Worksheets & Override Audit HTML panel. */
export function renderWorksheetsPanelHtml(): string {
  return [
    '<section id="panel-worksheets" class="hidden">',
    '<div class="card"><div class="item-head">',
    '<div><h2 style="margin:0;">Glass-Box Calculation Worksheets &amp; Governed Overrides</h2>',
    '<div class="mono">Double-click any line to drill down · Right-click any number for checkmarks, notes &amp; overrides</div></div>',
    '<div class="actions">',
    '<label class="mono" style="display:inline-flex;align-items:center;gap:5px;"><input id="ws-tooltips-toggle" type="checkbox" checked /> Hover Tooltips</label>',
    '<select id="ws-role" aria-label="Preparer role"><option value="staff">Staff Accountant</option><option value="senior">In-Charge / Senior</option><option value="partner" selected>Partner</option><option value="owner">Owner</option></select>',
    '<input id="ws-preparer" value="Tyler Tolbert" aria-label="Preparer name" style="width:130px;" />',
    '<button id="ws-export-csv-btn" type="button" class="btn-sm">Override Report (.csv)</button>',
    '<button id="ws-export-xlsx-btn" type="button" class="btn-accent btn-sm">Export Calculation Workbook (.xlsx)</button>',
    '</div></div>',
    '<div id="ws-diags"></div>',
    '<div class="grid ws-layout" style="margin-top:12px;">',
    '<div><div class="card" style="margin-bottom:12px;">',
    '<h2>Calculated Return Lines <span class="mono">Double-click to open · Right-click for actions</span></h2>',
    '<p class="ws-scroll-hint mono">Scroll horizontally to see all columns.</p>',
    '<div class="ws-table-scroll" role="region" aria-label="Calculated return lines" tabindex="0">',
    '<table class="ws-lines-table"><colgroup><col class="ws-col-form"><col class="ws-col-description"><col class="ws-col-computed"><col class="ws-col-override"><col class="ws-col-final"><col class="ws-col-review"></colgroup><thead><tr><th>Form / Line</th><th>Description</th><th class="num">Computed</th><th class="num">Override</th><th class="num">Final Total</th><th>Review</th></tr></thead>',
    '<tbody id="ws-lines-tbody"><tr><td colspan="6" class="mono">Loading Glass-Box Calculation Worksheets...</td></tr></tbody></table></div></div>',
    '<div id="ws-detail-card" class="card">',
    '<h2 id="ws-detail-title">Select or double-click a return line to inspect its Calculation Worksheet</h2>',
    '<div id="ws-detail-meta" class="mono" style="margin-bottom:8px;"></div>',
    '<div id="ws-detail-grid"></div>',
    '<div id="ws-override-editor" class="hidden" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);">',
    '<div class="form-grid">',
    '<div class="field"><label for="ws-ovr-amount">Override Amount ($)</label><input id="ws-ovr-amount" type="number" step="0.01" /></div>',
    '<div class="field"><label for="ws-ovr-reason">Required Reason / IRC Citation</label><input id="ws-ovr-reason" placeholder="Required: explain authoritative basis for override" /></div>',
    '</div><div class="actions"><button id="ws-ovr-save" type="button" class="btn-accent btn-sm">Save Governed Override</button>',
    '<button id="ws-ovr-support" type="button" class="btn-sm">Copy Override Support Package (Zero-PII)</button>',
    '<a id="ws-ovr-mailto" class="btn btn-sm hidden" href="#">Send Override to Support</a></div></div>',
    '</div></div>',
    '<aside><div class="card"><h2>Partner Override Audit</h2><div id="ws-audit-list" class="mono">No overrides recorded.</div></div>',
    '<div class="card"><h2>Open Review Notes &amp; Stale Sign-Offs</h2><div id="ws-notes-list" class="mono">No open review notes.</div></div></aside>',
    '</div></div>',
    '<div id="ws-ctx-menu" class="ctx-menu hidden" role="menu"></div>',
    '<div id="ws-hover-tip" class="ws-tooltip hidden" role="tooltip"></div>',
    '</section>',
  ].join('');
}

/** Inline client script powering Glass-Box drill-down, 3-gesture interaction, and override audit. */
export const WORKSHEETS_CLIENT_SCRIPT = `
  var wsState = { bundle: null, reviewSummary: null, selectedId: '1040:L15', showTooltips: true };
  var wsCtx = document.getElementById('ws-ctx-menu');
  var wsTip = document.getElementById('ws-hover-tip');
  var wsTipToggle = document.getElementById('ws-tooltips-toggle');

  function getWsParams() {
    return {
      taxYear: Number((document.getElementById('qc-year') || {}).value || 2025),
      filingMode: (document.getElementById('qc-mode') || {}).value || 'cpa',
      filingStatus: (document.getElementById('qc-status') || {}).value || 'single',
      stateCode: (document.getElementById('qc-state') || {}).value || 'LA',
      wagesDollars: Number((document.getElementById('qc-wages') || {}).value || 90000),
      fedWithheldDollars: Number((document.getElementById('qc-fed') || {}).value || 13000),
      stateWithheldDollars: Number((document.getElementById('qc-st') || {}).value || 2500)
    };
  }
  function getWsRole() { return (document.getElementById('ws-role') || {}).value || 'partner'; }
  function getWsPreparer() { return (document.getElementById('ws-preparer') || {}).value || 'CPA Reviewer'; }
  function isPartnerOrOwner(r) { return r === 'partner' || r === 'owner'; }

  function renderTickBadges(wsId) {
    var marks = (wsState.reviewSummary && wsState.reviewSummary.tickmarks || []).filter(function (t) { return t.worksheetId === wsId && !t.cellRef; });
    if (!marks.length) return '<span class="mono">—</span>';
    return marks.map(function (m) {
      var code = m.tier === 'preparer' ? 'P' : m.tier === 'in_charge' ? 'IC' : 'PT';
      return '<span class="pill ' + (m.stale ? 'pill-danger' : 'pill-ok') + '" title="' + esc(m.tier + ' by ' + m.reviewer + (m.stale ? ' [STALE]' : '')) + '">' + code + (m.stale ? '!' : '✓') + '</span>';
    }).join('');
  }

  function renderWsDiagnostics(diags) {
    var box = document.getElementById('ws-diags');
    if (!box) return;
    if (!diags || !diags.length) { box.innerHTML = ''; return; }
    box.innerHTML = diags.map(function (d) {
      return '<div class="notice"><strong>[' + esc(d.code) + ']</strong> ' + esc(d.message) + '</div>';
    }).join('');
  }

  function renderWsDetail(ws) {
    var title = document.getElementById('ws-detail-title');
    var meta = document.getElementById('ws-detail-meta');
    var grid = document.getElementById('ws-detail-grid');
    var editor = document.getElementById('ws-override-editor');
    if (!ws || !title || !meta || !grid) return;
    title.textContent = ws.formName + ' Line ' + ws.lineNumber + ' — ' + ws.lineLabel;
    meta.textContent = 'Worksheet ID: ' + ws.worksheetId + ' · Citation: ' + ws.ircCitation + (ws.flowsTo && ws.flowsTo.length ? ' · Flows to: ' + ws.flowsTo.join(', ') : '');
    var rowsHtml = ws.rows.map(function (r) {
      var src = r.sourceRef && r.sourceRef.targetId
        ? '<button type="button" class="btn-sm ws-jump" data-jump="' + esc(r.sourceRef.targetId) + '">' + esc(r.sourceRef.label) + ' ↗</button>'
        : esc(r.sourceRef ? r.sourceRef.label : '');
      return '<tr class="ws-cell-row" data-ws="' + esc(ws.worksheetId) + '" data-cell="' + esc(r.cellRef) + '"><td class="mono">' + esc(r.cellRef) + '</td><td>' + esc(r.label) + '</td><td>' + src + '</td><td class="mono">' + esc(r.formula) + '</td><td class="num">' + fmtUsd(r.computedCents) + '</td><td class="num">—</td><td class="num">' + fmtUsd(r.computedCents) + '</td></tr>';
    }).join('');
    var ovrStyle = ws.override ? 'override-cell' : '';
    rowsHtml += '<tr style="font-weight:700;"><td class="mono">TOTAL</td><td>' + esc(ws.lineLabel) + '</td><td class="mono">' + esc(ws.ircCitation) + '</td><td class="mono">=' + esc(ws.totalExcelFormula || 'SUM') + '</td><td class="num">' + fmtUsd(ws.computedTotalCents) + '</td><td class="num ' + ovrStyle + '">' + (ws.override ? fmtUsd(ws.override.valueCents) : '—') + '</td><td class="num ' + ovrStyle + '">' + fmtUsd(ws.finalReturnTotalCents) + '</td></tr>';
    grid.innerHTML = '<table><thead><tr><th>Cell</th><th>Description</th><th>Source</th><th>Formula</th><th class="num">Computed</th><th class="num">Override</th><th class="num">Final Total</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>';
    if (editor) {
      editor.classList.remove('hidden');
      var amt = document.getElementById('ws-ovr-amount');
      var rsn = document.getElementById('ws-ovr-reason');
      if (amt) amt.value = ((ws.override ? ws.override.valueCents : ws.computedTotalCents) / 100).toFixed(2);
      if (rsn) rsn.value = ws.override ? ws.override.reason : '';
    }
  }

  function renderWsAuditAndNotes() {
    var auditBox = document.getElementById('ws-audit-list');
    var notesBox = document.getElementById('ws-notes-list');
    var report = wsState.bundle && wsState.bundle.overrideReport;
    if (auditBox && report) {
      var entries = report.entries || [];
      auditBox.innerHTML = entries.length ? entries.map(function (e) {
        var pill = e.reviewStatus === 'approved' ? 'pill-ok' : e.reviewStatus === 'reverted' ? 'pill' : 'pill-amber';
        var actions = isPartnerOrOwner(getWsRole()) && e.active
          ? '<div class="actions" style="margin-top:6px;"><button type="button" class="btn-sm ws-ovr-act" data-act="approve" data-id="' + esc(e.overrideId) + '">Approve</button><button type="button" class="btn-sm ws-ovr-act" data-act="revert" data-id="' + esc(e.overrideId) + '">Revert to Computed</button></div>'
          : '';
        return '<div class="item"><div class="item-head"><strong>' + esc(e.formName + ' L' + e.lineNumber) + '</strong><span class="pill ' + pill + '">' + esc(e.reviewStatus) + '</span></div>'
          + '<div class="mono">Comp ' + fmtUsd(e.computedTotalCents) + ' → Ovr ' + fmtUsd(e.overrideValueCents) + ' (Δ ' + fmtUsd(e.deltaCents) + ')</div>'
          + '<div class="mono">' + esc(e.preparer + ' (' + e.preparerRole + ') · ' + e.reason) + '</div>' + actions + '</div>';
      }).join('') : '<div class="mono">No governed overrides recorded on this return.</div>';
    }
    if (notesBox && wsState.reviewSummary) {
      var notes = (wsState.reviewSummary.notes || []).filter(function (n) { return n.status !== 'cleared'; });
      notesBox.innerHTML = notes.length ? notes.map(function (n) {
        return '<div class="item"><div class="item-head"><strong>' + esc(n.formName + ' L' + n.lineNumber) + '</strong><span class="pill pill-amber">' + esc(n.status) + '</span></div>'
          + '<div>' + esc(n.text) + '</div><div class="mono">' + esc(n.author) + (n.carryForwardNextYear ? ' · Carry-Forward' : '') + '</div>'
          + '<div class="actions" style="margin-top:6px;"><button type="button" class="btn-sm ws-note-st" data-id="' + esc(n.noteId) + '" data-st="addressed">Mark Addressed</button><button type="button" class="btn-sm ws-note-st" data-id="' + esc(n.noteId) + '" data-st="cleared">Clear</button></div></div>';
      }).join('') : '<div class="mono">No open review notes.</div>';
    }
  }

  function renderWsLines() {
    var tbody = document.getElementById('ws-lines-tbody');
    if (!tbody || !wsState.bundle) return;
    var list = wsState.bundle.worksheets || [];
    tbody.innerHTML = list.map(function (w) {
      var ovr = w.override ? '<span class="pill pill-amber">' + fmtUsd(w.override.valueCents) + '</span>' : '<span class="mono">—</span>';
      return '<tr class="ws-line-row" data-ws="' + esc(w.worksheetId) + '">'
        + '<td><strong>' + esc(w.formName) + '</strong> <span class="mono">L' + esc(w.lineNumber) + '</span></td>'
        + '<td>' + esc(w.lineLabel) + '</td>'
        + '<td class="num">' + fmtUsd(w.computedTotalCents) + '</td>'
        + '<td class="num">' + ovr + '</td>'
        + '<td class="num ' + (w.override ? 'override-cell' : '') + '">' + fmtUsd(w.finalReturnTotalCents) + '</td>'
        + '<td>' + renderTickBadges(w.worksheetId) + '</td></tr>';
    }).join('');
    var active = list.find(function (w) { return w.worksheetId === wsState.selectedId; }) || list[0];
    if (active) { wsState.selectedId = active.worksheetId; renderWsDetail(active); }
    renderWsAuditAndNotes();
  }

  async function refreshWorksheets() {
    var res = await fetch('/api/worksheets/compute', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(getWsParams())
    });
    var data = await res.json();
    wsState.bundle = data.bundle;
    wsState.reviewSummary = data.reviewSummary;
    renderWsDiagnostics(data.allPreFileDiagnostics || []);
    renderWsLines();
  }

  function hideCtxMenu() { if (wsCtx) wsCtx.classList.add('hidden'); }
  function openCtxMenu(x, y, wsId, cellRef) {
    if (!wsCtx || !wsState.bundle) return;
    var ws = (wsState.bundle.worksheets || []).find(function (w) { return w.worksheetId === wsId; });
    if (!ws) return;
    var role = getWsRole();
    var canIc = role !== 'staff';
    var canPartner = isPartnerOrOwner(role);
    wsCtx.innerHTML = [
      '<button type="button" class="ctx-item" data-cmd="drill">Drill Down to Worksheet</button>',
      '<button type="button" class="ctx-item" data-cmd="tick:preparer">Toggle Preparer Checkmark [P]</button>',
      '<button type="button" class="ctx-item" data-cmd="tick:in_charge"' + (canIc ? '' : ' disabled') + '>Toggle In-Charge Checkmark [IC]</button>',
      '<button type="button" class="ctx-item" data-cmd="tick:partner"' + (canPartner ? '' : ' disabled') + '>Toggle Partner Checkmark [PT]</button>',
      '<button type="button" class="ctx-item" data-cmd="note">Add Cell Review Note...</button>',
      '<button type="button" class="ctx-item" data-cmd="override">Enter / Edit Override</button>',
      ws.override ? '<button type="button" class="ctx-item" data-cmd="support">Send Override to Support Package</button>' : '',
      '<button type="button" class="ctx-item" data-cmd="copy">Copy Formula &amp; IRS Citation</button>'
    ].join('');
    wsCtx.setAttribute('data-ws', wsId);
    wsCtx.setAttribute('data-cell', cellRef || '');
    wsCtx.style.left = Math.min(x, window.innerWidth - 250) + 'px';
    wsCtx.style.top = Math.min(y, window.innerHeight - 260) + 'px';
    wsCtx.classList.remove('hidden');
  }

  document.addEventListener('click', function (e) {
    var jump = e.target.closest && e.target.closest('.ws-jump');
    if (jump) { wsState.selectedId = jump.getAttribute('data-jump') || wsState.selectedId; renderWsLines(); return; }
    var act = e.target.closest && e.target.closest('.ws-ovr-act');
    if (act) {
      var p = getWsParams();
      p.overrideId = act.getAttribute('data-id'); p.action = act.getAttribute('data-act');
      p.reviewer = getWsPreparer(); p.reviewerRole = getWsRole();
      fetch('/api/worksheets/override/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }).then(refreshWorksheets);
      return;
    }
    var nst = e.target.closest && e.target.closest('.ws-note-st');
    if (nst) {
      var np = getWsParams();
      np.action = 'status'; np.noteId = nst.getAttribute('data-id'); np.status = nst.getAttribute('data-st');
      np.actor = getWsPreparer(); np.actorRole = getWsRole();
      fetch('/api/worksheets/note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(np) }).then(refreshWorksheets);
      return;
    }
    var ctxBtn = e.target.closest && e.target.closest('.ctx-item');
    if (ctxBtn && wsCtx) {
      var wsId = wsCtx.getAttribute('data-ws') || '';
      var cellRef = wsCtx.getAttribute('data-cell') || '';
      var cmd = ctxBtn.getAttribute('data-cmd') || '';
      hideCtxMenu();
      if (cmd === 'drill' || cmd === 'override') { wsState.selectedId = wsId; renderWsLines(); }
      else if (cmd.indexOf('tick:') === 0) {
        var tp = getWsParams(); tp.worksheetId = wsId; tp.cellRef = cellRef; tp.tier = cmd.slice(5); tp.reviewer = getWsPreparer(); tp.role = getWsRole();
        fetch('/api/worksheets/tickmark', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(tp) }).then(refreshWorksheets);
      } else if (cmd === 'note') {
        var txt = window.prompt('Enter cell review note:');
        if (txt && txt.trim()) {
          var cp = getWsParams(); cp.action = 'create'; cp.worksheetId = wsId; cp.cellRef = cellRef; cp.author = getWsPreparer(); cp.authorRole = getWsRole(); cp.text = txt.trim();
          fetch('/api/worksheets/note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cp) }).then(refreshWorksheets);
        }
      } else if (cmd === 'support') {
        var sp = getWsParams(); sp.worksheetId = wsId;
        fetch('/api/worksheets/support-package', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sp) })
          .then(function (r) { return r.json(); })
          .then(function (pkg) { if (navigator.clipboard) navigator.clipboard.writeText(pkg.text); });
      } else if (cmd === 'copy' && wsState.bundle) {
        var targetWs = (wsState.bundle.worksheets || []).find(function (w) { return w.worksheetId === wsId; });
        if (targetWs && navigator.clipboard) navigator.clipboard.writeText(targetWs.ircCitation + ' | =' + (targetWs.totalExcelFormula || 'SUM'));
      }
      return;
    }
    hideCtxMenu();
  });

  document.addEventListener('dblclick', function (e) {
    var row = e.target.closest && e.target.closest('.ws-line-row');
    if (!row) return;
    wsState.selectedId = row.getAttribute('data-ws') || wsState.selectedId;
    renderWsLines();
  });

  document.addEventListener('contextmenu', function (e) {
    var row = e.target.closest && (e.target.closest('.ws-line-row') || e.target.closest('.ws-cell-row'));
    if (!row) return;
    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY, row.getAttribute('data-ws') || '', row.getAttribute('data-cell') || '');
  });

  document.addEventListener('mouseover', function (e) {
    if (!wsTip || !wsState.showTooltips || !wsState.bundle) return;
    var row = e.target.closest && e.target.closest('.ws-line-row');
    if (!row) return;
    var ws = (wsState.bundle.worksheets || []).find(function (w) { return w.worksheetId === row.getAttribute('data-ws'); });
    if (!ws) return;
    wsTip.innerHTML = '<strong>' + esc(ws.formName + ' L' + ws.lineNumber + ': ' + ws.lineLabel) + '</strong>'
      + '<div class="mono">Formula: =' + esc(ws.totalExcelFormula || 'SUM') + '</div>'
      + '<div class="mono">Citation: ' + esc(ws.ircCitation) + '</div>'
      + '<div class="mono">Feeds from: ' + esc((ws.dependsOn || []).join(', ') || 'Direct Inputs') + '</div>'
      + '<div class="mono">Flows to: ' + esc((ws.flowsTo || []).join(', ') || 'Final Return') + '</div>';
    wsTip.style.left = Math.min(e.clientX + 14, window.innerWidth - 330) + 'px';
    wsTip.style.top = Math.min(e.clientY + 14, window.innerHeight - 140) + 'px';
    wsTip.classList.remove('hidden');
  });
  document.addEventListener('mouseout', function (e) {
    if (wsTip && e.target.closest && e.target.closest('.ws-line-row')) wsTip.classList.add('hidden');
  });

  if (wsTipToggle) {
    var savedTip = localStorage.getItem('stax-show-tooltips');
    if (savedTip === 'false') { wsState.showTooltips = false; wsTipToggle.checked = false; }
    wsTipToggle.addEventListener('change', function () {
      wsState.showTooltips = Boolean(wsTipToggle.checked);
      localStorage.setItem('stax-show-tooltips', String(wsState.showTooltips));
      if (!wsState.showTooltips && wsTip) wsTip.classList.add('hidden');
      fetch('/api/worksheets/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ showTooltips: wsState.showTooltips }) });
    });
  }

  var saveOvrBtn = document.getElementById('ws-ovr-save');
  if (saveOvrBtn) {
    saveOvrBtn.addEventListener('click', async function () {
      var p = getWsParams();
      p.worksheetId = wsState.selectedId;
      p.valueDollars = Number((document.getElementById('ws-ovr-amount') || {}).value || 0);
      p.reason = (document.getElementById('ws-ovr-reason') || {}).value || '';
      p.preparer = getWsPreparer(); p.preparerRole = getWsRole();
      await fetch('/api/worksheets/override', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
      await refreshWorksheets();
    });
  }

  var supBtn = document.getElementById('ws-ovr-support');
  if (supBtn) {
    supBtn.addEventListener('click', async function () {
      var p = getWsParams(); p.worksheetId = wsState.selectedId;
      var res = await fetch('/api/worksheets/support-package', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
      var pkg = await res.json();
      if (navigator.clipboard) navigator.clipboard.writeText(pkg.text);
      var a = document.getElementById('ws-ovr-mailto');
      if (a && pkg.mailtoUrl) { a.href = pkg.mailtoUrl; a.classList.remove('hidden'); }
    });
  }

  var csvBtn = document.getElementById('ws-export-csv-btn');
  if (csvBtn) {
    csvBtn.addEventListener('click', async function () {
      var p = getWsParams(); p.format = 'csv';
      var res = await fetch('/api/worksheets/override-report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) });
      var blob = await res.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = 'sovereign-override-report.csv'; a.click();
    });
  }

  var xlsxBtn = document.getElementById('ws-export-xlsx-btn');
  if (xlsxBtn) {
    xlsxBtn.addEventListener('click', async function () {
      var res = await fetch('/api/worksheets/export-xlsx', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(getWsParams()) });
      var blob = await res.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = 'sovereign-calculation-worksheets.xlsx'; a.click();
    });
  }

  document.querySelectorAll('.tab[data-tab="worksheets"]').forEach(function (t) {
    t.addEventListener('click', function () { void refreshWorksheets(); });
  });
`;
