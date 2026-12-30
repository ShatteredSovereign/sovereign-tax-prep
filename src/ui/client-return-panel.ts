/**
 * Return Setup & Tax Packet panel. Preparers start a return, import an Accounting
 * tax packet, and open the Government Form screens. Raw engine JSON is not a user path.
 */

/** Render the Return Setup & Tax Packet HTML tab panel. */
export function renderClientReturnPanelHtml(): string {
  return [
    '<section id="panel-clientreturn" class="hidden">',
    '<div class="card" style="margin-bottom:14px;">',
    '<div id="cr-library" hidden><label>Other saved returns<select id="cr-choices"></select></label> <button id="cr-reopen" type="button" class="btn-sm">Open return</button></div>',
    '<p id="cr-current"></p>',
    '<div class="item-head"><div><h2 style="margin:0;">Start a return</h2>',
    '<div class="mono">Choose the form and tax year, then work on the IRS form screens. Amounts are entered in dollars.</div></div></div>',
    '<label>Return label (optional)<input id="cr-label" maxlength="100" placeholder="Client or engagement name" /></label>',
    '<p>Starting a return or importing a packet saves the current return for later.</p>',
    '<div class="grid" style="grid-template-columns:1fr 1fr auto;gap:10px;align-items:end;margin-top:10px;">',
    '<div><label>Return form<select id="cr-form-select"><option value="1040">Form 1040</option><option value="1120-S">Form 1120-S</option><option value="1065">Form 1065</option><option value="1120">Form 1120</option></select></label></div>',
    '<div><label>Tax year<select id="cr-year-select"><option value="2025">2025</option><option value="2026">2026</option><option value="2024">2024</option></select></label></div>',
    '<div><button id="cr-start-btn" type="button" class="btn-accent">Start return</button></div>',
    '</div>',
    '<div id="cr-opening-warning" role="alert"></div><div id="cr-years" class="actions"></div><div id="cr-review-opening" role="status"></div><div id="cr-status" class="mono" style="margin-top:8px;"></div>',
    '</div>',
    '<div class="card" style="margin-bottom:14px;">',
    '<div class="item-head"><div><h2 style="margin:0;">Import Tax Packet from Sovereign Accounting</h2>',
    '<div class="mono">Choose a sealed tax-handoff.json exported from Sovereign Accounting. The figures stay on the same return and can be edited in dollars.</div></div></div>',
    '<div class="grid" style="grid-template-columns:2fr 1fr 1fr auto;gap:10px;align-items:end;margin-top:10px;">',
    '<div><label>Tax Packet File (.json)<input id="cr-handoff-file" type="file" accept=".json,application/json" /></label></div>',
    '<div><label>Target Form<select id="cr-handoff-form"><option value="">Auto-detect</option><option value="1040">Form 1040</option><option value="1120-S">Form 1120-S</option><option value="1065">Form 1065</option><option value="1120">Form 1120</option></select></label></div>',
    '<div><label>State<input id="cr-handoff-state" placeholder="State" maxlength="2" /></label></div>',
    '<div><button id="cr-handoff-btn" type="button" class="btn-accent">Import Tax Packet</button></div>',
    '</div>',
    '<div id="cr-handoff-status" class="mono" style="margin-top:8px;"></div>',
    '</div>',
    '<div class="card" id="cr-result-card">',
    '<div class="item-head"><h2 id="cr-result-title" style="margin:0;">Internal checks</h2><span id="cr-check-status" class="pill" role="status">No return loaded</span></div>',
    '<p class="mono">These checks compare entries within the return. Totals are estimates based on supported entries. Review any unsupported lines in Government Form Workstation before relying on a total.</p>',
    '<div id="cr-tieout-table" style="margin-top:10px;"><div class="mono">Start a return or import a tax packet to view internal checks.</div></div>',
    '<div class="actions" style="margin-top:10px;"><button id="cr-open-forms" type="button" class="btn-accent">Open Government Form Workstation</button>',
    '<button id="cr-roll-btn" type="button" class="btn-sm" hidden>Roll forward to next tax year</button><span id="cr-roll-note" role="status"></span></div>',
    '</div>',
    '</section>',
  ].join('');
}

