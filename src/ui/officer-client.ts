/** Annual officer input and the six columns of Form 1125-E line 1. */
import { RENTAL_RECEIPT_LINES } from '../return-workspace/officer-types.ts';

/** Keep the officer workpaper independent of the shareholder editor. */
export function officerWorkpaper(): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-officers" style="display:none">',
    '<h2>Form 1125-E · Compensation of officers</h2>',
    '<p class="rw-help">List each officer under the laws of incorporation. Use payroll and supporting records. Leave unverified fields blank. Enter 0 for a confirmed zero.</p>',
    '<p class="rw-help">Include deductible fringe benefits for officers owning more than 2%. Check attribution, wage credits and deductions claimed elsewhere. Report fringe benefits for other officers separately.</p>',
    '<div id="rw-officer-rows"></div>',
    '<button type="button" id="rw-officer-add">Add another officer</button>',
    '<h3>Allocation and receipts</h3><div class="form-grid">',
    '<div class="field"><label for="rw-officer-elsewhere">Line 3 · Deducted on Form 1125-A or elsewhere ($)</label><input id="rw-officer-elsewhere" inputmode="decimal"></div>',
    '<div class="field"><label for="rw-officer-allocation">Identify the other deduction lines and supporting accounts</label><textarea id="rw-officer-allocation" rows="2"></textarea></div>',
    '<div class="field"><label for="rw-officer-rentals" id="rw-officer-rental-label">Form 8825 income and net gains ($)</label><input id="rw-officer-rentals" inputmode="decimal"></div>',
    '</div><p class="rw-help">Line 3 reduces line 2. Record that expense once on its own deduction line. A blank Business amounts line 7 uses Form 1125-E line 4. A manual line 7, including zero, takes priority.</p>',
    '<p class="rw-help">For the $500,000 receipts test, add income and positive net gains from the listed Form 8825 lines. From 2025 onward, use the total on line 2c once. Leave blank if inapplicable. Schedule K net rental income alone cannot establish gross rents.</p>',
    '<label><input id="rw-officer-reviewed" type="checkbox"> I checked all officers, deductible compensation and allocations against the supporting records.</label>',
    '<p data-account-check="officer-compensation" role="status"></p>',
    '<button type="button" id="rw-officer-save" class="btn-accent">Save officers and allocation</button>',
    '<div class="rw-error" role="alert" id="rw-officer-error"></div></article>',
  ].join('');
}

/** Form 1125-E line 1. The body is replaced on every return switch. */
export function officerGrid(): string {
  return [
    '<div id="rw-officer-entity"></div><div class="irs-sec">1 · Officers</div>',
    '<div style="overflow-x:auto"><table class="wp-grid"><thead><tr>',
    '<th scope="col">(a) Name</th><th scope="col">(b) SSN</th><th scope="col">(c) Time devoted to business</th>',
    '<th scope="col">(d) Common stock</th><th scope="col">(e) Preferred stock</th><th scope="col">(f) Compensation</th>',
    '</tr></thead><tbody id="rw-officer-grid"></tbody></table></div>',
    '<p id="rw-officer-source"></p>',
  ].join('');
}

