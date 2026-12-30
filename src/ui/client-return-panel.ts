/**
 * Return Setup & Tax Packet panel. Preparers start a return, import an Accounting
 * tax packet, and open the Government Form screens. Raw engine JSON is not a user path.
 */

/** Render the Return Setup & Tax Packet HTML tab panel. */
export function renderClientReturnPanelHtml(): string {
  return [
    '<section id="panel-clientreturn" class="hidden">',
    '<div class="card" style="margin-bottom:14px;">',
    '<div class="item-head"><div><h2 style="margin:0;">Start a return</h2>',
    '<div class="mono">Choose the form and tax year, then work on the IRS form screens. Amounts are entered in dollars.</div></div></div>',
    '<div class="grid" style="grid-template-columns:1fr 1fr auto;gap:10px;align-items:end;margin-top:10px;">',
    '<div><label>Return form<select id="cr-form-select"><option value="1040">Form 1040</option><option value="1120-S">Form 1120-S</option><option value="1065">Form 1065</option><option value="1120">Form 1120</option></select></label></div>',
    '<div><label>Tax year<select id="cr-year-select"><option value="2025">2025</option><option value="2026">2026</option><option value="2024">2024</option></select></label></div>',
    '<div><button id="cr-start-btn" type="button" class="btn-accent">Start return</button></div>',
    '</div>',
    '<div id="cr-years" class="actions"></div><div id="cr-status" class="mono" style="margin-top:8px;"></div>',
    '</div>',
    '<div class="card" style="margin-bottom:14px;">',
    '<div class="item-head"><div><h2 style="margin:0;">Import Tax Packet from Sovereign Accounting</h2>',
    '<div class="mono">Choose a sealed tax-handoff.json exported from Sovereign Accounting. The figures stay on the same return and can be edited in dollars.</div></div></div>',
    '<div class="grid" style="grid-template-columns:2fr 1fr 1fr auto;gap:10px;align-items:end;margin-top:10px;">',
    '<div><label>Tax Packet File (.json)<input id="cr-handoff-file" type="file" accept=".json,application/json" /></label></div>',
    '<div><label>Target Form<select id="cr-handoff-form"><option value="">Auto-detect</option><option value="1040">Form 1040</option><option value="1120-S">Form 1120-S</option><option value="1065">Form 1065</option><option value="1120">Form 1120</option></select></label></div>',
    '<div><label>State<input id="cr-handoff-state" value="LA" maxlength="2" /></label></div>',
    '<div><button id="cr-handoff-btn" type="button" class="btn-accent">Import Tax Packet</button></div>',
    '</div>',
    '<div id="cr-handoff-status" class="mono" style="margin-top:8px;"></div>',
    '</div>',
    '<div class="card" id="cr-result-card">',
    '<div class="item-head"><h2 id="cr-result-title" style="margin:0;">Internal checks</h2><span id="cr-plug-badge" class="pill">Ready</span></div>',
    '<p class="mono">Internal checks test the return against itself. They are not an external grader result. Open Government Form Workstation to continue.</p>',
    '<div id="cr-tieout-table" style="margin-top:10px;"><div class="mono">Start a return or import a tax packet to view internal checks.</div></div>',
    '<div class="actions" style="margin-top:10px;"><button id="cr-open-forms" type="button" class="btn-accent">Open Government Form Workstation</button>',
    '<button id="cr-roll-btn" type="button" class="btn-sm">Roll forward to next tax year</button></div>',
    '</div>',
    '</section>',
  ].join('');
}

