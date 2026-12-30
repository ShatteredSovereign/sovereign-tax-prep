/** Numbered Schedule E. Generate only the layout here. Dollar amounts use the normal verified box binding. */
import { RENTAL_TYPES, RENTAL_SPLIT_YEAR } from '../federal/rental-paper.ts';
import { E_TOTALS, ISSUER_COLUMNS, propertyLines } from '../workpapers/schedule-e-lines.ts';

/** Stack PY above current within each property to preserve the three printed columns. */
export const SCHEDULE_E_STYLES = `
.se-sheet{font-size:11px;line-height:1.35;overflow-wrap:anywhere}
.se-sheet .se-scroll{overflow-x:auto;margin:5px 0 8px}
.se-sheet .se-table{width:100%;min-width:32rem;border-collapse:collapse;table-layout:auto}
.se-sheet .se-table th,.se-sheet .se-table td{vertical-align:top;color:#111;background:white;white-space:normal;overflow-wrap:anywhere;font-size:11px;padding:3px;border:1px solid #84909f}
.se-sheet .se-table thead th,.se-sheet .se-table tfoot th{background:#f1f5f9}
.se-sheet .se-table th:first-child{width:15%;position:sticky;left:0;z-index:1;text-align:left}
.se-sheet .se-properties th:first-child{width:38%;min-width:9rem}
.se-sheet .se-table .irs-amt,.se-sheet .se-table .irs-py{min-width:5.6rem;min-height:1.25rem;padding:2px}
.se-sheet .se-table .irs-amt,.se-sheet .se-table .irs-py,.se-sheet .irs-line .irs-amt,.se-sheet .irs-line .irs-py{white-space:nowrap;overflow-wrap:normal}
.se-sheet .irs-line{grid-template-columns:2.1rem minmax(8rem,1fr) minmax(5.6rem,max-content) minmax(6.6rem,max-content)}
.irs-sheet.gov-nopy .se-sheet .irs-line{grid-template-columns:2.1rem minmax(8rem,1fr) minmax(6.6rem,max-content)}
.se-sheet .se-table .irs-amt:hover{outline:1px solid #1d4ed8}
.se-sheet .se-page{border-top:2px solid #111;margin:14px 0 4px;padding-top:3px;font-weight:700;text-align:right}
.se-sheet p{margin:4px 0;color:#1e293b}
.se-sheet .se-check{padding:5px 7px;background:#fff7df;border-left:2px solid #b45309;color:#713f12}
.se-sheet .se-tools{display:flex;flex-wrap:wrap;gap:5px;padding:6px 0}
.se-sheet .se-tools button{background:#eef4ff;border:1px solid #5f708c;color:#142d57;padding:4px 7px;font-size:11px;cursor:pointer}
@media print{.se-sheet .se-page{break-before:page}.se-sheet .se-tools{display:none}.se-sheet .se-scroll{overflow:visible}}
`;

/** Frame persists between paints. Only the freshly calculated detail is replaced. */
export function scheduleEFrame() {
  return '<div id="gf-schedule-e" class="se-sheet" data-full-form="schE"></div>';
}

