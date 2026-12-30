/** Individual portion of Form 8960. */
import { NIIT_ENTRIES } from '../federal/investment-adjustments.ts';

export const INVESTMENT_TAX_SECTIONS = [
  { title: 'Part I — Investment income', rows: [
    ['1', 'Taxable interest'], ['2', 'Ordinary dividends'], ['3', 'Annuities'],
    ['4a', 'Business, rental, farm and other income or loss from Schedules C, E and F'],
    ['4b', 'Adjustment for noninvestment business activity'], ['4c', 'Combine lines 4a and 4b'],
    ['5a', 'Net gain or loss from dispositions'], ['5b', 'Adjust for gains and losses outside this tax'],
    ['5c', 'Partnership interest or S corporation stock adjustment'], ['5d', 'Combine lines 5a through 5c'],
    ['6', 'Foreign corporation adjustments'], ['7', 'Other modifications to investment income'],
    ['8', 'Total investment income'],
  ] },
  { title: 'Part II — Investment expenses and modifications', rows: [
    ['9a', 'Investment interest expense'], ['9b', 'State, local and foreign income tax'],
    ['9c', 'Other investment expenses'], ['9d', 'Add lines 9a through 9c'],
    ['10', 'Additional modifications'], ['11', 'Total deductions and modifications'],
  ] },
  { title: 'Part III — Tax computation for individuals', rows: [
    ['12', 'Line 8 less line 11, at least zero'], ['13', 'Modified adjusted gross income'],
    ['14', 'Threshold for filing status'], ['15', 'Line 13 less line 14, at least zero'],
    ['16', 'Smaller of lines 12 and 15'], ['17', 'Net investment income tax at 3.8%'],
  ] },
] as const;

/** Signed additions change the investment tax worksheet only. */
export function renderInvestmentAdjustments(): string {
  const fields = NIIT_ENTRIES.map(([key, name]) =>
    '<div class="field"><label for="rw-niit-' + key + '">' + key + ' · ' + name +
    '</label><input id="rw-niit-' + key + '" data-niit-line="' + key + '" inputmode="decimal"></div>');
  return [
    '<details class="support-sheet" data-form-sheet="f8960" style="display:none"><summary>Review investment income and expenses</summary>',
    '<p>Line 4b already excludes Schedule C and F income or loss and active K-1 ordinary amounts. Enter only additional adjustments. Add back any amounts that belong in investment income.</p>',
    '<p>Review rents, business sales on line 5b and investment expenses. Exclude gains with negative amounts and losses with positive amounts. Enter only the change to AGI on line 13. Blank entries count as zero for this year.</p>',
    '<div class="form-grid">', ...fields, '</div>',
    '<button type="button" class="btn-sm" id="rw-save-niit">Save Form 8960 adjustments</button>',
    '<div class="rw-error" id="rw-niit-error" role="status"></div></details>',
  ].join('');
}
