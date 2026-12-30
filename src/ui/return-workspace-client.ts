/**
 * Browser script that binds dollar workpapers on the Government Form workstation
 * to the live working return.
 */
import { BUSINESS_CLIENT } from './business-client.ts';
import { RENTAL_CLIENT } from './rental-client.ts';
import { INVESTMENT_CLIENT } from './investment-client.ts';
import { INDIVIDUAL_K1_CLIENT } from './individual-k1.ts';

export const RETURN_WORKSPACE_CLIENT_SCRIPT = BUSINESS_CLIENT + RENTAL_CLIENT + INVESTMENT_CLIENT + INDIVIDUAL_K1_CLIENT + `
  function rwVal(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function rwChecked(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  function rwPost(path, body, scope) {
    var key = scope || gfContext(gfState.data);
    if (!key) return Promise.resolve({error:'Start a return in Return Setup & Tax Packet first.'});
    if (key !== gfContext(gfState.data)) return Promise.resolve({error:'The open return changed.'});
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({}, body, {context:key})) })
      .then(function (r) { return r.json(); }).then(function (data) {
        return key === gfContext(gfState.data) ? data : {error:'The open return changed.'};
      }).catch(function () { return {error:'Cannot confirm the save. Check the current return before retrying.'}; });
  }
  function rwError(id, message) {
    var el = document.getElementById(id);
    if (el) el.textContent = message || '';
  }
  function rwRefresh(data, errorId) {
    if (data && data.error) { rwError(errorId || 'rw-invest-error', data.error); return; }
    rwError(errorId || 'rw-invest-error', '');
    if (typeof gfLoad === 'function') gfLoad(data.workspace);
    rwPaintTieOut(data && data.tieOut);
    rwPaintLists(data && data.workspace);
    if (data && data.importSummary) rwPaintImport(data.importSummary);
  }
  function rwSourceNumber(raw, money) {
    var parts = String(raw).split('.');
    var whole = parts[0];
    var negative = whole.charAt(0) === '-';
    var digits = negative ? whole.slice(1) : whole;
    if (!/^[0-9]+$/.test(digits)) return esc(raw);
    return (negative ? '-' : '') + (money ? '$' : '') + BigInt(digits).toLocaleString('en-US') +
      (parts.length > 1 ? '.' + esc(parts[1]) : '');
  }
  function rwPaintImport(sum) {
    var box = document.getElementById('rw-import-result');
    if (!box) return;
    if (!sum.rows.length) { box.textContent = 'No new transactions to preview.'; return; }
    var rows = (sum.rows || []).map(function (r) {
      return '<tr><td>' + esc(r.date) + '</td><td>' + esc(r.action) + '</td><td>' + esc(r.symbol) + '</td><td class="num">' + rwSourceNumber(r.quantity, false) + '</td><td class="num">' + rwSourceNumber(r.amount, true) + '</td><td>' + (r.status === 'rejected' ? 'Rejected' : 'Imported') + '</td></tr>';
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
    var acquired = document.getElementById('rw-d-acquired');
    acquired.parentNode.hidden = ws.form === '1040';
    asset.onchange = function () {
      acquired.disabled = !!asset.value || ws.form === '1040';
      ['rw-d-desc','rw-d-cost','rw-d-accum'].forEach(function (id) { document.getElementById(id).disabled = !!asset.value; });
    };
    asset.onchange();
    if (sales) sales.innerHTML = ws.dispositions.map(function (d) {
      var date = new Date(d.dateSold + 'T00:00:00Z');
      var valid = Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === d.dateSold;
      if (!valid || date.getUTCFullYear() !== ws.taxYear) {
        var reason = valid ? 'The sale falls outside ' + ws.taxYear : 'The sale needs a valid date';
        return '<div class="rw-help">' + esc(d.description + ' · ' + (d.dateSold || 'Missing sale date') +
          ' · Excluded from Form 4797. ' + reason + '.') + '</div>';
      }
      return '<div class="sum-row"><span>' + esc(d.description + ' · ' + d.dateSold + ' · Gain or loss') + '</span><strong>' +
        gfMoney(d.proceedsCents - d.costCents + d.accumulatedDepreciationCents) + '</strong></div>';
    }).join('');
  }
  function rwEntryChoice(kind, rows, describe, fill) {
    var select = document.getElementById('rw-' + kind + '-choice');
    var button = document.getElementById('rw-add-' + kind);
    var name = kind === 'w2' ? 'W-2' : 'opening lot';
    if (!select || !button) return;
    var previous = select.value;
    var options = new Map();
    select.replaceChildren(new Option('Add a new ' + name, ''));
    rows.forEach(function (row, index) {
      var pair = describe(row, index);
      options.set(pair[0], row);
      select.add(new Option(pair[1], pair[0]));
    });
    select.value = options.has(previous) ? previous : '';
    button.textContent = (select.value ? 'Save ' : 'Add ') + name;
    select.onchange = function () {
      fill(options.get(select.value) || {});
      button.textContent = (select.value ? 'Save ' : 'Add ') + name;
    };
  }
  function rwSourceChoices(ws) {
    function write(id, value) { document.getElementById('rw-' + id).value = value == null ? '' : value; }
    var dollars = rwContractDollars;
    rwEntryChoice('w2', ws.individual.w2s, function (r, i) {
      return [String(i), (i + 1) + '. ' + r.employerName + ' · ' + gfMoney(r.wagesCents)];
    }, function (r) {
      write('w2-emp', r.employerName); write('w2-wages', dollars(r.wagesCents)); write('w2-wh', dollars(r.federalWithheldCents));
      write('w2-medicare', r.medicareWagesFromBox1 ? '' : dollars(r.medicareWagesCents));
      write('w2-medicare-wh', dollars(r.medicareWithheldCents));
    });
    var rolled = !!ws.investmentOpening || ws.audit.some(function (event) { return event.action === 'roll-forward'; });
    var manual = ws.lots.filter(function (r) {
      return /^lot-[0-9]+$/.test(r.lotId) && (r.manualEntryYear === ws.taxYear || (r.manualEntryYear === undefined && !rolled));
    });
    rwEntryChoice('lot', manual, function (r) {
      var basis = r.costCents === null ? 'Basis unknown' : gfMoney(r.costCents);
      var account = r.accountId + (r.ira ? ' (IRA / Roth)' : '');
      return [r.lotId, account + ' · ' + r.quantity + ' ' + r.symbol + ' · ' + r.dateAcquired + ' · ' + basis];
    }, function (r) {
      document.getElementById('rw-lot-duplicate').checked = false;
      if (r.accountId) { write('acct', r.accountId); document.getElementById('rw-ira').checked = !!r.ira; }
      write('lot-sym', r.symbol); write('lot-qty', r.quantity); write('lot-date', r.dateAcquired); write('lot-cost', dollars(r.costCents));
    });
  }
  function rwSaveSource(kind, fields) {
    var button = document.getElementById('rw-add-' + kind);
    if (button.disabled) return;
    button.disabled = true;
    var error = 'rw-' + kind + '-error';
    rwPost('/api/return-workspace/action', fields).then(function (data) {
      rwRefresh(data, error);
      if (!data || !data.workspace) return;
      var choice = document.getElementById('rw-' + kind + '-choice');
      choice.value = '';
      choice.onchange();
    }).catch(function () {
      rwError(error, 'Could not confirm the save. Review the entries before retrying.');
    }).finally(function () { button.disabled = false; });
  }
  var rwOpenFile = '';
  function rwOpenPapers(ws) {
    var key = [ws.returnId || 'original', ws.form, ws.taxYear].join('/');
    if (key === rwOpenFile) return;
    document.querySelectorAll('input[id^="rw-"],select[id^="rw-"],textarea[id^="rw-"]').forEach(function (el) {
      if (el.tagName === 'SELECT') el.selectedIndex = 0;
      else if (el.type === 'checkbox') el.checked = el.defaultChecked;
      else el.value = el.defaultValue || '';
    });
    document.querySelectorAll('.support-sheet .rw-error,#rw-import-result,#rw-batch-result,#rw-invest-save-status,#gf-detail').forEach(function (el) {
      el.replaceChildren();
    });
    var t = ws.individual.taxpayer;
    var fields = { first:t.firstName, last:t.lastName, ssn:t.ssn, street:t.streetAddress, city:t.city,
      state:t.state, zip:t.zip, fs:ws.individual.filingStatus, entity:ws.business.entityName, ein:ws.business.ein,
      'to-year':String(ws.taxYear - 1) };
    Object.keys(fields).forEach(function (id) {
      var el = document.getElementById('rw-' + id);
      if (el) el.value = fields[id] || '';
    });
    rwLoadIndividualPapers(ws);
    document.querySelectorAll('[data-niit-line]').forEach(function (el) {
      var amount = (ws.individual.investmentAdjustments || {})[el.dataset.niitLine];
      el.value = amount ? rwContractDollars(amount) : '';
    });
    rwOpenFile = key;
  }
  function rwPaintLists(ws) {
    if (!ws) return;
    rwError('gf-opening-warning', ws.openingReviewWarning);
    rwOpenPapers(ws);
    rwSourceChoices(ws);
    rwPaintK1(ws);
    rwInvestmentStatus(ws);
    rwInvestmentPickers(ws);
    rwAssetOptions(ws);
    rwPaintBusiness(ws);
    var heading = document.getElementById('rw-invest-year');
    if (heading) heading.textContent = 'Tax year ' + ws.taxYear;
    var field = document.getElementById('rw-1256');
    var choice = document.getElementById('rw-4952');
    var yearKey = rwOpenFile;
    if (field && field.dataset.year !== yearKey) {
      field.dataset.year = yearKey;
      rwLoadContracts(ws.individual.form6781);
      if (choice) choice.checked = !!ws.individual.filing4952;
    }
    var w2 = document.getElementById('rw-w2-list');
    if (w2) w2.innerHTML = ws.individual.w2s.map(function (r) {
      return '<div class="sum-row"><span>' + esc(r.employerName) + ' · Wages</span><strong>' + gfMoney(r.wagesCents) +
        '</strong></div><div class="sum-row"><span>Federal withholding</span><strong>' + gfMoney(r.federalWithheldCents) + '</strong></div>' +
        rwSavedAmount(r.medicareWagesFromBox1 ? 'Medicare wages · using Box 1' : 'Box 5 Medicare wages', r.medicareWagesCents) +
        (r.medicareWithheldCents == null ? '<p>Box 6 Medicare withholding needed.</p>' : rwSavedAmount('Box 6 Medicare tax withheld', r.medicareWithheldCents));
    }).join('') || 'No W-2s yet.';
    var e = document.getElementById('rw-e-list');
    if (e) e.textContent = ((ws.individual && ws.individual.scheduleEProperties) || []).map(function (r) { return r.propertyAddress; }).join('; ') || 'No rental properties yet.';
    var a = document.getElementById('rw-asset-list');
    if (a) a.innerHTML = (ws.assets || []).map(function (r) {
      var kind = r.disposed ? 'Sold' : r.deferDepreciation ? 'Register only' : r.propertyId || (ws.form === '1040' ? 'Schedule C' : 'Business');
      return '<div class="sum-row"><span>' + esc(r.description + ' · ' + kind) + '</span><strong>' + gfMoney(r.costCents) + '</strong></div>';
    }).join('') || 'No assets yet.';
    rwPaintIndividualSummary(ws);
    var o = document.getElementById('rw-owner-list');
    if (o) o.textContent = ((ws.business && ws.business.owners) || []).map(function (r) {
      return r.name + (r.basisPending ? ' · Opening basis needed' : '');
    }).join(', ') || 'No owners yet.';
    var status = document.getElementById('rw-invest-status');
    if (status) status.textContent = 'Saved activity rows: ' + String((ws.activity || []).length) + '. Opening lots: ' + String((ws.lots || []).length) + '.';
  }
  function rwPaintTieOut(tieOut) {
    var box = document.getElementById('rw-tieout');
    if (!box || !tieOut) return;
    box.innerHTML = rwWalletHtml(tieOut.wallet) + (tieOut.checks || []).map(function (c) {
      var status = !c.applies ? 'Does not apply' : (c.passed ? 'Balanced' : (c.differenceCents == null ? 'Needs review' : 'Out of balance'));
      return '<div class="sum-row"><span>' + esc(c.label) + '</span><strong>' + esc(status) + '</strong></div><div class="mono">' + esc(c.detail) + '</div>';
    }).join('');
  }
  function rwBind(id, fn) { var el = document.getElementById(id); if (el) el.addEventListener('click', fn); }
  rwBind('rw-save-identity', function () {
    rwPost('/api/return-workspace/action', {
      action:'identity', 'individual.taxpayer.firstName':rwVal('rw-first'), 'individual.taxpayer.lastName':rwVal('rw-last'),
      'individual.taxpayer.ssn':rwVal('rw-ssn'), 'individual.taxpayer.streetAddress':rwVal('rw-street'),
      'individual.taxpayer.city':rwVal('rw-city'), 'individual.taxpayer.state':rwVal('rw-state'),
      'individual.taxpayer.zip':rwVal('rw-zip'), 'individual.filingStatus':rwVal('rw-fs'),
      'business.entityName':rwVal('rw-entity'), 'business.ein':rwVal('rw-ein')
    }).then(function (data) {
      rwRefresh(data, 'rw-identity-error');
      if (data && data.workspace) rwError('rw-identity-error', 'Identity saved.');
    });
  });
  rwBind('rw-add-w2', function () {
    rwSaveSource('w2', { action: 'w2', editIndex: rwVal('rw-w2-choice'), employerName: rwVal('rw-w2-emp'),
      wages: rwVal('rw-w2-wages'), federalWithheld: rwVal('rw-w2-wh'),
      medicareWages: rwVal('rw-w2-medicare'), medicareWithheld: rwVal('rw-w2-medicare-wh') });
  });
  rwBind('rw-save-k1', rwSaveK1);
  rwBind('rw-save-niit', function () {
    var payload = { action:'investment-adjustments' };
    document.querySelectorAll('[data-niit-line]').forEach(function (el) { payload[el.dataset.niitLine] = el.value; });
    rwPost('/api/return-workspace/action', payload).then(function (data) {
      rwRefresh(data, 'rw-niit-error');
    });
  });
  rwBind('rw-save-c', function () {
    rwPost('/api/return-workspace/action', { action: 'schedule-c', businessName: rwVal('rw-c-name'), grossReceipts: rwVal('rw-c-gross'), returnsAndAllowances: rwVal('rw-c-returns'), operatingExpenses: rwVal('rw-c-exp'), meals: rwVal('rw-c-meals'), gifts: rwVal('rw-c-gifts'), interest: rwVal('rw-c-int'), rent: rwVal('rw-c-rent'), estimatedPayments: rwVal('rw-c-est'),
        nondeductible: rwVal('rw-c-nondeductible'), draws: rwVal('rw-c-draws') }).then(function (data) { rwRefresh(data, 'rw-c-error'); });
  });
  rwBind('rw-add-e', function () {
    rwPost('/api/return-workspace/action', { action: 'schedule-e', originalAddress: rwVal('rw-e-edit'), draws: rwVal('rw-e-draws'), propertyAddress: rwVal('rw-e-addr'), rents: rwVal('rw-e-rents'), expenses: rwVal('rw-e-exp'), mortgageInterest: rwVal('rw-e-mort'), taxesInsurance: rwVal('rw-e-tax'), depreciation: rwVal('rw-e-dep'), passive: rwChecked('rw-e-passive'), activeParticipation: rwChecked('rw-e-active'),
          rentalDays: rwVal('rw-e-days'), personalDays: rwVal('rw-e-personal'), directExpenses: rwVal('rw-e-direct') }).then(function (data) { rwRefresh(data, 'rw-e-error'); });
  });
  rwBind('rw-add-asset', function () {
    rwPost('/api/return-workspace/action', { action: 'asset', description: rwVal('rw-a-desc'), placedInService: rwVal('rw-a-date'), cost: rwVal('rw-a-cost'), recoveryYears: rwVal('rw-a-life'), section179: rwVal('rw-a-179'), electOutOfBonus: rwChecked('rw-a-bonus-out'), activity: rwVal('rw-a-property') ? 'schedule-e' : 'schedule-c',
          propertyId: rwVal('rw-a-property'), acquisitionDate: rwVal('rw-a-acquired'), priorAccumulated: rwVal('rw-a-prior'), deferDepreciation: rwChecked('rw-a-defer') }).then(function (data) {
      rwRefresh(data, 'rw-a-error');
      if (!data || !data.workspace) return;
      ['rw-a-desc','rw-a-cost','rw-a-prior','rw-a-179','rw-a-acquired','rw-a-date','rw-a-bonus-out','rw-a-defer'].forEach(function (id) {
        var field = document.getElementById(id);
        if (field.type === 'checkbox') field.checked = field.defaultChecked;
        else field.value = '';
      });
    });
  });
  rwBind('rw-add-disp', function () {
    rwPost('/api/return-workspace/action', { action: 'disposition', assetId: rwVal('rw-d-asset'), description: rwVal('rw-d-desc'),
      acquisitionDate: document.getElementById('rw-d-acquired').disabled ? '' : rwVal('rw-d-acquired'),
      dateSold: rwVal('rw-d-date'), proceeds: rwVal('rw-d-proc'), cost: rwVal('rw-d-cost'), accumulated: rwVal('rw-d-accum') }).then(function (data) { rwRefresh(data, 'rw-d-error'); });
  });
  rwBind('rw-add-lot', function () {
    rwSaveSource('lot', { action: 'lot', editLot: rwVal('rw-lot-choice'), accountId: rwVal('rw-acct'), allowDuplicate: rwChecked('rw-lot-duplicate'),
      symbol: rwVal('rw-lot-sym'), quantity: rwVal('rw-lot-qty'), dateAcquired: rwVal('rw-lot-date'),
      cost: rwVal('rw-lot-cost'), ira: rwChecked('rw-ira') });
  });
  rwBind('rw-save-invest', function () {
    var button = document.getElementById('rw-save-invest');
    rwError('rw-invest-save-status', '');
    if (button.disabled) return;
    button.disabled = true;
    rwPost('/api/return-workspace/action', { action: 'invest', section1256: rwContractInput(), filing4952: rwChecked('rw-4952'), accountId: rwVal('rw-acct'),
        rsuVestId: rwVal('rw-rsu-choice'), stakingRewardId: rwVal('rw-stake-choice'), stakingSymbol: rwVal('rw-stake-sym'), stakingDate: rwVal('rw-stake-date'), stakingQty: rwVal('rw-stake-qty'), stakingFmv: rwVal('rw-stake-fmv'), stakingAccount: rwVal('rw-acct'), rsuSymbol: rwVal('rw-rsu-sym'), rsuDate: rwVal('rw-rsu-date'), rsuFmv: rwVal('rw-rsu-fmv'), rsuShares: rwVal('rw-rsu-net'), rsuGrossShares: rwVal('rw-rsu-sh') }).then(function (data) {
      rwRefresh(data, 'rw-invest-save-error');
      if (!data || data.error) return;
      if (data.workspace) rwLoadContracts(data.workspace.individual.form6781);
      ['rw-stake-sym','rw-stake-date','rw-stake-qty','rw-stake-fmv','rw-rsu-sym','rw-rsu-date','rw-rsu-fmv','rw-rsu-net','rw-rsu-sh','rw-rsu-choice','rw-stake-choice'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
      });
      rwError('rw-invest-save-status', 'Saved. Check the income and client questions above.');
    }).catch(function () {
      rwError('rw-invest-save-error', 'Could not confirm the save. Review the entries before retrying.');
    }).finally(function () { button.disabled = false; });
  });
  rwBind('rw-save-8582', function () {
    rwPost('/api/return-workspace/action', rwPassiveInput()).then(function (data) {
      if (data.workspace) {
        document.getElementById('rw-pal').dataset.saved = '';
        rwPassiveRows(data.workspace, true);
      }
      rwRefresh(data, 'rw-8582-error');
    });
  });
  rwBindBusiness();
  rwBind('rw-save-takeover', function () {
    rwPost('/api/return-workspace/takeover', {
        sourceYear: rwVal('rw-to-year'), aaa: rwVal('rw-to-aaa'), aep: rwVal('rw-to-aep'),
        stLoss: rwVal('rw-to-st'), ltLoss: rwVal('rw-to-lt'), pal: rwVal('rw-to-pal'),
        cash: rwVal('rw-to-cash'), retainedEarnings: rwVal('rw-to-re')
      }).then(function (data) {
      rwRefresh(data, 'rw-takeover-error');
      if (data && data.workspace) rwError('rw-takeover-error', 'Beginning balances updated.');
    });
  });
  function rwReportFile(lines, sum) {
    var info = sum.filename + ' — imported ' + sum.importedCount + ', rejected ' + sum.rejectedCount +
      ', duplicates ' + sum.duplicateCount + ', from earlier years ' + sum.priorYearSkipped + '.';
    if (sum.importedCount > sum.rows.length) info += ' Preview limited to ' + sum.rows.length + ' rows.';
    if (sum.priorYearSkipped) info += ' Open the original year to review those earlier rows.';
    if (sum.importedCount && sum.proceeds !== '0.00') info += ' Proceeds ' + rwSourceNumber(sum.proceeds,true) + '.';
    lines.push(info);
    rwError('rw-batch-result', lines.join('\\n'));
  }
  rwBind('rw-import-csv', async function () {
    var fileEl = document.getElementById('rw-csv');
    var files = fileEl && fileEl.files ? Array.from(fileEl.files) : [];
    if (!files.length) { rwError('rw-invest-error', 'Choose one or more source CSV files first.'); return; }
    var scope = gfContext(gfState.data);
    var account = rwVal('rw-acct');
    var ira = rwChecked('rw-ira');
    var button = document.getElementById('rw-import-csv');
    if (button.disabled) return;
    button.disabled = true;
    rwError('rw-invest-error', '');
    rwError('rw-import-result', '');
    rwError('rw-batch-result', '');
    var lines = [];
    try {
      for (var f of files) {
        var text = await f.text();
        if (scope !== gfContext(gfState.data)) return;
        var data = await rwPost('/api/return-workspace/import-csv', { text: text, filename: f.name, accountId: account, ira: ira }, scope);
        if (scope !== gfContext(gfState.data)) return;
        if (data.error) { rwError('rw-invest-error', f.name + ': ' + data.error); return; }
        rwRefresh(data, 'rw-invest-error');
        rwReportFile(lines, data.importSummary);
      }
      fileEl.value = '';
    } catch (_) {
      if (scope === gfContext(gfState.data)) rwError('rw-invest-error', 'Could not read the file. Check the batch results before retrying.');
    } finally { button.disabled = false; }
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
