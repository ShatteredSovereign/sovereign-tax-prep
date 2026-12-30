/** Schedule A annual dollar workpaper. Only the annual input is persisted. */
import { ITEMIZED_FIELDS } from '../return-workspace/itemized-edits.ts';

type DollarField = (id: string, label: string) => string;

/** Bound the workpaper to qualifying amounts that can be allocated directly to the form. */
export function itemizedPapers(dollarField: DollarField): string {
  const entries = ITEMIZED_FIELDS.map(([key, label]) => dollarField('rw-scha-' + key, label));
  return [
    '<article class="support-sheet" data-form-sheet="wp-scha" style="display:none">',
    '<h2>Schedule A · Itemized deductions</h2>',
    '<p class="rw-help">Enter personal amounts for this tax year only. Leave missing amounts blank. Enter zero only if confirmed. Blank amounts are excluded from the estimate.</p>',
    '<p class="rw-help">Include income taxes withheld once. Exclude business and rental expenses and reimbursed medical expenses. Apply mortgage debt and gift limits before entry.</p>',
    '<div class="form-grid">', ...entries, '</div>',
    '<p class="rw-help">Review sales tax elections, other taxes, foreign income exclusions, noncash gifts, carryovers and mandatory itemization separately. These entries assume no SALT income addbacks.</p>',
    '<p class="rw-review" id="rw-scha-draft" hidden>Draft 2026. Review charitable gifts separately. The workpaper excludes 2026 gifts and the nonitemizer deduction on Form 1040 line 12f.</p>',
    '<button type="button" class="btn-accent" id="rw-save-scha">Save Schedule A</button>',
    '<div id="rw-scha-error" class="rw-error" role="alert"></div>',
    '<p id="rw-scha-summary" role="status"></p>',
    '</article>',
  ].join('');
}

/** Reopen the selected year's saved source dollars without borrowing another return's entries. */
export const ITEMIZED_CLIENT = `
  var rwItemizedKeys = ${JSON.stringify(ITEMIZED_FIELDS.map(([key]) => key))};
  function rwLoadItemized(ws) {
    var data = ws.individual.scheduleA || {};
    rwItemizedKeys.forEach(function (key) {
      var el = document.getElementById('rw-scha-' + key);
      if (!el) return;
      el.value = rwContractDollars(data[key + 'Cents']);
      el.disabled = ws.taxYear === 2026 && key === 'eligibleCashGifts';
    });
    var warning = document.getElementById('rw-scha-draft');
    if (warning) warning.hidden = ws.taxYear !== 2026;
    rwError('rw-scha-summary', '');
  }
  function rwItemizedSummary(review) {
    if (!review) return rwError('rw-scha-summary', '');
    var d = review.itemizedDetails;
    var choice = 'Standard deduction ' + gfMoney(review.standardDeductionCents);
    if (!d) return rwError('rw-scha-summary', 'No itemized amounts entered. ' + choice + '.');
    var summary = ['Saved estimate', 'Medical floor ' + gfMoney(d.medicalFloorCents),
      'SALT modified AGI ' + gfMoney(d.saltMagiCents), 'SALT limit ' + gfMoney(d.saltCapCents),
      'High-income reduction ' + gfMoney(d.limitationCents), 'Itemized ' + gfMoney(d.totalCents),
      choice, 'Using ' + review.deductionUsed + ' deduction'];
    rwError('rw-scha-summary', summary.join(' · '));
  }
  function rwSaveItemized() {
    var data = {action: 'schedule-a'};
    rwItemizedKeys.forEach(function (key) { data[key] = rwVal('rw-scha-' + key); });
    rwPost('/api/return-workspace/action', data).then(function (saved) {
      rwRefresh(saved, 'rw-scha-error');
      if (saved.error) return;
      rwLoadItemized(saved.workspace);
      rwItemizedSummary(saved.result);
    });
  }
`;
