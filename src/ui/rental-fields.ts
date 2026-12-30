/** The property editor and its saved paper use the same year-specific set of lines. */
import { RENTAL_SPLIT_YEAR, RENTAL_TYPES, rentalExpenseLines } from '../federal/rental-paper.ts';

type Field = (id: string, label: string) => string;

function question(id: string, label: string): string {
  return `<div class="field"><label for="rw-e-${id}">${label}</label><select id="rw-e-${id}">` +
    '<option value="">Unanswered</option><option value="yes">Yes</option><option value="no">No</option></select></div>';
}

/** Part I annual answers are independent of saving or selecting a property. */
export function rentalQuestionFields(): string {
  return [
    '<h3>Information returns for <span id="rw-e-year"></span></h3><div class="form-grid">',
    question('required', 'A · Did you make payments requiring Form 1099?'),
    question('filed', 'B · If yes, did you file or will you file the required forms?'),
    '</div><button id="rw-e-save-questions" type="button">Save A and B</button>',
    '<span role="status" id="rw-e-question-status"></span><div class="rw-error" role="alert" id="rw-e-question-error"></div>',
  ].join('');
}

/** A split address for the new edition must never replace the key used by depreciation. */
export function rentalIdentityFields(field: Field): string {
  const options = RENTAL_TYPES.map(([value, label]) => `<option value="${value}">${value} · ${label}</option>`).join('');
  return [
    '<div class="field"><label for="rw-e-type">1b · Property type</label><select id="rw-e-type">',
    '<option value="">Choose type</option>', options, '</select></div>',
    field('rw-e-description', 'Type 8 description'),
    question('qjv', '2 · Qualified joint venture (QJV) election?'), '</div>',
    '<p id="rw-e-qjv-note" hidden>Review each spouse’s share separately. This workpaper does not divide the property between spouses.</p>',
    '<details id="rw-e-address"><summary>1a · Street, unit, city, state and ZIP</summary>',
    '<p>Keep the full property address above for linked assets. Check that both addresses agree.</p><div class="form-grid">',
    field('rw-e-street', 'Street'), field('rw-e-unit', 'Unit'), field('rw-e-city', 'City'),
    field('rw-e-state', 'State'), field('rw-e-zip', 'ZIP code'),
    '</div></details><div class="form-grid">',
  ].join('');
}

function cell(key: string, label: string, column: string) {
  return `<td><input inputmode="decimal" style="width:100%;min-width:0" aria-label="${label} · ${column} ($)" id="rw-e-${key}-${column}"></td>`;
}

function row(line: string, name: string) {
  const label = line + ' · ' + name;
  const desc = line === '19' ? '<input id="rw-e-19-label" style="width:100%;min-width:0" aria-label="Other expense description" placeholder="Description">' : '';
  const shared = line === '13a' ? '<td>Rental share only</td>' : cell(line, label, 'shared');
  return `<tr id="rw-e-row-${line}"><th scope="row">${label}${desc}</th>${shared}${cell(line, label, 'direct')}</tr>`;
}

const earlier = rentalExpenseLines(RENTAL_SPLIT_YEAR - 1);
const current = rentalExpenseLines(RENTAL_SPLIT_YEAR);

/** The totals are independent controls. They never add to their constituent lines. */
export function rentalDetailFields(): string {
  const rows = current.map(([line, label]) => {
    const first = line === '13a' ? row('13', 'Other interest') : '';
    return first + row(line, label);
  });
  return [
    '<details id="rw-e-lines"><summary>Expense lines 5–19 · enter or review shared and rental-only costs</summary>',
    '<p>Use the full cost in Shared. Use Direct for costs entirely assigned to the rental. Enter each amount once.</p>',
    '<p>Shared line 12 must match the bank mortgage total. Shared lines 9 and 16 must match the combined total. Other shared costs and all direct expenses each have a separate total. Leave a total blank to use its lines.</p>',
    '<p>Check the mortgage recipient and Form 1098 before using line 12. Use other interest when appropriate.</p>',
    '<p id="rw-e-vehicle">On 13a enter only deductible vehicle interest for this rental. Exclude any personal amount used on Schedule 1-A.</p>',
    '<table class="wp-grid" style="table-layout:fixed;overflow-wrap:anywhere"><thead><tr><th>Expense</th><th>Shared ($)</th><th>Direct ($)</th></tr></thead>',
    '<tbody>', ...rows, '</tbody><tbody id="rw-e-extra"></tbody></table>',
    '<button id="rw-e-more" type="button">Add another line 19 item</button>',
    '<p>Use the depreciation field or the asset register for line 18.</p></details>',
    '<label><input type="checkbox" id="rw-e-split"> I checked the annual expense lines against the totals. Blank lines have no further cash expenses.</label>',
  ].join('');
}

