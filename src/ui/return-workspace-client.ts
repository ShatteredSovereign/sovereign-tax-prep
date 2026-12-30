/**
 * Browser script that binds dollar workpapers on the Government Form workstation
 * to the live working return.
 */
import { BUSINESS_CLIENT } from './business-client.ts';
import { INVESTMENT_CLIENT } from './investment-client.ts';

export const RETURN_WORKSPACE_CLIENT_SCRIPT = BUSINESS_CLIENT + INVESTMENT_CLIENT + `
  function rwVal(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function rwChecked(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  function rwPost(path, body) {
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
  }
  function rwError(id, message) {
    var el = document.getElementById(id);
    if (el) el.textContent = message || '';
  }
  function rwRefresh(data, errorId) {
    if (data && data.error) { rwError(errorId || 'rw-invest-error', data.error); return; }
    rwError(errorId || 'rw-invest-error', '');
    if (typeof gfLoad === 'function') gfLoad();
    rwPaintTieOut(data && data.tieOut);
    rwPaintLists(data && data.workspace);
    if (data && data.importSummary) rwPaintImport(data.importSummary);
  }
  function rwPaintImport(sum) {
    var box = document.getElementById('rw-import-result');
    var status = document.getElementById('rw-invest-status');
    if (status) status.textContent = 'Imported ' + sum.importedCount + ' rows from ' + sum.filename + '. Rejected ' + sum.rejectedCount + '. Proceeds $' + sum.proceeds + '. Basis $' + sum.costBasis + '. Gain or loss $' + sum.gainLoss + '.';
    if (!box) return;
    if (status && sum.importedCount > sum.rows.length) status.textContent += ' Preview shows the first ' + sum.rows.length + ' rows.';
    var rows = (sum.rows || []).map(function (r) {
      return '<tr><td>' + esc(r.date) + '</td><td>' + esc(r.action) + '</td><td>' + esc(r.symbol) + '</td><td class="num">' + esc(r.quantity) + '</td><td class="num">' + esc(r.amount) + '</td><td>' + esc(r.status) + '</td></tr>';
    }).join('');
    var bad = (sum.rejected || []).map(function (r) { return esc(r.date + ' ' + r.symbol + ': ' + r.reason); }).join('<br>');
    box.innerHTML = '<details><summary>Review imported transactions</summary><table class="wp-grid"><thead><tr><th>Date</th><th>Action</th><th>Symbol</th><th>Qty</th><th>Amount</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></details>' + (bad ? '<div class="rw-error">' + bad + '</div>' : '');
  }
  function rwAssetOptions(ws) {
    var property = document.getElementById('rw-a-property');
    var asset = document.getElementById('rw-d-asset');
    var sales = document.getElementById('rw-d-list');
    if (!asset || !property) return;
    var previous = property.value;
    property.replaceChildren(new Option(ws.form === '1040' ? 'Schedule C' : 'Business', ''));
    if (ws.form === '1040') ws.individual.scheduleEProperties.forEach(function (p) {
      property.add(new Option('Schedule E · ' + p.propertyAddress, p.propertyAddress));
    });
    property.value = previous;
    asset.replaceChildren(new Option('Enter a sale without a registered asset', ''));
    ws.assets.filter(function (r) { return !r.disposed; }).forEach(function (r) {
      asset.add(new Option(r.description + ' · ' + r.placedInService + ' · ' + gfMoney(r.costCents), r.assetId));
    });
    asset.onchange = function () {
      ['rw-d-desc','rw-d-cost','rw-d-accum'].forEach(function (id) { document.getElementById(id).disabled = !!asset.value; });
    };
    asset.onchange();
    if (sales) sales.innerHTML = ws.dispositions.map(function (d) {
      return '<div class="sum-row"><span>' + esc(d.description + ' · ' + d.dateSold + ' · Gain or loss') + '</span><strong>' +
        gfMoney(d.proceedsCents - d.costCents + d.accumulatedDepreciationCents) + '</strong></div>';
    }).join('');
  }
  function rwPaintLists(ws) {
    if (!ws) return;
    rwInvestmentStatus(ws);
    rwAssetOptions(ws);
    rwPaintBusiness(ws);
    var heading = document.getElementById('rw-invest-year');
    if (heading) heading.textContent = 'Tax year ' + ws.taxYear;
    var field = document.getElementById('rw-1256');
    var choice = document.getElementById('rw-4952');
    var yearKey = ws.form + '-' + ws.taxYear;
    if (field && field.dataset.year !== yearKey) {
      field.dataset.year = yearKey;
      field.value = ws.individual.form6781 ? (ws.individual.form6781.section1256GainLossCents / 100).toFixed(2) : '';
      if (choice) choice.checked = !!ws.individual.filing4952;
    }
    var w2 = document.getElementById('rw-w2-list');
    if (w2) w2.textContent = ((ws.individual && ws.individual.w2s) || []).map(function (r) { return r.employerName; }).join(', ') || 'No W-2s yet.';
    var e = document.getElementById('rw-e-list');
    if (e) e.textContent = ((ws.individual && ws.individual.scheduleEProperties) || []).map(function (r) { return r.propertyAddress; }).join('; ') || 'No rental properties yet.';
    var a = document.getElementById('rw-asset-list');
    if (a) a.innerHTML = (ws.assets || []).map(function (r) {
      var kind = r.disposed ? 'Sold' : r.deferDepreciation ? 'Register only' : r.propertyId || (ws.form === '1040' ? 'Schedule C' : 'Business');
      return '<div class="sum-row"><span>' + esc(r.description + ' · ' + kind) + '</span><strong>' + gfMoney(r.costCents) + '</strong></div>';
    }).join('') || 'No assets yet.';
    var o = document.getElementById('rw-owner-list');
    if (o) o.textContent = ((ws.business && ws.business.owners) || []).map(function (r) { return r.name; }).join(', ') || 'No owners yet.';
    var status = document.getElementById('rw-invest-status');
    if (status) status.textContent = 'Saved activity rows: ' + String((ws.activity || []).length) + '. Opening lots: ' + String((ws.lots || []).length) + '.';
  }
  function rwPaintTieOut(tieOut) {
    var box = document.getElementById('rw-tieout');
    if (!box || !tieOut) return;
    box.innerHTML = rwWalletHtml(tieOut.wallet) + (tieOut.checks || []).map(function (c) {
      var status = !c.applies ? 'Does not apply' : (c.passed ? 'Balanced' : 'Out of balance');
      return '<div class="sum-row"><span>' + esc(c.label) + '</span><strong>' + esc(status) + '</strong></div><div class="mono">' + esc(c.detail) + '</div>';
    }).join('');
  }
  function rwBind(id, fn) { var el = document.getElementById(id); if (el) el.addEventListener('click', fn); }
  function rwEnsureReturn() {
    return fetch('/api/return-workspace').then(function (r) { return r.json(); }).then(function (data) {
      if (data && data.loaded) return data;
      return rwPost('/api/return-workspace/start', { form: '1040', taxYear: 2025 });
    });
  }
  rwBind('rw-save-identity', function () {
    rwEnsureReturn().then(function () {
      return Promise.all([
        rwPost('/api/return-workspace/edit', { field: 'individual.taxpayer.firstName', value: rwVal('rw-first') }),
        rwPost('/api/return-workspace/edit', { field: 'individual.taxpayer.lastName', value: rwVal('rw-last') }),
        rwPost('/api/return-workspace/edit', { field: 'individual.taxpayer.ssn', value: rwVal('rw-ssn') }),
        rwPost('/api/return-workspace/edit', { field: 'individual.taxpayer.streetAddress', value: rwVal('rw-street') }),
        rwPost('/api/return-workspace/edit', { field: 'individual.taxpayer.city', value: rwVal('rw-city') }),
        rwPost('/api/return-workspace/edit', { field: 'individual.taxpayer.state', value: rwVal('rw-state') }),
        rwPost('/api/return-workspace/edit', { field: 'individual.taxpayer.zip', value: rwVal('rw-zip') }),
        rwPost('/api/return-workspace/edit', { field: 'individual.filingStatus', value: rwVal('rw-fs') }),
        rwPost('/api/return-workspace/edit', { field: 'business.entityName', value: rwVal('rw-entity') }),
        rwPost('/api/return-workspace/edit', { field: 'business.ein', value: rwVal('rw-ein') })
      ]);
    }).then(function (rows) { rwRefresh(rows[rows.length - 1]); });
  });
  rwBind('rw-add-w2', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'w2', employerName: rwVal('rw-w2-emp'), wages: rwVal('rw-w2-wages'), federalWithheld: rwVal('rw-w2-wh') });
    }).then(rwRefresh);
  });
  rwBind('rw-save-c', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'schedule-c', businessName: rwVal('rw-c-name'), grossReceipts: rwVal('rw-c-gross'), returnsAndAllowances: rwVal('rw-c-returns'), operatingExpenses: rwVal('rw-c-exp'), meals: rwVal('rw-c-meals'), gifts: rwVal('rw-c-gifts'), interest: rwVal('rw-c-int'), rent: rwVal('rw-c-rent'), estimatedPayments: rwVal('rw-c-est') });
    }).then(rwRefresh);
  });
  rwBind('rw-add-e', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'schedule-e', propertyAddress: rwVal('rw-e-addr'), rents: rwVal('rw-e-rents'), expenses: rwVal('rw-e-exp'), mortgageInterest: rwVal('rw-e-mort'), taxesInsurance: rwVal('rw-e-tax'), depreciation: rwVal('rw-e-dep'), passive: rwChecked('rw-e-passive'), activeParticipation: rwChecked('rw-e-active'),
          rentalDays: rwVal('rw-e-days'), personalDays: rwVal('rw-e-personal'), directExpenses: rwVal('rw-e-direct') });
    }).then(function (data) { rwRefresh(data, 'rw-e-error'); });
  });
  rwBind('rw-add-asset', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'asset', description: rwVal('rw-a-desc'), placedInService: rwVal('rw-a-date'), cost: rwVal('rw-a-cost'), recoveryYears: rwVal('rw-a-life'), section179: rwVal('rw-a-179'), electOutOfBonus: rwChecked('rw-a-bonus-out'), activity: rwVal('rw-a-property') ? 'schedule-e' : 'schedule-c',
          propertyId: rwVal('rw-a-property'), acquisitionDate: rwVal('rw-a-acquired'), priorAccumulated: rwVal('rw-a-prior'), deferDepreciation: rwChecked('rw-a-defer') });
    }).then(function (data) { rwRefresh(data, 'rw-a-error'); });
  });
  rwBind('rw-add-disp', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'disposition', assetId: rwVal('rw-d-asset'), description: rwVal('rw-d-desc'), dateSold: rwVal('rw-d-date'), proceeds: rwVal('rw-d-proc'), cost: rwVal('rw-d-cost'), accumulated: rwVal('rw-d-accum') });
    }).then(function (data) { rwRefresh(data, 'rw-d-error'); });
  });
  rwBind('rw-add-lot', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'lot', accountId: rwVal('rw-acct') || 'taxable', symbol: rwVal('rw-lot-sym'), quantity: rwVal('rw-lot-qty'), dateAcquired: rwVal('rw-lot-date'), cost: rwVal('rw-lot-cost'), ira: rwChecked('rw-ira') });
    }).then(rwRefresh);
  });
  rwBind('rw-save-invest', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'invest', section1256: rwVal('rw-1256'), filing4952: rwChecked('rw-4952'), accountId: rwVal('rw-acct') || 'taxable', stakingSymbol: rwVal('rw-stake-sym'), stakingDate: rwVal('rw-stake-date'), stakingQty: rwVal('rw-stake-qty'), stakingFmv: rwVal('rw-stake-fmv'), stakingAccount: rwVal('rw-acct') || 'crypto', rsuSymbol: rwVal('rw-rsu-sym'), rsuDate: rwVal('rw-rsu-date'), rsuFmv: rwVal('rw-rsu-fmv'), rsuShares: rwVal('rw-rsu-net') || rwVal('rw-rsu-sh') });
    }).then(function (data) {
      rwRefresh(data, 'rw-invest-save-error');
      if (!data || data.error) return;
      ['rw-stake-sym','rw-stake-date','rw-stake-qty','rw-stake-fmv','rw-rsu-sym','rw-rsu-date','rw-rsu-fmv','rw-rsu-net','rw-rsu-sh'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
      });
      rwError('rw-invest-save-status', 'Saved. Check the income and client questions above.');
    });
  });
  rwBind('rw-save-8582', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'support', magi: rwVal('rw-magi'), suspendedPal: rwVal('rw-pal') });
    }).then(rwRefresh);
  });
  rwBindBusiness();
  rwBind('rw-save-takeover', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/takeover', {
        sourceYear: rwVal('rw-to-year') || '2024', aaa: rwVal('rw-to-aaa'), aep: rwVal('rw-to-aep'),
        stLoss: rwVal('rw-to-st'), ltLoss: rwVal('rw-to-lt'), pal: rwVal('rw-to-pal'),
        cash: rwVal('rw-to-cash'), retainedEarnings: rwVal('rw-to-re')
      });
    }).then(rwRefresh);
  });
  rwBind('rw-import-csv', function () {
    var fileEl = document.getElementById('rw-csv');
    var files = fileEl && fileEl.files ? Array.prototype.slice.call(fileEl.files) : [];
    if (!files.length) { rwError('rw-invest-error', 'Choose one or more source CSV files first.'); return; }
    rwError('rw-invest-error', '');
    var chain = rwEnsureReturn();
    files.forEach(function (f) {
      chain = chain.then(function () { return f.text(); }).then(function (txt) {
        return rwPost('/api/return-workspace/import-csv', { text: txt, filename: f.name, accountId: rwVal('rw-acct') || f.name, ira: rwChecked('rw-ira') });
      }).then(function (data) {
        if (data && data.error) { rwError('rw-invest-error', f.name + ': ' + data.error); throw new Error(data.error); }
        rwRefresh(data, 'rw-invest-error');
      });
    });
    chain.catch(function (err) { rwError('rw-invest-error', err && err.message ? err.message : 'The CSV could not be imported.'); });
  });
`;

/** Return the working-return browser script. */
export function returnWorkspaceClientScript(): string {
  return RETURN_WORKSPACE_CLIENT_SCRIPT;
}

/** Format an import summary for the brokerage workpaper. */
export function formatImportStatus(importedCount: number, rejectedCount: number, filename: string): string {
  const imported = importedCount < 0 ? 0 : importedCount;
  const rejected = rejectedCount < 0 ? 0 : rejectedCount;
  const name = filename.trim() === '' ? 'the selected file' : filename.trim();
  return `Imported ${String(imported)} rows from ${name}. Rejected ${String(rejected)}.`;
}

/** True when an import response contains a usable summary. */
export function hasImportSummary(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  return 'importedCount' in value && 'rejectedCount' in value;
}

/** Choose the error slot beside the control that failed. */
export function importErrorSlot(filename: string): string {
  if (filename.trim() === '') return 'rw-invest-error';
  return 'rw-invest-error';
}

/** True when the preparer has not chosen a source file yet. */
export function missingImportFile(filename: string): boolean {
  if (filename.trim() !== '') return false;
  return importErrorSlot(filename) === 'rw-invest-error';
}