/** Bind a complete annual list. Use text nodes and never retrieve an identifier from an owner record. */
export const OFFICER_CLIENT = `
  function rwOfficerPercent(bps) {
    return bps == null ? '' : String(bps / 100);
  }
  function rwOfficerDollars(cents) {
    return cents == null ? '' : gfMoney(cents).replace('$', '');
  }
  function rwOfficerField(group, key, label, value) {
    var cell = document.createElement('div');
    cell.className = 'field';
    var prompt = document.createElement('label');
    prompt.textContent = label;
    var input = document.createElement('input');
    input.name = key;
    input.value = value;
    if (key === 'lastFour') {
      input.type = 'password';
      input.autocomplete = 'new-password';
      input.inputMode = 'numeric';
    } else if (key !== 'name') input.inputMode = 'decimal';
    prompt.appendChild(input);
    cell.appendChild(prompt);
    group.appendChild(cell);
  }
  function rwOfficerEditor(row) {
    var card = document.createElement('fieldset');
    var legend = document.createElement('legend');
    legend.textContent = 'Officer';
    var fields = document.createElement('div');
    fields.className = 'form-grid';
    rwOfficerField(fields, 'name', '(a) Name', row.name || '');
    rwOfficerField(fields, 'lastFour', '(b) SSN last four only', row.lastFour || '');
    rwOfficerField(fields, 'time', '(c) Time devoted (%)', rwOfficerPercent(row.timeBps));
    rwOfficerField(fields, 'common', '(d) Common stock (%)', rwOfficerPercent(row.commonBps));
    rwOfficerField(fields, 'preferred', '(e) Preferred stock (%)', rwOfficerPercent(row.preferredBps));
    rwOfficerField(fields, 'compensation', '(f) Total deductible pay ($)', rwOfficerDollars(row.compensationCents));
    var remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove from list';
    remove.onclick = function () { card.remove(); rwOfficersChanged(); };
    card.append(legend, fields, remove);
    document.getElementById('rw-officer-rows').appendChild(card);
  }
  function rwOfficerRows() {
    var rows = [];
    document.querySelectorAll('#rw-officer-rows fieldset').forEach(function (card) {
      var row = Object.create(null);
      card.querySelectorAll('input').forEach(function (input) { row[input.name] = input.value; });
      if (Object.values(row).some(function (value) { return value.trim(); })) rows.push(row);
    });
    return rows;
  }
  function rwOfficerPctCell(bps) {
    return bps == null ? '—' : rwOfficerPercent(bps) + '%';
  }
  function rwOfficerGridRow(row) {
    var tr = document.createElement('tr');
    var masked = /^\\d{4}$/.test(row.lastFour || '') ? '***-**-' + row.lastFour : '—';
    var values = [row.name, masked, rwOfficerPctCell(row.timeBps), rwOfficerPctCell(row.commonBps),
      rwOfficerPctCell(row.preferredBps), gfMoney(row.compensationCents)];
    values.forEach(function (value, i) {
      var cell = document.createElement('td');
      cell.textContent = value;
      if (i) cell.style.whiteSpace = 'nowrap';
      tr.appendChild(cell);
    });
    document.getElementById('rw-officer-grid').appendChild(tr);
  }
  function rwPaintOfficers(ws) {
    var cards = document.getElementById('rw-officer-rows');
    if (!cards) return;
    cards.replaceChildren();
    document.getElementById('rw-officer-grid').replaceChildren();
    var business = ws.form === '1120-S' ? ws.business : {};
    var sheet = business.officers || {};
    var rows = sheet.rows || [];
    var digits = String(business.ein || '').replace(/\\D/g, '');
    var ein = digits.length === 9 ? '**-***' + digits.slice(-4) : 'pending';
    document.getElementById('rw-officer-entity').textContent = (business.entityName || 'Entity name pending') + ' · EIN ' + ein;
    document.getElementById('rw-officer-source').textContent = sheet.elsewhereCents ? sheet.allocation || 'Allocation details pending' : '';
    document.getElementById('rw-officer-elsewhere').value = rwOfficerDollars(sheet.elsewhereCents);
    document.getElementById('rw-officer-allocation').value = sheet.allocation || '';
    document.getElementById('rw-officer-reviewed').checked = !!sheet.reviewed;
    document.getElementById('rw-officer-rentals').value = rwOfficerDollars(sheet.rentalReceiptsCents);
    var references = ws.taxYear < ${RENTAL_RECEIPT_LINES.year} ? '${RENTAL_RECEIPT_LINES.prior}' : '${RENTAL_RECEIPT_LINES.current}';
    document.getElementById('rw-officer-rental-label').textContent = 'Form 8825 income and net gains on lines ' + references + ' ($)';
    rwError('rw-officer-error', '');
    if (ws.form !== '1120-S') return;
    (rows.length ? rows : [{}]).forEach(rwOfficerEditor);
    rows.forEach(rwOfficerGridRow);
  }
  function rwOfficersChanged() {
    document.getElementById('rw-officer-reviewed').checked = false;
  }
  function rwBindOfficers() {
    var sheet = document.querySelector('[data-form-sheet="wp-officers"]');
    if (!sheet) return;
    sheet.addEventListener('input', function (event) {
      if (event.target.id !== 'rw-officer-reviewed') rwOfficersChanged();
    });
    rwBind('rw-officer-add', function () { rwOfficersChanged(); rwOfficerEditor({}); });
    rwBind('rw-officer-save', function () {
      var rows = rwOfficerRows();
      if (rows.some(function (row) { return row.lastFour && !/^\\d{4}$/.test(row.lastFour); })) {
        rwError('rw-officer-error', 'Enter only the final four SSN digits or leave them blank.');
        return;
      }
      rwBusinessAction({
        action: 'officers', rows: rows, elsewhere: rwVal('rw-officer-elsewhere'),
        allocation: rwVal('rw-officer-allocation'), reviewed: rwChecked('rw-officer-reviewed'),
        rentalReceipts: rwVal('rw-officer-rentals')
      }, 'rw-officer-error');
    });
  }
`;