/** Browser script for Return Setup & Tax Packet. */
export const CLIENT_RETURN_CLIENT_SCRIPT = `
  var crScope = '';
  var crRequest = 0;
  function crApiPost(url, body) {
    var scope = crScope;
    ++crRequest;
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({},body,{context:scope}))
    }).then(function (res) {
      return res.json().catch(function () { return { error: 'HTTP ' + res.status }; });
    }).then(function (data) {
      if (scope !== crScope && gfContext(data) !== crScope) return {error:'The open return changed. Refresh the return and try again.'};
      return data;
    }).catch(function () { return { error:'Reopen Return Setup to check whether the change was saved.' }; });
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
    var badgeEl = document.getElementById('cr-check-status');
    if (!box || !tieOut) return;
    if (titleEl) titleEl.textContent = 'Form ' + tieOut.form + ' — ' + tieOut.entityName + ' (TY ' + tieOut.taxYear + ')';
    var checks = tieOut.checks || [];
    var questions = tieOut.wallet && tieOut.wallet.questions.length;
    var active = checks.filter(function (c) { return c.applies; });
    var failed = active.filter(function (c) { return c.passed !== true; });
    var draft = failed.find(function (c) { return c.checkId === 'draft'; });
    var roll = document.getElementById('cr-roll-btn');
    if (roll) roll.disabled = !!draft;
    if (draft) {
      if (badgeEl) {
        badgeEl.textContent = 'Draft · input needed';
        badgeEl.className = 'pill pill-warn';
      }
      box.replaceChildren();
      var warning = document.createElement('p');
      warning.className = 'rw-error';
      warning.textContent = draft.detail;
      box.appendChild(warning);
      return;
    }
    if (badgeEl) {
      badgeEl.textContent = failed.length ? (failed.length + (failed.length === 1 ? ' check needs review' : ' checks need review')) :
        (active.length ? active.length + (active.length === 1 ? ' automatic check matched' : ' automatic checks matched') : 'No automatic checks apply');
      badgeEl.className = failed.length ? 'pill pill-warn' : 'pill';
    }
    if (badgeEl && questions && !failed.length) {
      badgeEl.textContent = 'Client questions pending';
      badgeEl.className = 'pill pill-warn';
    }
    var rowsHtml = (tieOut.rows || []).map(function (r) {
      return '<tr><td>' + esc(r.section) + '</td><td class="mono">' + esc(r.line) + '</td><td>' + esc(r.label) + '</td>'
        + '<td class="num" style="text-align:right;font-variant-numeric:tabular-nums;">' + esc(r.pending || fmtAlignedUsd(r.amountCents)) + '</td></tr>';
    }).join('');
    var checkHtml = checks.map(function (c) {
      var status = !c.applies ? 'Does not apply' : (c.passed === true ? 'Matched' : (c.differenceCents == null ? 'Needs review' : 'Out of balance'));
      return '<tr><td>' + esc(c.label) + '</td><td>' + esc(status) + '</td><td>' + esc(c.detail) + '</td>'
        + '<td class="num" style="text-align:right;font-variant-numeric:tabular-nums;">' + (c.differenceCents === null ? '—' : esc(fmtAlignedUsd(c.differenceCents))) + '</td></tr>';
    }).join('');
    box.innerHTML = rwWalletHtml(tieOut.wallet) + '<table style="width:100%;table-layout:fixed;border-collapse:collapse;"><thead><tr>'
      + '<th>Schedule / Form</th><th>Line</th><th>Description</th><th style="text-align:right;">Amount</th></tr></thead><tbody>'
      + rowsHtml + '</tbody></table><h3 style="margin-top:12px;">Internal checks</h3>'
      + '<table style="width:100%;table-layout:fixed;border-collapse:collapse;"><thead><tr><th>Check</th><th>Result</th><th>Detail</th><th style="text-align:right;">Difference</th></tr></thead><tbody>'
      + checkHtml + '</tbody></table>';
  }
  function crOpenYear(year, extra) {
    var status = document.getElementById('cr-status');
    var box = document.getElementById('cr-review-opening');
    box.replaceChildren();
    status.textContent = 'Checking saved balances…';
    crApiPost('/api/return-workspace/open-year', Object.assign({ taxYear:year }, extra)).then(function (data) {
      if (!data.review) { crShow(data, status, 'Opened the saved return.'); return; }
      status.textContent = '';
      var review = data.review;
      box.textContent = review.message;
      var list = document.createElement('ul');
      review.changes.forEach(function (change) {
        var item = document.createElement('li');
        item.textContent = change;
        list.appendChild(item);
      });
      box.appendChild(list);
      function action(label, callback) {
        var button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', callback);
        box.appendChild(button);
      }
      if (review.status === 'review') action('Apply reviewed changes and open ' + year, function () {
        crOpenYear(year, {approval:review.token});
      });
      action('Open ' + year + ' as a draft without totals', function () { crOpenYear(year, {draft:true}); });
      action('Cancel', function () { box.replaceChildren(); });
    });
  }
  function crYears(ws) {
    var box = document.getElementById('cr-years');
    if (!ws || !box) return;
    rwError('cr-opening-warning', rwOpeningMessage(ws));
    document.getElementById('cr-review-opening').replaceChildren();
    var scope = gfContext({workspace:ws});
    if (scope !== crScope) {
      crScope = scope;
      ['cr-status','cr-handoff-status','gf-action-status'].forEach(function (id) { rwError(id,''); });
      document.getElementById('cr-handoff-file').value = '';
      document.getElementById('cr-handoff-form').selectedIndex = 0;
      document.getElementById('cr-handoff-state').value = '';
    }
    box.replaceChildren();
    var choices = document.getElementById('cr-choices');
    var others = ws.otherReturns || [];
    choices.replaceChildren();
    others.forEach(function (r, i) {
      choices.add(new Option((i+1) + '. ' + r.label + ' · ' + r.form + ' · ' + r.taxYear, r.id));
    });
    document.getElementById('cr-library').hidden = others.length === 0;
    document.getElementById('cr-current').textContent = 'Open now · ' + (ws.returnLabel || ws.business.entityName ||
      [ws.individual.taxpayer.firstName, ws.individual.taxpayer.lastName].join(' ').trim() || 'Untitled return') + ' · ' + ws.form + ' · ' + ws.taxYear;
    document.getElementById('cr-form-select').value = ws.form;
    document.getElementById('cr-year-select').value = String(ws.taxYear);
    var next = ws.taxYear + 1;
    var saved = (ws.savedYears || []).some(function (copy) { return copy.taxYear === next; });
    var available = Array.from(document.getElementById('cr-year-select').options).some(function (option) { return Number(option.value) === next; });
    crRoll.hidden = saved || !available;
    document.getElementById('cr-roll-note').textContent = saved ? 'Open the saved ' + next + ' return above.' :
      available ? '' : 'The ' + next + ' return is not available yet.';
    (ws.savedYears || []).forEach(function (copy) {
      if (copy.taxYear === ws.taxYear) return;
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Open saved ' + copy.taxYear + ' return';
      button.addEventListener('click', function () {
        crOpenYear(copy.taxYear);
      });
      box.appendChild(button);
    });
  }
  function crShow(data, statusEl, okText) {
    if (data && data.tieOut) {
      renderTieOutTable(data.tieOut);
      crYears(data.workspace);
      document.getElementById('cr-label').value = '';
      if (typeof gfLoad === 'function') gfLoad(data.workspace);
      if (statusEl) statusEl.textContent = okText;
    } else if (statusEl) statusEl.textContent = (data && data.error) ? data.error : 'Request failed.';
  }
  var crReopen = document.getElementById('cr-reopen');
  if (crReopen) crReopen.addEventListener('click', function () {
    crApiPost('/api/return-workspace/reopen', { id: document.getElementById('cr-choices').value }).then(function (data) {
      crShow(data, document.getElementById('cr-status'), 'Opened saved return.');
    });
  });
  var crStart = document.getElementById('cr-start-btn');
  if (crStart) crStart.addEventListener('click', function () {
    var statusEl = document.getElementById('cr-status');
    crApiPost('/api/return-workspace/start', {
      label: document.getElementById('cr-label').value,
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
    var scope = crScope;
    var form = document.getElementById('cr-handoff-form').value;
    var state = document.getElementById('cr-handoff-state').value;
    f.text().then(function (txt) {
      if (scope !== crScope) throw new Error('The open return changed. Reselect the tax packet.');
      return crApiPost('/api/return-workspace/import-handoff', {
        handoff: JSON.parse(txt),
        form: form, stateCode: state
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
      var message = 'Rolled forward. Beginning balances were carried from the prior year.';
      crShow(data, document.getElementById('cr-status'), message);
      document.getElementById('cr-result-card').scrollIntoView({ block:'start' });
      if (data.error) rwError('cr-roll-note', data.error);
    });
  });
  function crReload() {
    var request = ++crRequest;
    fetch('/api/return-workspace').then(function (r) { return r.json(); }).then(function (data) {
      if (request !== crRequest) return;
      if (data && data.tieOut) { renderTieOutTable(data.tieOut); crYears(data.workspace); }
    }).catch(function () { /* first visit has no return yet */ });
  }
  document.querySelectorAll('.tab[data-tab="clientreturn"]').forEach(function (t) {
    t.addEventListener('click', crReload);
  });
  crReload();
`;
