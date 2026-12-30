/** Annual deduction workpaper embedded beside Schedule 1 lines 16 and 17. */
function money(key: string, label: string): string {
  return '<div class="field"><label for="rw-se-' + key + '">' + label + ' ($)</label><input id="rw-se-' +
    key + '" inputmode="decimal" data-se-money="' + key + '"></div>';
}

function source(key: string, label: string): string {
  return '<div class="field"><label for="rw-se-' + key + 'Source">' + label + '</label><select id="rw-se-' +
    key + 'Source"><option value="">Choose a source</option></select></div>';
}

/** Keep the line numbers visible while reviewing the supporting worksheets and eligibility. */
export function schedule1Workpaper(): string {
  return [
    '<details id="rw-se-paper" class="rw-group"><summary>Review lines 16 and 17 · Self-employed deductions <span id="rw-se-year"></span></summary>',
    '<p>Enter final amounts from the selected year’s worksheets. Save both lines together. Blank and pending deductions are excluded. Enter 0 only for a confirmed zero.</p>',
    '<h3>16 · Self-employed retirement plan</h3><div class="form-grid">',
    source('plan', 'Sole proprietorship or partnership'),
    money('planLimit', 'Deduction limit from the completed plan worksheet'),
    money('retirement', 'Allowable deduction for this owner'), '</div>',
    '<label><input type="checkbox" id="rw-se-planReviewed"> I checked eligibility, earnings and plan limits using the applicable retirement worksheet.</label>',
    '<h3>17 · Self-employed health insurance</h3><div class="form-grid">',
    source('health', 'Business that established the insurance plan'),
    money('eligiblePremiums', 'Form 7206 line 3 · Eligible premiums'),
    money('earnedLimit', 'Line 13 · Earned income limit after adjustments'),
    money('health', 'Line 14 · Allowable deduction'), '</div>',
    '<p>Use line 13 after the applicable self-employment tax and retirement adjustments. For a shareholder use Form 7206 line 11 from the actual W-2 Box 5. Premiums are never imported from a company or Schedule A.</p>',
    '<label><input type="checkbox" id="rw-se-healthReviewed"> I verified Form 7206 eligibility, excluded months eligible for subsidized coverage and excluded this deduction from Schedule A.</label>',
    '<p id="rw-se-shareholder" hidden><label><input type="checkbox" id="rw-se-wagesReviewed"> I verified more than 2% ownership, corporate payment or reimbursement and inclusion in W-2 Box 1.</label></p>',
    '<p>One income source per line. Check other businesses, foreign income adjustments and premium tax credit coordination separately. The estimate reduces combined positive QBI by both deductions. Review business allocations and any QBI loss carryforward separately.</p>',
    '<button type="button" id="rw-save-se" class="btn-accent">Save lines 16 and 17</button>',
    '<div id="rw-se-error" class="rw-error" role="alert"></div></details>',
    '<div id="rw-se-summary" class="rw-review" role="status"></div>',
  ].join('');
}

/** Bind once. Revalidate the saved source after annual income or wage corrections. */
export const SELF_EMPLOYED_CLIENT = `
  function rwSeField(key) { return document.getElementById('rw-se-' + key); }
  function rwSeOptions(key, rows, value) {
    var select = rwSeField(key + 'Source');
    select.replaceChildren(new Option('Choose a source', ''), new Option('Pending evidence', 'pending'));
    rows.forEach(function (row) {
      if (key === 'plan' && row.shareholder) return;
      var amount = row.earned == null ? 'Evidence needed' : gfMoney(row.earned);
      select.add(new Option(row.label + ' · ' + amount, row.key));
    });
    select.value = value || '';
    if (select.selectedIndex < 0) select.value = 'pending';
  }
  function rwSeConfirm(rows) {
    var source = rwSeField('healthSource');
    var wages = rwSeField('wagesReviewed');
    function refresh() {
      var shareholder = rows.some(function (r) { return r.key === source.value && r.shareholder; });
      rwSeField('shareholder').hidden = !shareholder;
      if (!shareholder) wages.checked = false;
    }
    function clearHealth() { rwSeField('healthReviewed').checked = false; }
    function clearPlan() { rwSeField('planReviewed').checked = false; clearHealth(); }
    refresh();
    source.onchange = function () { wages.checked = false; clearHealth(); refresh(); };
    rwSeField('planSource').onchange = clearPlan;
    ['retirement','planLimit'].forEach(function (key) { rwSeField(key).oninput = clearPlan; });
    ['eligiblePremiums','earnedLimit','health'].forEach(function (key) { rwSeField(key).oninput = clearHealth; });
  }
  function rwPaintSelfEmployed(ws, force) {
    var sheet = rwSeField('paper');
    if (!sheet || ws.form !== '1040') return;
    var paper = ws.individual.selfEmployed || {};
    var review = ws.individualSummary && ws.individualSummary.selfEmployedReview;
    var rows = review ? review.available : [];
    sheet.dataset.ready = review ? 'yes' : 'no';
    var save = document.getElementById('rw-save-se');
    if (save) save.disabled = !review;
    var changed = sheet.dataset.context !== rwOpenFile;
    var state = JSON.stringify([paper, rows]);
    var notes = review ? review.issues.join(' ') : 'Resolve the incomplete return to check these deductions.';
    rwSeField('summary').textContent = notes ? notes + ' Review the excluded amounts.' : '';
    if (!force && !changed && sheet.dataset.saved === state) return;
    if (changed) sheet.open = false;
    sheet.dataset.context = rwOpenFile;
    sheet.dataset.saved = state;
    sheet.dataset.year = String(ws.taxYear);
    rwSeField('year').textContent = String(ws.taxYear);
    document.querySelectorAll('[data-se-money]').forEach(function (field) {
      field.value = rwContractDollars(paper[field.dataset.seMoney]);
    });
    rwSeOptions('plan', rows, paper.planSource);
    rwSeOptions('health', rows, paper.healthSource);
    ['planReviewed','healthReviewed','wagesReviewed'].forEach(function (key) { rwSeField(key).checked = !!paper[key]; });
    rwSeConfirm(rows);
    rwError('rw-se-error', '');
  }
  function rwSaveSelfEmployed() {
    var data = { action: 'self-employed', year: Number(rwSeField('paper').dataset.year) };
    ['planReviewed','healthReviewed','wagesReviewed'].forEach(function (key) { data[key] = rwSeField(key).checked; });
    ['planSource','healthSource'].forEach(function (key) { data[key] = rwSeField(key).value; });
    document.querySelectorAll('[data-se-money]').forEach(function (field) { data[field.dataset.seMoney] = field.value; });
    var button = document.getElementById('rw-save-se');
    if (button.disabled) return;
    button.disabled = true;
    return rwPost('/api/return-workspace/action', data).then(function (saved) {
      rwRefresh(saved, 'rw-se-error');
      if (!saved.workspace) return;
      rwPaintSelfEmployed(saved.workspace, true);
      if (!rwSeField('summary').textContent) rwSeField('summary').textContent = 'Schedule 1 workpaper saved for ' + data.year + '.';
    }).finally(function () { button.disabled = rwSeField('paper').dataset.ready !== 'yes'; });
  }
`;
