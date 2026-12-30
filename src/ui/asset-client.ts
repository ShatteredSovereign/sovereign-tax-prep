/** Asset register and disposition entry controls for the live return. */
type Field = (id: string, label: string) => string;

function lossHistory() {
  const fields = Array.from({ length: 5 }, (_, index) => {
    const key = 'rw-1231-' + String(index);
    return '<label><span id="' + key + '-label"></span><input inputmode="decimal" id="' + key + '" /></label>';
  });
  return [
    '<fieldset id="rw-1231" hidden><legend>Section 1231 loss history</legend>',
    '<p>Enter the net loss from each year still unrecaptured at the start of this return, in positive dollars. Use 0 for a verified zero. Leave unknowns blank.</p>',
    '<p>A net long-term equipment gain needs all five years. Review prior returns and remaining balances after rollover. Include other current-year Section 1231 transactions in a separate review.</p>',
    '<div class="form-grid">', ...fields, '</div>',
    '<button type="button" id="rw-save-1231">Save loss history</button>',
    '<div role="alert" class="rw-error" id="rw-1231-error"></div></fieldset>',
  ].join('');
}

/** The register and sale editors share a stable asset ID for source corrections. */
export function assetPapers(textField: Field, dollarField: Field): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-4562" style="display:none"><h2>Form 4562 asset register</h2>',
    '<p role="status" class="rw-help" data-account-check="depreciation-register"></p>',
    '<p class="rw-help">Use the documented service date. For bonus depreciation from January 20, 2025 onward, also enter the acquisition date. Correct rolled assets on the original return.</p>',
    '<label>Saved asset <select id="rw-a-edit"><option value="">New asset</option></select></label><div class="form-grid">',
    '<div class="field"><label for="rw-a-property">Activity or rental property</label><select id="rw-a-property"></select></div>',
    textField('rw-a-acquired', 'Acquisition date (YYYY-MM-DD, leave blank if unknown)'),
    dollarField('rw-a-prior', 'Prior accumulated depreciation ($)'),
    '<label><input id="rw-a-defer" type="checkbox" /> Register only for a pre-depreciation workpaper</label>',
    textField('rw-a-desc', 'Description'), textField('rw-a-date', 'Placed in service (YYYY-MM-DD)'),
    dollarField('rw-a-cost', 'Cost ($)'), textField('rw-a-life', 'Recovery years (3, 5, 7, 10, 15, 20, 27.5, 39)'),
    dollarField('rw-a-179', 'Allowed Section 179 amount for the placement year ($)'),
    '<div class="field"><label><input id="rw-a-bonus-out" type="checkbox" /> Elect out of bonus depreciation</label></div>',
    '<label><input id="rw-a-class" type="checkbox" /> Apply this bonus choice to all equipment in this recovery class and service year</label>',
    '<label><input id="rw-a-duplicate" type="checkbox" /> This is a separate identical purchase</label>',
    '</div><button id="rw-add-asset" type="button" class="btn-accent">Add asset</button>',
    '<button id="rw-remove-asset" type="button" hidden>Remove asset</button><div role="alert" class="rw-error" id="rw-a-error"></div><div id="rw-asset-list" class="mono"></div><div id="rw-asset-summary"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-4797" style="display:none"><h2>Form 4797 dispositions</h2>',
    '<p role="status" class="rw-help" data-account-check="depreciation-register"></p>',
    '<p id="rw-d-equipment" class="rw-help" hidden>Use this editor only for business equipment. Real property and separate K-1 reporting for prior Section 179 deductions require review outside this editor. Check the source for unregistered assets.</p><div class="form-grid">',
    '<label>Saved sale <select id="rw-d-edit"><option value="">New sale</option></select></label>',
    '<div class="field"><label for="rw-d-asset">Asset sold</label><select id="rw-d-asset"></select></div>',
    textField('rw-d-acquired', 'Acquired (YYYY-MM-DD, use the record if known)'),
    '<label><input id="rw-d-unknown" type="checkbox" /> Acquisition date unavailable. Report only an unambiguous ordinary total pending review.</label>',
    textField('rw-d-desc', 'Description'), textField('rw-d-date', 'Date sold in this tax year (YYYY-MM-DD)'),
    dollarField('rw-d-proc', 'Proceeds ($)'), dollarField('rw-d-cost', 'Cost ($)'), dollarField('rw-d-accum', 'Accumulated depreciation ($)'),
    '</div><button id="rw-add-disp" type="button" class="btn-accent">Add disposition</button>',
    '<button id="rw-reverse-disp" type="button" hidden>Reverse erroneous sale</button>',
    '<div role="alert" class="rw-error" id="rw-d-error"></div><div id="rw-d-list"></div>',
    '<div id="rw-d-reversed" role="status"></div>',
    lossHistory(), '</article>',
  ].join('');
}