const FRAME = `
  function gfScheduleE() {
    var host = document.getElementById('gf-schedule-e');
    if (!host) return;
    host.replaceChildren();
    var data = gfState.data;
    if (!data || (data.returnForm && data.returnForm !== '1040')) return;
    var e = data.scheduleE || {};
    var year = data.taxYear || (data.returnFace && data.returnFace.taxYear);
    var split = year === ${RENTAL_SPLIT_YEAR};
    var definitions = ${JSON.stringify(E_TOTALS)};
    var categories = new Map(${JSON.stringify(RENTAL_TYPES)});
    var propertyLines = split ? ${JSON.stringify(propertyLines(RENTAL_SPLIT_YEAR))} : ${JSON.stringify(propertyLines(RENTAL_SPLIT_YEAR - 1))};
    var columns = ${JSON.stringify(ISSUER_COLUMNS)};
    function amount(line) {
      var key = 'schE:' + esc(line);
      return '<span class="irs-py py-col" data-py="' + key + '"></span><span class="irs-amt" data-box="' + key + '"></span>';
    }
    function totals(rows) {
      return '<div class="se-scroll">' + rows.map(function (row) {
        var emph = ['26','32','37','39','41'].includes(row[0]) ? ' emph' : '';
        return '<div class="irs-line' + emph + '" data-box-row="schE:' + esc(row[0]) + '"><span class="ln">' +
          esc(row[0]) + '</span><span class="lbl">' + esc(row[1]) + '</span>' + amount(row[0]) + '</div>';
      }).join('') + '</div>';
    }
    function table(label, heads, rows, property) {
      return '<div class="se-scroll" tabindex="0" role="region" aria-label="' + esc(label) + '">' +
        '<table class="se-table' + (property ? ' se-properties' : '') + '"><thead><tr>' +
        heads.map(function (head) { return '<th scope="col">' + esc(head) + '</th>'; }).join('') +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    }
    function lineRow(label, cells) {
      return '<tr><th scope="row">' + esc(label) + '</th>' +
        cells.map(function (cell) { return '<td>' + cell + '</td>'; }).join('') + '</tr>';
    }
    function field(value) { return value == null || value === '' ? 'Review' : esc(value); }
    function answer(value) { return value === true ? 'Yes' : value === false ? 'No' : 'Review'; }
    function section(label) { return '<div class="irs-sec">' + esc(label) + '</div>'; }
    function page(number) { return '<div class="se-page">Schedule E · ' + esc(year) + ' · Page ' + number + '</div>'; }
    function check(message) { return '<p class="se-check">' + esc(message) + '</p>'; }
    function groups(rows, size, render) {
      var html = '';
      for (var i = 0; i < Math.max(1, rows.length); i += size) {
        var slots = Array.from({length:size}, function (_, j) { return rows[i + j]; });
        html += render(slots, i);
      }
      return html;
    }
`;

const RENTALS = `
    function address(p) {
      var name = field(p.name);
      if (!split || !p.address) return name;
      var a = p.address;
      return name + '<br>Street ' + field(a.street) + '<br>Unit ' + esc(a.unit || '—') +
        '<br>City ' + field(a.city) + '<br>State ' + field(a.state) + '<br>ZIP ' + field(a.zip);
    }
    function propertyType(p) {
      if (!categories.has(p.type)) return 'Review';
      return esc(p.type) + ' · ' + esc(categories.get(p.type)) + (p.type === '8' ? ' · ' + field(p.description) : '');
    }
    function propertyNotes(p, i) {
      if (!p) return '';
      var title = 'ABC'[i] + ' · ';
      var other = p.items.map(function (item) {
        return '<p><strong>' + title + '19</strong> ' + esc(item.label) + ' · ' + esc(gfMoney(item.amountCents)) + '</p>';
      }).join('');
      var issues = p.issues.slice();
      if (p.pending) issues.push('Confirm participation for this year.');
      return other + (issues.length ? check(title + issues.join(' ')) : '');
    }
    function propertySheet(slots, start) {
      function cells(display) { return slots.map(function (p, i) { return p ? display(p, i) : ''; }); }
      var rows = lineRow('1a · Property address', cells(address)) + lineRow('1b · Type', cells(propertyType)) +
        lineRow('2 · Fair rental days', cells(function (p) { return field(p.rentalDays); })) +
        lineRow('2 · Personal use days', cells(function (p) { return field(p.personalDays); })) +
        lineRow('2 · Qualified joint venture', cells(function (p) { return answer(p.qjv); }));
      propertyLines.forEach(function (row) {
        rows += lineRow(row[0] + ' · ' + row[1], cells(function (_, i) {
          return amount(row[0] + '-P' + (start + i + 1));
        }));
      });
      var label = start ? 'Part I · Continuation ' + (start / 3) : 'Part I · Rental real estate and royalties';
      return section(label) + table(label, ['Property','A','B','C'], rows, true) + slots.map(propertyNotes).join('');
    }
    function rentals() {
      var b = e.required === false ? 'Not applicable' : e.required === true ? answer(e.filed) : 'Review A first';
      return '<p><b>A</b> · Payments requiring Form 1099 for ' + esc(year) + '? <b>' + answer(e.required) +
        '</b></p><p><b>B</b> · If required, have you filed or will you file the forms? <b>' + b + '</b></p>' +
        groups(e.properties || [], 3, propertySheet) +
        '<p>Royalty income and depletion are unsupported. Check at-risk limits on Form 6198 before relying on losses. Line 22 can include prior losses allowed this year.</p>' +
        totals(definitions.property) + (split ? page(2) : '') + totals(definitions.rental);
    }
`;

