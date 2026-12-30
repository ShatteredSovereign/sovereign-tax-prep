/** Row selection, mutation and verification for the Government Form workpaper drawer. */
const OVERRIDE_CONTROLS = [
  '<div class="form-grid">',
  '<label>Override ($)<input id="gf-ovr-amt" inputmode="decimal" disabled /></label>',
  '<label>Required reason<input id="gf-ovr-reason" disabled /></label>',
  '</div>',
  '<div class="actions">',
  '<button id="gf-ovr-save" type="button" class="btn-accent btn-sm" disabled>Save Override Adjustment</button>',
  '<button id="gf-ovr-clear" type="button" class="btn-sm" disabled>Clear override</button>',
  '<button id="gf-row-archive" type="button" class="btn-sm" disabled>Archive Closed Account</button>',
  '<button id="gf-row-delete" type="button" class="btn-sm" disabled>Delete Bad Auto-Flow Row</button>',
  '</div>',
  '<div class="form-grid">',
  '<label>New row description<input id="gf-row-label" maxlength="120" /></label>',
].join('');

/** Bind to the current paper each time its drawer is opened or repainted. */
export const WORKPAPER_CLIENT = `
  function gfRowLabel(row) {
    return (row.entryDate ? row.entryDate + ' · ' : '') + row.label;
  }
  function gfCanEdit(row) {
    return row && row.status === 'active' && row.origin !== 'prior_year';
  }
  function gfEditor(wp) {
    var year = gfState.data.taxYear;
    var options = wp.rows.map(function (row, index) {
      if (!gfCanEdit(row)) return '';
      return '<option value="' + esc(row.rowId) + '">' + (index + 1) + '. ' + esc(gfRowLabel(row)) + '</option>';
    }).join('');
    return '<div class="gf-work-editor"><label>Active workpaper row<select id="gf-row-select"><option value="">Select a row</option>' + options + '</select></label>'
      + '${OVERRIDE_CONTROLS}'
      + '<label>Date (optional)<input id="gf-row-date" type="date" min="' + year + '-01-01" max="' + year + '-12-31" /></label></div>'
      + '<button id="gf-row-add" type="button" class="btn-sm">Add Row</button>'
      + '<p id="gf-row-status" role="status"></p></div>';
  }
  function gfRowCells(row, number, sources) {
    var label = number + '. ' + esc(gfRowLabel(row));
    if (row.origin === 'prior_year') {
      return '<tr data-status="prior"><td>' + label + '</td><td class="num">' + gfMoney(row.columns.pyCents) +
        '</td><td colspan="5">Prior-year reference</td></tr>';
    }
    var edit = gfCanEdit(row);
    var name = edit ? '<button type="button" class="btn-sm gf-row-choice" data-row="' + esc(row.rowId) + '">' + label + '</button>'
      : label + ' · ' + esc(row.status);
    var override = row.columns.overrideCents === null ? '' : '<span class="ovr-set">' + gfMoney(row.columns.overrideCents) + '</span>';
    return '<tr data-status="' + esc(row.status) + '"><td>' + name + '</td><td class="num">' + gfMoney(row.columns.pyCents) +
      '</td><td class="num">' + gfMoney(row.columns.autoFlowCents) + '</td><td class="num">' + override +
      '</td><td class="num">' + gfMoney(row.columns.deltaCents) + '</td><td class="num">' + gfMoney(row.columns.finalCents) +
      '</td><td class="src">' + gfSourceButton(row, sources) + '</td></tr>';
  }
  function gfSelectedRow(wp) {
    var id = document.getElementById('gf-row-select').value;
    return wp.rows.find(function (row) { return gfCanEdit(row) && row.rowId === id; });
  }
  function gfSelectRow(wp, id) {
    var select = document.getElementById('gf-row-select');
    if (!select) return;
    select.value = id || '';
    var row = gfSelectedRow(wp);
    var amount = document.getElementById('gf-ovr-amt');
    var memo = document.getElementById('gf-ovr-reason');
    memo.value = '';
    amount.value = row && row.columns.overrideCents != null ? gfMoney(row.columns.overrideCents).replace(/[$,]/g, '') : '';
    memo.disabled = amount.disabled = !row;
    document.getElementById('gf-ovr-save').disabled = !row;
    document.getElementById('gf-ovr-clear').disabled = !row || row.columns.overrideCents == null;
    document.getElementById('gf-row-archive').disabled = !row;
    document.getElementById('gf-row-delete').disabled = !row || row.origin !== 'auto_flow';
    document.querySelectorAll('.gf-row-choice').forEach(function (button) {
      button.setAttribute('aria-pressed', String(!!row && row.rowId === button.dataset.row));
    });
    gfSetText('gf-row-status', '');
  }
  function gfReviewBody(wp, action) {
    var body = { workpaperId:wp.workpaperId, revision:wp.revision, formId:wp.formId, line:wp.line, actor:'Preparer', seat:'staff' };
    if (action === 'add') {
      var date = document.getElementById('gf-row-date');
      if (date.validity && !date.validity.valid) throw Error('Enter a valid date in the workpaper year.');
      return Object.assign(body, { action:action, label:document.getElementById('gf-row-label').value, entryDate:date.value });
    }
    var row = gfSelectedRow(wp);
    if (!row) throw Error('Select an active row first.');
    body.rowId = row.rowId;
    if (action === 'archive' || action === 'delete') return Object.assign(body, { action:action });
    body.reasonMemo = document.getElementById('gf-ovr-reason').value;
    if (action === 'clear') body.clearOverride = true;
    else body.overrideDollars = document.getElementById('gf-ovr-amt').value;
    return body;
  }
  function gfReviewResult(saved, wp, body) {
    if (!saved || saved.error) throw Error(saved && saved.error || 'The workpaper could not be saved.');
    var paper = (saved.workpapers || []).find(function (item) { return item.workpaperId === wp.workpaperId; });
    var event = (saved.audit || []).slice(-1)[0];
    if (!paper || paper.revision === wp.revision || !event || event.workpaperId !== wp.workpaperId ||
        event.action !== (body.action || 'override') || (body.rowId && event.rowId !== body.rowId)) {
      throw Error('Could not confirm the change. Reopen the workpaper before retrying.');
    }
    var row = paper.rows.find(function (r) { return r.rowId === event.rowId; });
    var expected = body.action === 'archive' ? 'archived' : body.action === 'delete' ? 'deleted' : 'active';
    if (!row || row.status !== expected || (body.action === 'add' && row.origin !== 'manual')) {
      throw Error('Could not confirm the workpaper row. Reopen this form.');
    }
    return { paper:paper, row:event.rowId };
  }
  async function gfEditRow(wp, action) {
    var select = document.getElementById('gf-row-select');
    if (!select || select.disabled) return;
    var request = gfRequest;
    var box = gfState.boxId;
    try {
      if (!gfState.data || !gfState.data.workpapers.includes(wp)) throw Error('Reopen this workpaper before saving changes.');
      var body = gfReviewBody(wp, action);
      var path = body.action ? '/api/govform/row' : '/api/govform/override';
      select.disabled = true;
      gfSetText('gf-row-status', 'Saving…');
      var saved = await gfPost(path, body);
      if (request !== gfRequest) return;
      var result = gfReviewResult(saved, wp, body);
      gfState.data = saved;
      gfPaint();
      if (gfChannel) gfChannel.postMessage({ type:'govform-invalidated' });
      if (box !== gfState.boxId) return;
      gfOpenBox(box);
      gfSelectRow(result.paper, result.row);
      gfSetText('gf-row-status', action === 'add' ? 'Row added. Enter an amount and reason to propose a change.' : 'Workpaper saved.');
    } catch (error) {
      if (request === gfRequest && box === gfState.boxId) gfSetText('gf-row-status', error.message || 'Could not confirm the change.');
    } finally {
      select.disabled = false;
    }
  }
  function gfBindRowEditor(wp) {
    var select = document.getElementById('gf-row-select');
    if (!select) return;
    select.onchange = function () { gfSelectRow(wp, select.value); };
    document.querySelectorAll('.gf-row-choice').forEach(function (button) {
      button.onclick = function () { if (!select.disabled) gfSelectRow(wp, button.dataset.row); };
    });
    var buttons = { 'gf-ovr-save':'override', 'gf-ovr-clear':'clear', 'gf-row-add':'add',
      'gf-row-archive':'archive', 'gf-row-delete':'delete' };
    Object.keys(buttons).forEach(function (id) {
      document.getElementById(id).onclick = function () { return gfEditRow(wp, buttons[id]); };
    });
  }
`;