/** Local asset and sale controls. Edits keep their source ID and never post through an add-only path. */
export const ASSET_CLIENT = `
  function rwAssetField(key) { return document.getElementById('rw-' + key); }
  function rwAssetPicker(picker, rows, key, fresh) {
    var selected = picker.value;
    picker.replaceChildren(new Option(fresh, ''));
    rows.forEach(function (row, index) {
      var detail = row.propertyId ? ' · ' + row.propertyId : '';
      picker.add(new Option((index + 1) + '. ' + row.description + detail + ' · ' + (row.dateSold || row.placedInService) +
        ' · ' + gfMoney(row.costCents), row[key]));
    });
    picker.value = rows.some(function (row) { return row[key] === selected; }) ? selected : '';
  }
  function rwLoadAsset(item) {
    var a = item || {};
    var picker = rwAssetField('a-property');
    if (item) picker.value = a.propertyId ? 'E:' + a.propertyId : 'C';
    rwAssetField('a-acquired').value = a.acquisitionDate || '';
    rwAssetField('a-date').value = a.placedInService || '';
    rwAssetField('a-desc').value = a.description || '';
    rwAssetField('a-life').value = a.recoveryYears || '';
    rwFillDollars('a-', { cost:a.costCents, prior:a.priorAccumulatedCents, '179':a.section179Cents });
    rwAssetField('a-bonus-out').checked = !!a.electOutOfBonus;
    rwAssetField('a-defer').checked = !!a.deferDepreciation;
    rwAssetField('a-duplicate').checked = false;
    rwAssetField('a-class').checked = false;
    rwAssetField('add-asset').textContent = item ? 'Save asset' : 'Add asset';
    rwAssetField('remove-asset').hidden = !item || !!a.disposed;
    rwError('rw-a-error', '');
  }
  function rwSalePending(ws, row) {
    return row && row.assetId && !(ws.form === '1040' ? ws.individualSummary : ws.businessRegister);
  }
  function rwSaleSource(ws, select, row) {
    var linked = ws.assets.find(function (a) { return a.assetId === select.value; });
    var acquired = rwAssetField('d-acquired');
    var unknown = rwAssetField('d-unknown');
    rwAssetField('d-equipment').hidden = false;
    acquired.parentNode.hidden = false;
    unknown.parentNode.hidden = !!linked;
    unknown.checked = !!(row && row.acquisitionDateUnavailable);
    acquired.disabled = !!(linked && linked.acquisitionDate);
    acquired.value = (linked && linked.acquisitionDate) || (row && row.acquisitionDate) || '';
    ['d-desc','d-cost','d-accum'].forEach(function (key) { rwAssetField(key).disabled = !!linked; });
    var source = linked || row || {};
    rwAssetField('d-desc').value = source.description || '';
    rwFillDollars('d-', {cost:source.costCents, accum:rwSalePending(ws, row) ? null : row && row.accumulatedDepreciationCents});
  }
  function rwLoadSale(ws, row) {
    var linked = rwAssetField('d-asset');
    var current = row && row.assetId;
    var available = ws.assets.filter(function (a) { return !a.disposed || a.assetId === current; });
    rwAssetPicker(linked, available, 'assetId', 'Enter a sale without a registered asset');
    linked.value = current || '';
    linked.disabled = !!row;
    linked.onchange = function () { rwSaleSource(ws, linked); };
    rwSaleSource(ws, linked, row);
    rwAssetField('d-date').value = row ? row.dateSold : '';
    rwFillDollars('d-', {proc:row && row.proceedsCents});
    rwAssetField('add-disp').textContent = row ? 'Save disposition' : 'Add disposition';
    var reverse = rwAssetField('reverse-disp');
    reverse.hidden = !row;
    reverse.savedSale = row || null;
    rwError('rw-d-error', '');
  }
  function rwPaintLossHistory(ws) {
    var form = rwAssetField('1231');
    form.hidden = ws.form !== '1040';
    var rows = ws.individual.section1231Losses || [];
    rwError('rw-1231-error', '');
    for (var i = 0; i < 5; i++) {
      var year = ws.taxYear - 5 + i;
      var id = '1231-' + i;
      var field = rwAssetField(id);
      field.lossYear = year;
      rwAssetField(id + '-label').textContent = String(year) + ' loss ($)';
      var row = rows.find(function (item) { return item.year === year; });
      field.value = !form.hidden && row ? rwContractDollars(row.amountCents) : '';
    }
  }
  function rwActivityChoices(picker, ws) {
    var scope = [ws.returnId || 'original', ws.form, ws.taxYear].join('/');
    var previous = picker.returnScope === scope ? picker.value : '';
    picker.returnScope = scope;
    var rentals = ws.form === '1040' ? ws.individual.scheduleEProperties : [];
    var general = new Option(ws.form === '1040' ? 'Schedule C' : 'Business', 'C');
    if (!rentals.length) { picker.hasRentalChoice = false; picker.replaceChildren(general); picker.value = 'C'; return; }
    picker.replaceChildren(new Option('Choose activity or property', ''));
    picker.add(general);
    rentals.forEach(function (p) {
      picker.add(new Option('Schedule E · ' + p.propertyAddress, 'E:' + p.propertyAddress));
    });
    var retained = rentals.some(function (p) { return 'E:' + p.propertyAddress === previous; });
    picker.value = retained || (previous === 'C' && picker.hasRentalChoice) ? previous : '';
    picker.hasRentalChoice = true;
  }
  function rwAssetOptions(ws) {
    var property = rwAssetField('a-property');
    var editor = rwAssetField('a-edit');
    var sales = rwAssetField('d-edit');
    if (!property || !editor || !sales) return;
    rwActivityChoices(property, ws);
    var opening = new Set(((ws.businessOpening || {}).assets || []).map(function (a) { return a.assetId; }));
    var editable = ws.assets.filter(function (a) { return a.originalMidQuarter == null && !opening.has(a.assetId); });
    rwAssetPicker(editor, editable, 'assetId', 'New asset');
    if (!editor.value) {
      rwAssetField('add-asset').textContent = 'Add asset';
      rwAssetField('remove-asset').hidden = true;
    }
    editor.onchange = function () { rwLoadAsset(editable.find(function (a) { return a.assetId === editor.value; })); };
    rwAssetPicker(sales, ws.dispositions, 'dispositionId', 'New sale');
    sales.onchange = function () { rwLoadSale(ws, ws.dispositions.find(function (d) { return d.dispositionId === sales.value; })); };
    rwLoadSale(ws, ws.dispositions.find(function (d) { return d.dispositionId === sales.value; }));
    rwRenderAssetRegister(ws);
    rwRenderSales(ws);
    rwPaintLossHistory(ws);
  }
  function rwRenderAssetRegister(ws) {
    var details = new Map((ws.businessRegister || []).map(function (r) { return [r.assetId, r]; }));
    rwAssetField('asset-list').innerHTML = ws.assets.map(function (a) {
      var kind = a.disposed ? 'Sold' : a.deferDepreciation ? 'Register only' : a.propertyId || (ws.form === '1040' ? 'Schedule C' : 'Business');
      var out = '<div class="sum-row"><span>' + esc(a.description + ' · ' + kind) +
        '</span><strong>' + gfMoney(a.costCents) + '</strong></div>';
      var info = details.get(a.assetId);
      var label = 'Acquired ' + (a.acquisitionDate || 'unknown') + ' · Service ' + a.placedInService + ' · ' + a.recoveryYears + ' years';
      if (a.recoveryYears <= 20 && !a.deferDepreciation) label += a.electOutOfBonus ? ' · Bonus opted out' : ' · No bonus opt-out';
      if (info) label += ' · ' + info.convention + ' · Prior depreciation ' + gfMoney(a.priorAccumulatedCents) +
        ' · Bonus ' + gfMoney(info.bonusCents) + ' · Register deduction ' + gfMoney(info.deductionCents);
      return out + '<p>' + esc(label) + '</p>';
    }).join('') || 'No assets yet.';
  }
  function rwRenderSales(ws) {
    var assets = new Map(ws.assets.map(function (a) { return [a.assetId, a]; }));
    rwAssetField('d-reversed').innerHTML = ws.audit.filter(function (event) {
      return !!event.reversedDisposition;
    }).map(function (event) {
      var sale = event.reversedDisposition;
      return '<p class="rw-help">' + esc('Reversed entry · ' + sale.description + ' · ' + sale.dateSold +
        ' · Proceeds ' + gfMoney(sale.proceedsCents) + ' · Excluded from this return') + '</p>';
    }).join('');
    if (ws.form === '1040') {
      document.querySelectorAll('[data-account-check="sale-period"], [data-account-check="depreciation-register"]').forEach(function (el) { el.textContent = ''; });
    }
    rwAssetField('d-list').innerHTML = ws.dispositions.map(function (d) {
      var date = new Date(d.dateSold + 'T00:00:00Z');
      var valid = Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === d.dateSold;
      if (!valid || date.getUTCFullYear() !== ws.taxYear) {
        var reason = valid ? 'The sale falls outside ' + ws.taxYear : 'The sale needs a valid date';
        return '<div class="rw-help">' + esc(d.description + ' · ' + (d.dateSold || 'Missing sale date') +
          ' · Excluded from Form 4797. ' + reason + '.') + '</div>';
      }
      var life = (assets.get(d.assetId) || {}).recoveryYears;
      if (life === 39 || life === 27.5) {
        return '<p class="rw-error">' + esc(d.description + ' · ' + d.dateSold +
          ' · Real property requires separate Section 1250 review. Keep actual sales recorded. Reverse only an entry made in error.') + '</p>';
      }
      if (rwSalePending(ws, d)) {
        return '<div class="rw-help">' + esc(d.description + ' · ' + d.dateSold + ' · Resolve the draft before calculating the linked gain or loss.') + '</div>';
      }
      var acquired = (assets.get(d.assetId) || {}).acquisitionDate || d.acquisitionDate;
      var note = !acquired ?
        '<p class="rw-help">Acquisition date unknown. Provisional ordinary total only where supported. Review the sale records and holding period.</p>' : '';
      return '<div class="sum-row"><span>' + esc(d.description + ' · ' + d.dateSold + ' · Gain or loss') + '</span><strong>' +
        gfMoney(d.proceedsCents - d.costCents + d.accumulatedDepreciationCents) + '</strong></div>' + note;
    }).join('');
  }
  function rwPostRegister(body, prefix, buttonId) {
    var button = rwAssetField(buttonId);
    var remove = rwAssetField('remove-asset');
    if (button.disabled) return;
    button.disabled = true;
    if (prefix === 'a') remove.disabled = true;
    if (prefix === 'd') rwAssetField('reverse-disp').disabled = true;
    rwPost('/api/return-workspace/action', body).then(function (data) {
      rwRefresh(data, 'rw-' + prefix + '-error');
      if (!data || !data.workspace) return;
      if (prefix !== '1231') {
        var editor = rwAssetField(prefix + '-edit');
        editor.value = '';
        editor.onchange();
      }
      if (data.result === null && data.tieOut && data.tieOut.checks.length) {
        rwError('rw-' + prefix + '-error', data.tieOut.checks[0].detail);
      }
    }).catch(function () {
      rwError('rw-' + prefix + '-error', 'Could not confirm the save. Review the register before retrying.');
    }).finally(function () {
      button.disabled = false;
      if (prefix === 'a') remove.disabled = false;
      if (prefix === 'd') rwAssetField('reverse-disp').disabled = false;
    });
  }
  function rwBindAssets() {
    rwBind('rw-reverse-disp', function () {
      var sale = rwAssetField('reverse-disp').savedSale;
      if (!sale || sale.dispositionId !== rwVal('rw-d-edit')) return;
      var prompt = 'Was this sale recorded in error? ' + sale.description + ' · ' + sale.dateSold +
        ' · Proceeds ' + gfMoney(sale.proceedsCents) +
        '. Confirm only if the sale did not occur as recorded. The linked asset will return to the register and the original entry will remain in the audit. Keep actual sales for review.';
      if (!window.confirm(prompt)) return;
      rwPostRegister({action:'reverse-disposition', editDisposition:sale.dispositionId,
        expectedSale:sale, confirmed:true}, 'd', 'add-disp');
    });
    rwBind('rw-save-1231', function () {
      var losses = Array.from({length:5}, function (_, i) {
        var field = rwAssetField('1231-' + i);
        return {year:field.lossYear, amount:field.value};
      });
      rwPostRegister({action:'section-1231', losses:losses}, '1231','save-1231');
    });
    rwBind('rw-add-asset', function () {
      var choice = rwVal('rw-a-property');
      if (!choice) { rwError('rw-a-error', 'Choose Schedule C or the rental property before saving this asset.'); return; }
      var address = choice.startsWith('E:') ? choice.slice(2) : '';
      rwPostRegister({ action:'asset', editAsset:rwVal('rw-a-edit'), description:rwVal('rw-a-desc'),
        placedInService:rwVal('rw-a-date'), cost:rwVal('rw-a-cost'), recoveryYears:rwVal('rw-a-life'),
        section179:rwVal('rw-a-179'), electOutOfBonus:rwChecked('rw-a-bonus-out'),
        activity:address ? 'schedule-e' : 'schedule-c', propertyId:address,
        acquisitionDate:rwVal('rw-a-acquired'), priorAccumulated:rwVal('rw-a-prior'), deferDepreciation:rwChecked('rw-a-defer'),
        allowDuplicate:rwChecked('rw-a-duplicate'), applyToClass:rwChecked('rw-a-class') }, 'a','add-asset');
    });
    rwBind('rw-remove-asset', function () {
      if (!rwVal('rw-a-edit') || !window.confirm('Remove this asset and recalculate depreciation for this return?')) return;
      rwPostRegister({action:'asset', editAsset:rwVal('rw-a-edit'), removeAsset:true}, 'a','add-asset');
    });
    rwBind('rw-add-disp', function () {
      rwPostRegister({action:'disposition', editDisposition:rwVal('rw-d-edit'), assetId:rwVal('rw-d-asset'),
        description:rwVal('rw-d-desc'), acquisitionDate:rwAssetField('d-acquired').disabled ? '' : rwVal('rw-d-acquired'),
        acquisitionDateUnavailable:rwChecked('rw-d-unknown'), dateSold:rwVal('rw-d-date'),
        proceeds:rwVal('rw-d-proc'), cost:rwVal('rw-d-cost'), accumulated:rwVal('rw-d-accum')}, 'd','add-disp');
    });
  }
`;