const ISSUERS = `
    function identity(item, trust) {
      var name = esc(item.name) + (item.rental ? ' · Rental' : ' · Ordinary');
      var ein = item.masked ? '••-•••' + esc(item.masked.slice(-4)) : 'Review';
      if (trust) return [name, ein];
      var corp = item.entityType === '1120-S';
      return [name, corp ? 'S' : 'P', corp ? '—' : 'Review', ein, corp ? item.basis ? 'Required' : 'Review' : '—', 'Review'];
    }
    function issuerPart(trust) {
      var number = trust ? '33' : '28', total = trust ? '34' : '29';
      var lines = trust ? columns.trust : columns.business;
      var group = trust ? e.trusts : e.businesses;
      var title = trust ? 'Part III · Estates and trusts' : 'Part II · Partnerships and S corporations';
      var heads = trust ? [number, '(a) Name','(b) EIN'] :
        [number,'(a) Name','(b) P or S','(c) Foreign partnership','(d) EIN','(e) Basis computation','(f) Amount not at risk'];
      var amounts = [number].concat(lines.map(function (pair) { return '(' + pair[0] + ') ' + pair[1]; }));
      function sumRow(income) {
        var label = total + (income ? 'a' : 'b');
        return lineRow(label, lines.map(function (pair) {
          return ['h','k','d','f'].includes(pair[0]) === income ? amount(label + '-' + pair[0]) : '';
        }));
      }
      var html = section(title);
      if (!trust) html += '<p><b>27</b> · Prior basis or at-risk losses, prior passive losses outside Form 8582 or unreimbursed partnership expenses? <b>Review</b></p>';
      var rows = group || [];
      html += groups(rows, trust ? 2 : 4, function (slots, start) {
        var names = '', values = '';
        slots.forEach(function (row, i) {
          names += lineRow('ABCD'[i], row ? identity(row, trust) : Array(heads.length - 1).fill(''));
          values += lineRow('ABCD'[i], lines.map(function (pair) {
            return row ? amount(number + pair[0] + '-' + row.suffix) : '';
          }));
        });
        if (start + slots.length >= rows.length) values += sumRow(true) + sumRow(false);
        return (start ? section(title + ' · Continued') : '') +
          table(title + ' identification', heads, names) + table(title + ' amounts', amounts, values);
      });
      if (!trust) html += '<p>Check foreign status, S corporation basis and Form 6198 separately. Prior adjustments outside Form 8582, partner expenses and K-1 section 179 deductions are unsupported.</p>';
      return html + totals(trust ? definitions.trust : definitions.business);
    }
`;

/** Repaint from the active client on every load. No taxpayer identifiers are used as element keys. */
export const SCHEDULE_E_CLIENT = FRAME + RENTALS + ISSUERS + `
    function finish() {
      var bridge = e.unattributed ? check('Line 41 includes ' + gfMoney(e.unattributed) +
        ' of released prior losses awaiting a property or K-1 assignment. Review Form 8582.') : '';
      if (e.mismatch) bridge += check('Line 41 does not reconcile to the activity rows. Check the asset links and loss allocations.');
      return section('Part IV · REMIC residual interests') +
        '<p><b>38a</b> · Name · Unsupported &nbsp; <b>38b</b> · EIN · Unsupported</p>' + totals(definitions.remic) +
        (split ? page(3) : '') + section('Part V · Summary') + bridge + totals(definitions.summary) +
        '<p>Line 41 includes only supported entries. Review any REMIC, Form 4835 and special reconciliation items separately.</p>';
    }
    var controls = '<div class="se-tools"><button type="button" data-se-paper="wp-sche">Property workpaper</button>' +
      '<button type="button" data-se-paper="wp-k1">Received K-1s</button>' +
      '<button type="button" data-se-paper="wp-8582">Form 8582 losses</button></div>';
    if (!data.scheduleE) controls += check('Amounts are unavailable. Review the return and saved source entries.');
    host.innerHTML = controls + rentals() + (split ? '' : page(2)) + issuerPart(false) + issuerPart(true) + finish();
    host.querySelectorAll('[data-se-paper]').forEach(function (button) {
      button.addEventListener('click', function () { gfShowForm(button.dataset.sePaper); });
    });
    gfBindAmountBoxes(host);
  }
`;
