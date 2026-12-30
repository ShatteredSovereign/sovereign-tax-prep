/**
 * Browser script that binds dollar workpapers on the Government Form workstation
 * to the live working return.
 */
export const RETURN_WORKSPACE_CLIENT_SCRIPT = `
  function rwVal(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function rwChecked(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  function rwPost(path, body) {
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
  }
  function rwRefresh(data) {
    if (data && data.error) { var s = document.getElementById('rw-invest-status'); if (s) s.textContent = data.error; return; }
    if (typeof gfLoad === 'function') gfLoad();
    rwPaintTieOut(data && data.tieOut);
    rwPaintLists(data && data.workspace);
  }
  function rwPaintLists(ws) {
    if (!ws) return;
    var w2 = document.getElementById('rw-w2-list');
    if (w2) w2.textContent = ((ws.individual && ws.individual.w2s) || []).map(function (r) { return r.employerName; }).join(', ') || 'No W-2s yet.';
    var e = document.getElementById('rw-e-list');
    if (e) e.textContent = ((ws.individual && ws.individual.scheduleEProperties) || []).map(function (r) { return r.propertyAddress; }).join('; ') || 'No rental properties yet.';
    var a = document.getElementById('rw-asset-list');
    if (a) a.textContent = (ws.assets || []).map(function (r) { return r.description; }).join(', ') || 'No assets yet.';
    var o = document.getElementById('rw-owner-list');
    if (o) o.textContent = ((ws.business && ws.business.owners) || []).map(function (r) { return r.name; }).join(', ') || 'No owners yet.';
  }
  function rwPaintTieOut(tieOut) {
    var box = document.getElementById('rw-tieout');
    if (!box || !tieOut) return;
    box.innerHTML = (tieOut.checks || []).map(function (c) {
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
      return rwPost('/api/return-workspace/action', { action: 'schedule-c', businessName: rwVal('rw-c-name'), grossReceipts: rwVal('rw-c-gross'), returnsAndAllowances: rwVal('rw-c-returns'), operatingExpenses: rwVal('rw-c-exp') });
    }).then(rwRefresh);
  });
  rwBind('rw-add-e', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'schedule-e', propertyAddress: rwVal('rw-e-addr'), rents: rwVal('rw-e-rents'), expenses: rwVal('rw-e-exp'), passive: rwChecked('rw-e-passive') });
    }).then(rwRefresh);
  });
  rwBind('rw-add-asset', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'asset', description: rwVal('rw-a-desc'), placedInService: rwVal('rw-a-date'), cost: rwVal('rw-a-cost'), recoveryYears: rwVal('rw-a-life'), section179: rwVal('rw-a-179'), electOutOfBonus: rwChecked('rw-a-bonus-out'), activity: 'schedule-c' });
    }).then(rwRefresh);
  });
  rwBind('rw-add-disp', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'disposition', description: rwVal('rw-d-desc'), dateSold: rwVal('rw-d-date'), proceeds: rwVal('rw-d-proc'), cost: rwVal('rw-d-cost'), accumulated: rwVal('rw-d-accum') });
    }).then(rwRefresh);
  });
  rwBind('rw-add-lot', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'lot', accountId: rwVal('rw-acct') || 'taxable', symbol: rwVal('rw-lot-sym'), quantity: rwVal('rw-lot-qty'), dateAcquired: rwVal('rw-lot-date'), cost: rwVal('rw-lot-cost'), ira: rwChecked('rw-ira') });
    }).then(rwRefresh);
  });
  rwBind('rw-save-invest', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'support', section1256: rwVal('rw-1256'), suspendedPal: rwVal('rw-pal'), magi: rwVal('rw-magi') });
    }).then(function () {
      return rwPost('/api/return-workspace/action', { action: 'invest', stakingSymbol: rwVal('rw-stake-sym'), stakingFmv: rwVal('rw-stake-fmv'), rsuSymbol: rwVal('rw-rsu-sym'), rsuFmv: rwVal('rw-rsu-fmv'), rsuShares: rwVal('rw-rsu-sh') });
    }).then(rwRefresh);
  });
  rwBind('rw-save-8582', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', { action: 'support', magi: rwVal('rw-magi'), suspendedPal: rwVal('rw-pal'), section1256: rwVal('rw-1256') });
    }).then(rwRefresh);
  });
  rwBind('rw-save-biz', function () {
    rwEnsureReturn().then(function () {
      return Promise.all([
        rwPost('/api/return-workspace/edit', { field: 'business.grossReceiptsCents', value: rwVal('rw-b-gross') }),
        rwPost('/api/return-workspace/edit', { field: 'business.returnsAndAllowancesCents', value: rwVal('rw-b-returns') }),
        rwPost('/api/return-workspace/edit', { field: 'business.officerCompensationCents', value: rwVal('rw-b-off') }),
        rwPost('/api/return-workspace/edit', { field: 'business.salariesAndWagesCents', value: rwVal('rw-b-wages') }),
        rwPost('/api/return-workspace/edit', { field: 'business.rentExpenseCents', value: rwVal('rw-b-rent') }),
        rwPost('/api/return-workspace/edit', { field: 'business.depreciationForm4562Cents', value: rwVal('rw-b-dep') }),
        rwPost('/api/return-workspace/edit', { field: 'business.otherDeductionsCents', value: rwVal('rw-b-other') })
      ]);
    }).then(function () {
      return rwPost('/api/return-workspace/action', { action: 'support', nondeductible: rwVal('rw-b-nd'), distributions: rwVal('rw-b-dist'), beginningAaa: rwVal('rw-b-aaa'), aep: rwVal('rw-b-aep'), section1256: '0', suspendedPal: '0', magi: '0' });
    }).then(rwRefresh);
  });
  rwBind('rw-save-l', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', {
        action: 'schedule-l', column: rwVal('rw-l-col'), cash: rwVal('rw-l-cash'), buildings: rwVal('rw-l-bldg'),
        accumDep: rwVal('rw-l-accum'), land: rwVal('rw-l-land'), otherAssets: rwVal('rw-l-oa'), accountsPayable: rwVal('rw-l-ap'),
        otherCurrentLiabilities: rwVal('rw-l-ocl'), loansFromOwners: rwVal('rw-l-loan'), mortgages: rwVal('rw-l-mtg'),
        capitalStock: rwVal('rw-l-stock'), apic: rwVal('rw-l-apic'), retainedEarnings: rwVal('rw-l-re'), partnersCapital: '0'
      });
    }).then(rwRefresh);
  });
  rwBind('rw-add-owner', function () {
    rwEnsureReturn().then(function () {
      return rwPost('/api/return-workspace/action', {
        action: 'owner', name: rwVal('rw-o-name'), tin: rwVal('rw-o-tin'), ownershipPercent: rwVal('rw-o-pct'),
        stockBasis: rwVal('rw-o-stock'), debtBasis: rwVal('rw-o-debt'), outsideBasis: rwVal('rw-o-out'),
        guaranteedPayments: rwVal('rw-o-gp'), distributions: rwVal('rw-o-dist'), recourse: rwVal('rw-o-rec'),
        nonrecourse: rwVal('rw-o-nr'), qualifiedNonrecourse: rwVal('rw-o-qnr'), loanAdvances: rwVal('rw-o-adv'), loanRepayments: rwVal('rw-o-rep')
      });
    }).then(rwRefresh);
  });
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
    var f = fileEl && fileEl.files && fileEl.files[0];
    var status = document.getElementById('rw-invest-status');
    if (!f) { if (status) status.textContent = 'Choose a source CSV first.'; return; }
    rwEnsureReturn().then(function () { return f.text(); }).then(function (txt) {
      return rwPost('/api/return-workspace/import-csv', { text: txt, filename: f.name, accountId: rwVal('rw-acct') || 'taxable', ira: rwChecked('rw-ira') });
    }).then(function (data) {
      rwRefresh(data);
      if (status) status.textContent = data && data.error ? data.error : ('Imported ' + f.name);
    });
  });
`;
