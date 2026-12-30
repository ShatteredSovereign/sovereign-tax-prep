/**
 * Client Return & Tax Packet Import workstation panel (Form 1040 Sch C/D/E, 1120-S, 1065, 1120)
 * with strictly aligned fixed-column tabular numeric tie-out and explicit Balance Proof Plug.
 */

/** Render the Client Return & Tax Packet HTML tab panel. */
export function renderClientReturnPanelHtml(): string {
  return [
    '<section id="panel-clientreturn" class="hidden">',
    '<div class="card" style="margin-bottom:14px;">',
    '<div class="item-head"><div><h2 style="margin:0;">Import Tax Packet from Sovereign Accounting (.json)</h2>',
    '<div class="mono">Choose a sealed tax-handoff.json exported from Sovereign Accounting to compute Form 1040, 1120-S, 1065, or 1120.</div></div></div>',
    '<div class="grid" style="grid-template-columns:2fr 1fr 1fr auto;gap:10px;align-items:end;margin-top:10px;">',
    '<div><label>Tax Packet File (.json)<input id="cr-handoff-file" type="file" accept=".json,application/json" /></label></div>',
    '<div><label>Target Form<select id="cr-handoff-form"><option value="">Auto-detect</option><option value="1040">Form 1040 (Schedule C)</option><option value="1120-S">Form 1120-S</option><option value="1065">Form 1065</option><option value="1120">Form 1120</option></select></label></div>',
    '<div><label>State<input id="cr-handoff-state" value="LA" maxlength="2" /></label></div>',
    '<div><button id="cr-handoff-btn" type="button" class="btn-accent">Import Tax Packet &amp; Compute</button></div>',
    '</div>',
    '<div id="cr-handoff-status" class="mono" style="margin-top:8px;"></div>',
    '</div>',
    '<div class="card" style="margin-bottom:14px;">',
    '<div class="item-head"><div><h2 style="margin:0;">Full Federal Return Workstation (1040 / 1120-S / 1065 / 1120)</h2>',
    '<div class="mono">Load a return workpaper (.json) or enter structured return figures to compute Federal lines, Schedule L Balance Proof, M-2, Form 7203, Partner Basis, Form 8582, and Form 6781.</div></div></div>',
    '<div class="grid" style="grid-template-columns:1fr 2fr auto;gap:10px;align-items:end;margin-top:10px;">',
    '<div><label>Return Form<select id="cr-form-select"><option value="1040">Form 1040 (Schedules C / D / E / 8582 / 6781)</option><option value="1120-S">Form 1120-S (Sch L / M-2 / Form 7203)</option><option value="1065">Form 1065 (Sch L / Partner Outside Basis)</option><option value="1120">Form 1120 (C-Corporation)</option></select></label></div>',
    '<div><label>Load Return Workpaper (.json)<input id="cr-return-file" type="file" accept=".json,application/json" /></label></div>',
    '<div><button id="cr-compute-btn" type="button" class="btn-accent">Compute Federal Return</button></div>',
    '</div>',
    '<label style="display:block;margin-top:10px;">Return Input Workpaper (JSON)<textarea id="cr-payload" rows="7" style="width:100%;font-family:monospace;font-size:12px;" placeholder="Load a .json workpaper above or paste structured return input JSON here."></textarea></label>',
    '<div id="cr-status" class="mono" style="margin-top:8px;"></div>',
    '</div>',
    '<div class="card" id="cr-result-card">',
    '<div class="item-head"><h2 id="cr-result-title" style="margin:0;">Federal Return Tie-Out &amp; Balance Proof</h2><span id="cr-plug-badge" class="pill pill-ok">Ready</span></div>',
    '<div id="cr-tieout-table" style="margin-top:10px;"><div class="mono">Import a Tax Packet or compute a Federal return above to view strictly aligned tie-out lines and balance proof.</div></div>',
    '</div>',
    '</section>',
  ].join('');
}