/** Browser script for Return Setup & Tax Packet. */
export const CLIENT_RETURN_CLIENT_SCRIPT = `
  function crApiPost(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return { error: 'HTTP ' + res.status }; });
    });
  }
  function fmtAlignedUsd(cents) {
    var n = Number(cents || 0);
    var neg = n < 0;
    var abs = Math.abs(Math.round(n));
    var dollars = Math.floor(abs / 100);
    var rem = String(abs % 100).padStart(2, '0');
    return (neg ? '-$' : '$') + dollars.toLocaleString('en-US') + '.' + rem;
  }
  function renderTieOutTable(tieOut) {
    var box = document.getElementById('cr-tieout-table');
    var titleEl = document.getElementById('cr-result-title');
    var badgeEl = document.getElementById('cr-plug-badge');
    if (!box || !tieOut) return;
    if (titleEl) titleEl.textContent = 'Form ' + tieOut.form + ' — ' + tieOut.entityName + ' (TY ' + tieOut.taxYear + ')';
    var checks = tieOut.checks || [];
    var questions = tieOut.wallet && tieOut.wallet.questions.length;
    var failed = checks.filter(function (c) { return c.applies && c.passed === false; });
    if (badgeEl) {
      badgeEl.textContent = failed.length ? (failed.length + ' internal check(s) out of balance') : 'Internal checks reviewed';
      badgeEl.className = failed.length ? 'pill pill-warn' : 'pill pill-ok';
    }
    if (badgeEl && questions && !failed.length) {
      badgeEl.textContent = 'Client questions pending';
      badgeEl.className = 'pill pill-warn';
    }
    var rowsHtml = (tieOut.rows || []).map(function (r) {
      return '<tr><td>' + esc(r.section) + '</td><td class="mono">' + esc(r.line) + '</td><td>' + esc(r.label) + '</td>'
        + '<td class="num" style="text-align:right;font-variant-numeric:tabular-nums;">' + esc(fmtAlignedUsd(r.amountCents)) + '</td></tr>';
    }).join('');
    var checkHtml = checks.map(function (c) {
      var status = !c.applies ? 'Does not apply' : (c.passed ? 'Balanced' : 'Out of balance');
      return '<tr><td>' + esc(c.label) + '</td><td>' + esc(status) + '</td><td>' + esc(c.detail) + '</td>'
        + '<td class="num" style="text-align:right;font-variant-numeric:tabular-nums;">' + (c.differenceCents === null ? '—' : esc(fmtAlignedUsd(c.differenceCents))) + '</td></tr>';
    }).join('');
    box.innerHTML = rwWalletHtml(tieOut.wallet) + '<table style="width:100%;table-layout:fixed;border-collapse:collapse;"><thead><tr>'
      + '<th>Schedule / Form</th><th>Line</th><th>Description</th><th style="text-align:right;">Amount</th></tr></thead><tbody>'
      + rowsHtml + '</tbody></table><h3 style="margin-top:12px;">Internal checks</h3>'
      + '<table style="width:100%;table-layout:fixed;border-collapse:collapse;"><thead><tr><th>Check</th><th>Result</th><th>Detail</th><th style="text-align:right;">Difference</th></tr></thead><tbody>'
      + checkHtml + '</tbody></table>';
  }
  function crYears(ws) {
    var box = document.getElementById('cr-years');
    if (!ws || !box) return;
    box.replaceChildren();
    document.getElementById('cr-form-select').value = ws.form;
    document.getElementById('cr-year-select').value = String(ws.taxYear);
    (ws.savedYears || []).forEach(function (copy) {
      if (copy.taxYear === ws.taxYear) return;
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Open saved ' + copy.taxYear + ' return';
      button.addEventListener('click', function () {
        crApiPost('/api/return-workspace/open-year', { taxYear: copy.taxYear }).then(function (data) {
          crShow(data, document.getElementById('cr-status'), 'Opened the saved return.');
        });
      });
      box.appendChild(button);
    });
  }
  function crShow(data, statusEl, okText) {
    if (data && data.tieOut) {
      renderTieOutTable(data.tieOut);
      crYears(data.workspace);
      if (typeof gfLoad === 'function') gfLoad();
      if (statusEl) statusEl.textContent = okText;
    } else if (statusEl) statusEl.textContent = (data && data.error) ? data.error : 'Request failed.';
  }
  var crStart = document.getElementById('cr-start-btn');
  if (crStart) crStart.addEventListener('click', function () {
    var statusEl = document.getElementById('cr-status');
    crApiPost('/api/return-workspace/start', {
      form: (document.getElementById('cr-form-select') || {}).value,
      taxYear: Number((document.getElementById('cr-year-select') || {}).value)
    }).then(function (data) { crShow(data, statusEl, 'Return started. Open the Government Form Workstation to enter dollars.'); });
  });
  var crHandoffBtn = document.getElementById('cr-handoff-btn');
  if (crHandoffBtn) crHandoffBtn.addEventListener('click', function () {
    var fileEl = document.getElementById('cr-handoff-file');
    var statusEl = document.getElementById('cr-handoff-status');
    var f = fileEl && fileEl.files && fileEl.files[0];
    if (!f) { if (statusEl) statusEl.textContent = 'Choose a tax-handoff.json file first.'; return; }
    f.text().then(function (txt) {
      return crApiPost('/api/return-workspace/import-handoff', {
        handoff: JSON.parse(txt),
        form: (document.getElementById('cr-handoff-form') || {}).value,
        stateCode: (document.getElementById('cr-handoff-state') || {}).value
      });
    }).then(function (data) { crShow(data, statusEl, 'Tax packet imported onto the working return.'); })
      .catch(function (err) { if (statusEl) statusEl.textContent = 'Error: ' + err.message; });
  });
  var crOpen = document.getElementById('cr-open-forms');
  if (crOpen) crOpen.addEventListener('click', function () {
    var tab = document.querySelector('.tab[data-tab="govform"]');
    if (tab) tab.click();
  });
  var crRoll = document.getElementById('cr-roll-btn');
  if (crRoll) crRoll.addEventListener('click', function () {
    crApiPost('/api/return-workspace/roll-forward', {}).then(function (data) {
      crShow(data, document.getElementById('cr-status'), 'Rolled forward. Beginning balances were carried from the prior year.');
    });
  });
  function crReload() {
    fetch('/api/return-workspace').then(function (r) { return r.json(); }).then(function (data) {
      if (data && data.tieOut) { renderTieOutTable(data.tieOut); crYears(data.workspace); }
    }).catch(function () { /* first visit has no return yet */ });
  }
  document.querySelectorAll('.tab[data-tab="clientreturn"]').forEach(function (t) {
    t.addEventListener('click', crReload);
  });
  crReload();
`;
