/** Schedule D amounts are entered from the completed annual tax worksheets. */
export function renderSpecialGains(): string {
  return [
    '<details class="support-sheet" data-form-sheet="schD" style="display:none"><summary>Review lines 18 and 19</summary>',
    '<p>When both lines 15 and 16 are gains, enter the results of the two worksheets. Enter zero only if reviewed. Leave unknown amounts blank.</p>',
    '<p>These gains are already included in line 16. If either amount is positive or you file Form 4952, review the Schedule D Tax Worksheet separately. Form 1040 does not apply special rates.</p>',
    '<div class="form-grid">',
    '<div class="field"><label for="rw-rate-28">18 · 28% rate gain ($)</label>',
    '<input inputmode="decimal" id="rw-rate-28"></div>',
    '<div class="field"><label for="rw-rate-1250">19 · Unrecaptured section 1250 gain ($)</label>',
    '<input inputmode="decimal" id="rw-rate-1250"></div></div>',
    '<p>Record Form 4952 filing on the brokerage workpaper.</p>',
    '<button type="button" class="btn-sm" id="rw-save-rates">Save worksheet results</button>',
    '<div class="rw-error" role="status" id="rw-rates-result"></div></details>',
  ].join('');
}

/** Keep the unreviewed state distinct from confirmed zero across saves and client switches. */
export const SPECIAL_GAINS_CLIENT = `
  function rwRateFields(ws) {
    var rates = ws.individual.specialGains || {};
    function show(id, value) {
      var field = document.getElementById(id);
      if (field) field.value = value == null ? '' : rwContractDollars(value);
    }
    show('rw-rate-28', rates.gain28Cents);
    show('rw-rate-1250', rates.unrecapturedCents);
    rwError('rw-rates-result', '');
  }
  function rwSaveRates() {
    var button = document.getElementById('rw-save-rates');
    if (button.disabled) return;
    button.disabled = true;
    var entry = { action:'capital-review', gain28:rwVal('rw-rate-28'), unrecaptured:rwVal('rw-rate-1250') };
    rwPost('/api/return-workspace/action', entry).then(function (data) {
      rwRefresh(data, 'rw-rates-result');
      if (data.workspace) {
        rwRateFields(data.workspace);
        rwError('rw-rates-result', 'Saved Schedule D worksheet results for ' + data.workspace.taxYear + '.');
      }
    }).finally(function () { button.disabled = false; });
  }
`;
