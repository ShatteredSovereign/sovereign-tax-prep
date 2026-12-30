/** Account-level dollar evidence and the same year-end holdings used by rollover. */
export function custodyPapers(): string {
  return [
    '<div class="rw-group"><h3>6. Custodial cash in USD</h3>',
    '<p class="rw-help">Import brokerage or exchange activity first. Enter zero only if verified. Clear a field to remove its saved value.</p>',
    '<div class="form-grid"><label>Cash account<select id="rw-cash-account"></select></label>',
    '<label>January 1 cash ($)<input inputmode="decimal" id="rw-cash-open" /></label>',
    '<label>December 31 statement cash ($, optional)<input inputmode="decimal" id="rw-cash-statement" /></label></div>',
    '<button type="button" class="btn-sm" id="rw-cash-save">Save cash balances</button> ',
    '<button type="button" class="btn-sm" id="rw-cash-reset">Reset fields</button>',
    '<div id="rw-cash-error" class="rw-error" role="alert"></div><div id="rw-cash-status" role="status"></div>',
    '<p class="rw-help">Only signed net USD movements enter cash. Token transfers and USDC swaps are excluded. Difference equals calculated closing cash less the statement balance.</p>',
    '<div style="overflow:auto" id="rw-cash-table"></div></div>',
    '<div class="rw-group"><h3>7. December 31 holdings</h3>',
    '<p class="rw-help">Each remaining lot shows its adjusted basis. January purchases affect wash sales but are excluded from these holdings.</p>',
    '<div style="overflow:auto" id="rw-holdings"></div></div>',
  ].join('');
}

/** All source labels are escaped. Keep the cash editor independent of the import account field. */
export const CUSTODY_CLIENT = `
  function rwCustodyTable(labels, rows) {
    return '<table class="wp-grid"><thead><tr><th>' + labels.join('</th><th>') +
      '</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }
  function rwCashLabel(row) {
    return (row.label || row.accountId) + (row.kind === 'ira' ? ' (IRA)' : '');
  }
  function rwCashTable(rows) {
    if (!rows.length) return 'No custodial activity for this year.';
    var columns = ['Account', 'Jan 1', 'In', 'Out', 'Dec 31', 'Statement', 'Difference'];
    return rwCustodyTable(columns, rows.map(function (r) {
      var note = r.problem || (!r.count ? 'No activity imported' : r.openingCashCents == null ? 'Opening needed' :
        r.differenceCents ? 'Review difference' : r.statementCents == null ? 'No statement' : 'Matches statement');
      var cells = [r.openingCashCents, r.inflowCents, r.outflowCents, r.endingCents, r.statementCents, r.differenceCents];
      return '<tr><td>' + esc(rwCashLabel(r)) + '<br><small>' + esc(note) + '</small></td>' +
        cells.map(function (n) { return '<td class="num">' + gfMoney(n) + '</td>'; }).join('') + '</tr>';
    }));
  }
  function rwHoldingsTable(lots) {
    if (!lots.length) return 'No remaining lots from the entered activity.';
    var columns = ['Account', 'Symbol', 'Acquired', 'Quantity', 'Adjusted basis'];
    return rwCustodyTable(columns, lots.map(function (lot) {
      var basis = lot.costCents == null ? 'Unknown (retirement)' : gfMoney(lot.costCents);
      return '<tr><td>' + esc(lot.accountId + (lot.ira ? ' (IRA)' : '')) + '</td><td>' + esc(lot.symbol) +
        '</td><td>' + esc(lot.dateAcquired) + '</td><td class="num">' + rwSourceNumber(lot.quantity, false) +
        '</td><td class="num">' + basis + '</td></tr>';
    }));
  }
  function rwCashEditor(scope, rows) {
    var select = document.getElementById('rw-cash-account');
    var opening = document.getElementById('rw-cash-open');
    var statement = document.getElementById('rw-cash-statement');
    var save = document.getElementById('rw-cash-save');
    var reset = document.getElementById('rw-cash-reset');
    var previous = select.dataset.scope === scope ? select.value : '';
    if (!previous) rwError('rw-cash-status', '');
    select.dataset.scope = scope;
    select.replaceChildren();
    rows.forEach(function (row) { select.add(new Option(rwCashLabel(row), row.accountId)); });
    select.value = rows.some(function (r) { return r.accountId === previous; }) ? previous : rows.length ? rows[0].accountId : '';
    function disable(value) {
      select.disabled = opening.disabled = statement.disabled = save.disabled = reset.disabled = value;
    }
    disable(!rows.length);
    function fill(force) {
      var row = rows.find(function (r) { return r.accountId === select.value; }) || {};
      var stamp = JSON.stringify([scope, select.value, row.openingCashCents, row.statementCents]);
      if (!force && rows.length && select.dataset.saved === stamp) return;
      select.dataset.saved = stamp;
      opening.value = rwContractDollars(row.openingCashCents);
      statement.value = rwContractDollars(row.statementCents);
      select.dataset.account = select.value;
      select.dataset.original = JSON.stringify([opening.value, statement.value]);
    }
    fill(false);
    reset.onclick = function () {
      fill(true);
      rwError('rw-cash-status', '');
      rwError('rw-cash-error', '');
    };
    select.onchange = function () {
      if (select.dataset.original !== JSON.stringify([opening.value, statement.value])) {
        select.value = select.dataset.account;
        rwError('rw-cash-error', 'Save the cash balances or reset the fields before switching accounts.');
        return;
      }
      reset.onclick();
    };
    save.onclick = function () {
      var body = {action:'custodial-cash', accountId:select.value, opening:opening.value, statement:statement.value};
      disable(true);
      rwError('rw-cash-status', '');
      rwPost('/api/return-workspace/action', body, scope).then(function (data) {
        if (select.dataset.scope !== scope || gfContext(gfState.data) !== scope) return;
        disable(false);
        if (data.workspace) select.dataset.saved = '';
        rwRefresh(data, 'rw-cash-error');
        if (data.workspace) rwError('rw-cash-status', 'Saved cash balances for ' + body.accountId + '.');
      });
    };
  }
  function rwCustodyReview(ws) {
    var table = document.getElementById('rw-cash-table');
    if (!table) return;
    var summary = ws.investmentReview;
    var holdings = document.getElementById('rw-holdings');
    var scope = gfContext({workspace:ws});
    if (!summary || summary.error) {
      table.textContent = holdings.textContent = summary && summary.error || 'Resolve the draft before reviewing balances.';
      var accounts = (ws.accounts || []).filter(function (r) { return r.kind !== 'wallet'; });
      rwCashEditor(scope, accounts.map(function (r) {
        var saved = (ws.cashStatements || []).find(function (entry) { return entry.accountId === r.accountId; });
        return Object.assign({}, r, {statementCents:saved && saved.closingCents});
      }));
      return;
    }
    table.innerHTML = rwCashTable(summary.cash);
    holdings.innerHTML = rwHoldingsTable(summary.holdings);
    rwCashEditor(scope, summary.cash);
  }
`;