/** Browser script for Client Return & Tax Packet Import tab. */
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
    var withCommas = dollars.toLocaleString('en-US');
    return (neg ? '-$' : '$') + withCommas + '.' + rem;
  }

  function renderTieOutTable(tieOut) {
    var box = document.getElementById('cr-tieout-table');
    var titleEl = document.getElementById('cr-result-title');
    var badgeEl = document.getElementById('cr-plug-badge');
    if (!box || !tieOut) return;
    if (titleEl) {
      titleEl.textContent = 'Form ' + tieOut.form + ' — ' + tieOut.entityName + ' (TY ' + tieOut.taxYear + ')';
    }
    if (badgeEl && tieOut.balanceProof) {
      var plugText = fmtAlignedUsd(tieOut.balanceProof.plugCents);
      badgeEl.textContent = tieOut.balanceProof.balanced ? ('Balance Proof Plug: ' + plugText + ' (Balanced)') : ('Balance Proof Plug: ' + plugText + ' (Out of Balance)');
      badgeEl.className = tieOut.balanceProof.balanced ? 'pill pill-ok' : 'pill pill-warn';
    }
    var rowsHtml = (tieOut.rows || []).map(function (r) {
      return '<tr>'
        + '<td style="width:20%;">' + esc(r.section) + '</td>'
        + '<td class="mono" style="width:12%;">' + esc(r.line) + '</td>'
        + '<td style="width:46%;">' + esc(r.label) + '</td>'
        + '<td class="num" style="width:22%;text-align:right;font-variant-numeric:tabular-nums;">' + esc(fmtAlignedUsd(r.amountCents)) + '</td>'
        + '</tr>';
    }).join('');
    box.innerHTML = '<table style="width:100%;table-layout:fixed;border-collapse:collapse;">'
      + '<thead><tr>'
      + '<th style="width:20%;text-align:left;">Schedule / Form</th>'
      + '<th style="width:12%;text-align:left;">Line</th>'
      + '<th style="width:46%;text-align:left;">Description</th>'
      + '<th style="width:22%;text-align:right;">Amount</th>'
      + '</tr></thead><tbody>' + rowsHtml + '</tbody></table>';
  }

  function tieOutFromHandoffBundle(bundle) {
    if (!bundle) return null;
    if (bundle.form === '1040' && bundle.federal) {
      return {
        form: '1040',
        taxYear: bundle.federal.taxYear,
        entityName: (bundle.handoff && bundle.handoff.entityName) || 'Imported 1040 Client',
        rows: [
          { section: 'Schedule C', line: '31', label: 'Net Profit or (Loss)', amountCents: bundle.federal.scheduleCNetProfitCents },
          { section: 'Schedule SE', line: '12', label: 'Self-Employment Tax', amountCents: bundle.federal.selfEmploymentTaxCents },
          { section: 'Form 1040', line: '11', label: 'Adjusted Gross Income (AGI)', amountCents: bundle.federal.agiCents },
          { section: 'Form 1040', line: '24', label: 'Total Federal Tax', amountCents: bundle.federal.totalTaxCents }
        ],
        balanceProof: { hasScheduleL: false, assetsCents: 0, liabilitiesAndEquityCents: 0, plugCents: 0, balanced: true }
      };
    }
    if (bundle.federal) {
      var sl = bundle.scheduleL && bundle.scheduleL.ending ? bundle.scheduleL.ending : null;
      var plug = sl ? (sl.totalAssetsCents - sl.totalLiabilitiesAndEquityCents) : 0;
      var rows = [
        { section: 'Form ' + bundle.form, line: '3', label: 'Gross Profit / Total Income', amountCents: bundle.federal.grossProfitCents },
        { section: 'Form ' + bundle.form, line: '20', label: 'Total Deductions', amountCents: bundle.federal.totalDeductionsCents },
        { section: 'Form ' + bundle.form, line: '21', label: 'Ordinary Business Income / (Loss)', amountCents: bundle.federal.ordinaryBusinessIncomeCents }
      ];
      if (sl) {
        rows.push(
          { section: 'Schedule L', line: '15', label: 'Total Assets (12/31)', amountCents: sl.totalAssetsCents },
          { section: 'Schedule L', line: '27', label: 'Total Liabilities & Equity (12/31)', amountCents: sl.totalLiabilitiesAndEquityCents },
          { section: 'Schedule L', line: 'PLUG', label: 'Balance Sheet Plug (Assets - L&E)', amountCents: plug }
        );
      }
      return {
        form: bundle.form,
        taxYear: bundle.federal.taxYear,
        entityName: bundle.federal.entityName || 'Imported Entity',
        rows: rows,
        balanceProof: { hasScheduleL: !!sl, assetsCents: sl ? sl.totalAssetsCents : 0, liabilitiesAndEquityCents: sl ? sl.totalLiabilitiesAndEquityCents : 0, plugCents: plug, balanced: plug === 0 }
      };
    }
    return null;
  }

  var crReturnFile = document.getElementById('cr-return-file');
  if (crReturnFile) {
    crReturnFile.addEventListener('change', function () {
      var f = crReturnFile.files && crReturnFile.files[0];
      if (!f) return;
      f.text().then(function (txt) {
        var area = document.getElementById('cr-payload');
        if (area) area.value = txt;
        try {
          var parsed = JSON.parse(txt);
          var sel = document.getElementById('cr-form-select');
          if (sel && parsed && parsed.form) sel.value = parsed.form;
        } catch (_e) { /* keep manual form select */ }
      });
    });
  }

  var crComputeBtn = document.getElementById('cr-compute-btn');
  if (crComputeBtn) {
    crComputeBtn.addEventListener('click', function () {
      var statusEl = document.getElementById('cr-status');
      var area = document.getElementById('cr-payload');
      var sel = document.getElementById('cr-form-select');
      if (!area || !area.value.trim()) {
        if (statusEl) statusEl.textContent = 'Load a .json workpaper or paste return JSON first.';
        return;
      }
      var parsed;
      try { parsed = JSON.parse(area.value); } catch (e) {
        if (statusEl) statusEl.textContent = 'Invalid JSON: ' + e.message;
        return;
      }
      var form = (parsed && parsed.form) ? parsed.form : (sel ? sel.value : '1040');
      var payload = (parsed && parsed.input) ? { form: form, input: parsed.input } : { form: form, input: parsed };
      if (statusEl) statusEl.textContent = 'Computing Form ' + form + '...';
      crApiPost('/api/client-return/compute', payload).then(function (data) {
        if (data && data.tieOut) {
          renderTieOutTable(data.tieOut);
          if (statusEl) statusEl.textContent = 'Computed Form ' + data.tieOut.form + ' (' + data.tieOut.entityName + ') — Plug ' + fmtAlignedUsd(data.tieOut.balanceProof.plugCents);
        } else if (statusEl) {
          statusEl.textContent = (data && data.error) ? data.error : 'Compute failed.';
        }
      }).catch(function (err) {
        if (statusEl) statusEl.textContent = 'Error: ' + err.message;
      });
    });
  }

  var crHandoffBtn = document.getElementById('cr-handoff-btn');
  if (crHandoffBtn) {
    crHandoffBtn.addEventListener('click', function () {
      var fileEl = document.getElementById('cr-handoff-file');
      var statusEl = document.getElementById('cr-handoff-status');
      var f = fileEl && fileEl.files && fileEl.files[0];
      if (!f) {
        if (statusEl) statusEl.textContent = 'Choose a tax-handoff.json file first.';
        return;
      }
      f.text().then(function (txt) {
        var handoff = JSON.parse(txt);
        var formEl = document.getElementById('cr-handoff-form');
        var stateEl = document.getElementById('cr-handoff-state');
        if (statusEl) statusEl.textContent = 'Importing Tax Packet...';
        return crApiPost('/api/import-handoff', {
          handoff: handoff,
          form: formEl ? formEl.value : '',
          stateCode: stateEl ? stateEl.value : 'LA'
        });
      }).then(function (data) {
        var t = tieOutFromHandoffBundle(data);
        if (t) {
          renderTieOutTable(t);
          if (statusEl) statusEl.textContent = 'Imported Tax Packet -> Form ' + t.form + ' (TY ' + t.taxYear + ')';
        } else if (statusEl) {
          statusEl.textContent = (data && data.error) ? data.error : 'Tax Packet import failed.';
        }
      }).catch(function (err) {
        if (statusEl) statusEl.textContent = 'Error: ' + err.message;
      });
    });
  }
`;