/** Rehydrate only on a year or property switch. Typing elsewhere must not reset unsaved details. */
export const RENTAL_FIELDS_CLIENT = `
  function rwE(id) { return document.getElementById('rw-e-' + id); }
  function rwEChoice(flag) { return flag == null ? '' : flag ? 'yes' : 'no'; }
  function rwRentalQuestions(ws) {
    var questions = ws.individual.scheduleEQuestions || {};
    var required = rwE('required'), filed = rwE('filed'), status = rwE('question-status');
    if (!required) return;
    rwE('year').textContent = String(ws.taxYear);
    rwError('rw-e-question-error', '');
    required.value = rwEChoice(questions.required1099);
    filed.value = rwEChoice(questions.filed1099);
    required.onchange = function () {
      filed.disabled = required.value !== 'yes';
      if (filed.disabled) filed.value = '';
      status.textContent = '';
    };
    filed.onchange = function () { status.textContent = ''; };
    required.onchange();
    rwE('save-questions').onclick = function () {
      var body = { action:'rental-questions', required1099:required.value, filed1099:filed.value };
      status.textContent = '';
      rwPost('/api/return-workspace/action', body).then(function (data) {
        rwRefresh(data, 'rw-e-question-error');
        if (!data.error && required.value === body.required1099 && filed.value === body.filed1099) status.textContent = ' Saved';
      });
    };
  }
  function rwEExtra() {
    var root = rwE('extra');
    var index = root.children.length + 1;
    var id = '19-' + index;
    var row = rwE('row-19').cloneNode(true);
    row.id = 'rw-e-row-' + id;
    row.querySelectorAll('input').forEach(function (el) {
      el.id = el.id.replace('19', id);
      el.value = '';
    });
    root.appendChild(row);
    return id;
  }
  function rwELines(year) {
    return year === ${RENTAL_SPLIT_YEAR} ? ${JSON.stringify(current.map(([line]) => line))} : ${JSON.stringify(earlier.map(([line]) => line))};
  }
  function rwEItem(id, item) {
    var amounts = item || {};
    rwFillDollars('e-' + id + '-', { shared:amounts.sharedCents, direct:amounts.directCents });
    if (id.startsWith('19')) rwE(id + '-label').value = amounts.label || '';
  }
  function rwEItems(year, paper) {
    var items = Array.isArray(paper.items) ? paper.items.filter(Boolean) : [];
    var split = year === ${RENTAL_SPLIT_YEAR};
    rwE('row-13').hidden = split;
    rwE('row-13a').hidden = rwE('row-13b').hidden = rwE('vehicle').hidden = !split;
    rwE('extra').textContent = '';
    rwE('more').onclick = function () { rwE(rwEExtra() + '-label').focus(); };
    ['13', '13a', '13b'].forEach(function (line) { rwEItem(line); });
    rwELines(year).forEach(function (line) { rwEItem(line, items.find(function (item) { return item.line === line; })); });
    items.filter(function (item) { return item.line === '19'; }).slice(1).forEach(function (item) { rwEItem(rwEExtra(), item); });
    rwE('lines').open = items.length > 0;
    rwE('split').checked = !!paper.reviewed;
    function changed() { rwE('split').checked = false; }
    rwE('lines').oninput = changed;
    ['days', 'personal', 'mort', 'tax', 'exp', 'direct', 'rents', 'addr'].forEach(function (key) { rwE(key).oninput = changed; });
  }
  function rwERentalFields(year, paper) {
    var address = paper.address || {};
    rwE('year').textContent = String(year);
    rwE('type').value = paper.propertyType || '';
    rwE('description').value = paper.typeDescription || '';
    rwE('qjv').value = rwEChoice(paper.qjv);
    rwE('qjv').onchange = function () { rwE('qjv-note').hidden = rwE('qjv').value !== 'yes'; };
    rwE('qjv').onchange();
    rwE('address').hidden = year !== ${RENTAL_SPLIT_YEAR};
    rwE('address').open = !!paper.address;
    ['street','unit','city','state','zip'].forEach(function (id) { rwE(id).value = address[id] || ''; });
    rwEItems(year, paper);
  }
  function rwRentalPaper() {
    var year = Number(rwE('year').textContent);
    var keys = rwELines(year);
    for (var i = 1; i <= rwE('extra').children.length; i++) keys.push('19-' + i);
    var items = keys.map(function (id) {
      var line = id.split('-')[0];
      return { line:line, label:rwVal('rw-e-' + id + '-label'), direct:rwVal('rw-e-' + id + '-direct'),
        shared:rwVal('rw-e-' + id + '-shared') };
    }).filter(function (row) { return row.label || row.direct || row.shared; });
    return {
      year:year, propertyType:rwE('type').value, typeDescription:rwE('description').value, qjv:rwE('qjv').value,
      address:{ street:rwE('street').value, unit:rwE('unit').value, city:rwE('city').value, state:rwE('state').value, zip:rwE('zip').value },
      reviewed:rwE('split').checked, items:items
    };
  }
`;
