/**
 * Official IRS numbered-line catalogs for Forms 7203, 4562, 4797, 8582, 6781, and 8949.
 */
import { catalogFromText, type IrsCatalogLine } from './irs-form-lines.ts';
import { FORM_4797_DRAFT_YEAR, MOVED_4797_LINES } from '../federal/form-4797.ts';
export { FORM_4797_DRAFT_YEAR };

/** Form 7203 (Rev. December 2022). There is no line 10d. */
const FORM_7203_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1|Stock basis at the beginning of the corporation’s tax year\n2|Basis from capital contributions or additional stock acquired\n3a|Ordinary business income (enter losses in Part III)\n3b|Net rental real estate income (enter losses in Part III)\n3c|Other net rental income (enter losses in Part III)\n3d|Interest income\n3e|Ordinary dividends\n3f|Royalties\n3g|Net capital gains (enter losses in Part III)\n3h|Net section 1231 gain (enter losses in Part III)\n3i|Other income (enter losses in Part III)\n3j|Excess depletion adjustment\n3k|Tax-exempt income\n3l|Recapture of business credits\n3m|Other items that increase stock basis\n4|Add lines 3a through 3m\n5|Stock basis before distributions. Add lines 1, 2, and 4\n6|Distributions (excluding dividend distributions)\n7|Stock basis after distributions. Subtract line 6 from line 5\n8a|Nondeductible expenses\n8b|Depletion for oil and gas\n8c|Business credits (sections 50(c)(1) and (5))\n9|Add lines 8a through 8c\n10|Stock basis before loss and deduction items. Subtract line 9 from line 7\n11|Allowable loss and deduction items. Enter the amount from line 47, column (c)\n12|Debt basis restoration\n13|Other items that decrease stock basis\n14|Add lines 11, 12, and 13\n15|Stock basis at the end of the corporation’s tax year\n16|Loan balance at the beginning of the corporation’s tax year');
const FORM_7203_LINES_B: readonly IrsCatalogLine[] = catalogFromText('17|Additional loans\n18|Loan balance before repayment. Add lines 16 and 17\n19|Principal portion of debt repayment\n20|Loan balance at the end of the corporation’s tax year\n21|Debt basis at the beginning of the corporation’s tax year\n22|Enter the amount, if any, from line 17\n23|Debt basis restoration\n24|Debt basis before repayment. Add lines 21, 22, and 23\n25|Divide line 24 by line 18\n26|Nontaxable debt repayment. Multiply line 25 by line 19\n27|Debt basis before nondeductible expenses and losses\n28|Nondeductible expenses and oil and gas depletion in excess of stock basis\n29|Debt basis before losses and deductions\n30|Allowable losses in excess of stock basis. Enter line 47, column (d)\n31|Debt basis at the end of the corporation’s tax year\n32|Repayment. Enter the amount from line 19\n33|Nontaxable repayments. Enter the amount from line 26\n34|Reportable gain. Subtract line 33 from line 32\n35|Ordinary business loss\n36|Net rental real estate loss\n37|Other net rental loss\n38|Net capital loss\n39|Net section 1231 loss\n40|Other loss\n41|Section 179 deductions\n42|Charitable contributions\n43|Investment interest expense\n44|Section 59(e)(2) expenditures\n45|Other deductions\n46|Foreign taxes paid or accrued\n47|Total loss. Add lines 35 through 46');
export const FORM_7203_LINES: readonly IrsCatalogLine[] = [...FORM_7203_LINES_A, ...FORM_7203_LINES_B];

/** Form 4562 (2025). */
const FORM_4562_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1|Maximum amount\n2|Total cost of section 179 property placed in service\n3|Threshold cost of section 179 property before reduction in limitation\n4|Reduction in limitation. Subtract line 3 from line 2\n5|Dollar limitation for tax year\n6|Section 179 property — elected cost\n7|Listed property. Enter the amount from line 29\n8|Total elected cost of section 179 property\n9|Tentative deduction. Smaller of line 5 or line 8\n10|Carryover of disallowed deduction from the prior year\n11|Business income limitation\n12|Section 179 expense deduction\n13|Carryover of disallowed deduction to next year\n14|Special depreciation allowance for qualified property\n15|Property subject to section 168(f)(1) election\n16|Other depreciation (including ACRS)\n17|MACRS deductions for assets placed in service in tax years beginning before this year\n19a|3-year property\n19b|5-year property');
const FORM_4562_LINES_B: readonly IrsCatalogLine[] = catalogFromText('19c|7-year property\n19d|10-year property\n19e|15-year property\n19f|20-year property\n19g|25-year property\n19h|50-year property\n19i|Residential rental property\n19j|Nonresidential real property\n20a|ADS class life\n20b|ADS 12-year\n20c|ADS 30-year\n20d|ADS 40-year\n20e|ADS 50-year\n21|Listed property. Enter amount from line 28\n22|Total depreciation. Partnerships and S corporations exclude line 12\n23a|Section 263A interest costs capitalized\n23b|Section 263A costs capitalized other than interest\n42|Amortization of costs that begins during this tax year\n43|Amortization of costs that began before this tax year\n44|Total amortization. Add column (f)');
export const FORM_4562_LINES: readonly IrsCatalogLine[] = [...FORM_4562_LINES_A, ...FORM_4562_LINES_B];

const EARLIER_FORM = 2024;
const EARLIER_4562 = FORM_4562_LINES
  .filter(([line]) => !['19j', '20e', '23b'].includes(line))
  .map((row): IrsCatalogLine => {
    if (row[0] === '19h') return ['19h', 'Residential rental property'];
    if (row[0] === '19i') return ['19i', 'Nonresidential real property'];
    if (row[0] === '23a') return ['23', 'Section 263A costs capitalized'];
    return row;
  });

/** The 2024 form predates the 50-year class and the split of line 23. */
export function form4562Lines(year: number): readonly IrsCatalogLine[] {
  return year === EARLIER_FORM ? EARLIER_4562 : FORM_4562_LINES;
}

/** Form 4797 (2025). */
const FORM_4797_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1a|Gross proceeds from sales reported on Form 1099-B or 1099-S\n1b|Gain from partial dispositions of MACRS assets\n1c|Loss from partial dispositions of MACRS assets\n2|Sales or exchanges of property used in a trade or business held more than 1 year\n3|Gain, if any, from Form 4684, line 39\n4|Section 1231 gain from installment sales from Form 6252\n5|Section 1231 gain or (loss) from like-kind exchanges from Form 8824\n6|Gain, if any, from line 32, from other than casualty or theft\n7|Combine lines 2 through 6\n8|Nonrecaptured net section 1231 losses from prior years\n9|Subtract line 8 from line 7\n10|Ordinary gains and losses not included on lines 11 through 16\n11|Loss, if any, from line 7\n12|Gain, if any, from line 7 or amount from line 8\n13|Gain, if any, from line 31\n14|Net gain or (loss) from Form 4684\n15|Ordinary gain from installment sales from Form 6252');
const FORM_4797_LINES_B: readonly IrsCatalogLine[] = catalogFromText('16|Ordinary gain or (loss) from like-kind exchanges from Form 8824\n17|Combine lines 10 through 16\n18a|Form 4684 loss included on line 11\n18b|Redetermined gain or (loss). Enter on Schedule 1, line 4\n20|Gross sales price\n21|Cost or other basis plus expense of sale\n22|Depreciation allowed or allowable\n23|Adjusted basis. Subtract line 22 from line 21\n24|Total gain. Subtract line 23 from line 20\n25a|Depreciation allowed or allowable from line 22\n25b|Smaller of line 24 or 25a\n30|Total gains for all properties\n31|Section 1245 / 1250 recapture. Enter on line 13\n32|Subtract line 31 from line 30. Enter on line 6\n33|Section 179 expense deduction or depreciation allowable in prior years\n34|Recomputed depreciation\n35|Recapture amount. Subtract line 34 from line 33');
const FORM_4797_LINES: readonly IrsCatalogLine[] = [...FORM_4797_LINES_A, ...FORM_4797_LINES_B];

const REVISED_4797 = new Map<string, string>([
  ['6', 'Gain from line 34, other than casualty or theft'],
  ['7', 'Section 1231 livestock gain or loss'], ['8', 'Combine lines 2 through 7'],
  ['10', 'Subtract line 9 from line 8. Enter zero if negative'],
  ['11', 'Ordinary gains and losses outside lines 12 through 17, including property held one year or less'],
  ['12', 'Loss from line 8'], ['13', 'Gain from line 8 or amount from line 9'], ['14', 'Gain from line 33'],
  ['18', 'Ordinary livestock gain or loss'], ['19', 'Combine lines 11 through 18'],
  ['20a', 'Form 4684 loss included on line 12'], ['25', 'Adjusted basis. Subtract line 24 from line 23'],
  ['26', 'Total gain. Subtract line 25 from line 22'], ['27a', 'Depreciation allowed or allowable from line 24'],
  ['27b', 'Smaller of line 26 or 27a'], ['33', 'Section 1245 / 1250 recapture. Enter on line 14'],
  ['34', 'Subtract line 33 from line 32. Enter on line 6'], ['37', 'Recapture. Subtract line 36 from line 35'],
]);

function equipmentLabel(line: string, prior: string | null) {
  return REVISED_4797.get(line) ?? FORM_4797_LINES.find(([key]) => key === prior)?.[1] ?? '';
}

/** The 2026 draft adds livestock lines. Preserve the wording of unaffected equipment lines. */
export function form4797Lines(year: number): readonly IrsCatalogLine[] {
  if (year !== FORM_4797_DRAFT_YEAR) return FORM_4797_LINES;
  const rows: IrsCatalogLine[] = [];
  for (const [line, label] of FORM_4797_LINES) {
    if (line === '7') break;
    rows.push([line, REVISED_4797.get(line) ?? label]);
  }
  for (const [line, prior] of MOVED_4797_LINES) {
    rows.push([line, equipmentLabel(line, prior)]);
  }
  return rows;
}

/** Form 8582. */
const FORM_8582_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1a|Active participation rental activities with net income\n1b|Active participation rental activities with net loss\n1c|Prior losses with active participation in both years\n1d|Combine lines 1a, 1b, and 1c\n2a|Other passive activities with net income\n2b|Other passive activities with net loss\n2c|Prior years’ unallowed losses\n2d|Combine lines 2a, 2b, and 2c');
const FORM_8582_LINES_B: readonly IrsCatalogLine[] = catalogFromText('3|Combine lines 1d and 2d\n4|Smaller of the loss on line 1d or the loss on line 3\n5|Phaseout maximum ($150,000 or $75,000 for eligible separate filers)\n6|Modified adjusted gross income\n7|Subtract line 6 from line 5\n8|Half of line 7, limited to $25,000 or $12,500 for eligible separate filers\n9|Smaller of line 4 or line 8\n10|Add the income, if any, on lines 1a and 2a\n11|Total losses allowed from all passive activities');
export const FORM_8582_LINES: readonly IrsCatalogLine[] = [...FORM_8582_LINES_A, ...FORM_8582_LINES_B];

/** Form 6781. Each line 1 account is rendered in the loss or gain column above line 2. */
export const FORM_6781_LINES: readonly IrsCatalogLine[] = [
  ['2b', 'Total losses from line 1, column (b)'],
  ['2c', 'Total gains from line 1, column (c)'],
  ['3', 'Net gain or (loss) from Section 1256 contracts'],
  ['4', 'Form 1099-B adjustments. Attach a statement if applicable'],
  ['5', 'Net amount after adjustments. Combine lines 3 and 4'],
  ['6', 'Loss carried back under box D. Skip if line 5 is a gain'],
  ['7', 'Combine lines 5 and 6'],
  ['8', 'Short-term gain or (loss), 40% of line 7. Schedule D, line 4'],
  ['9', 'Long-term gain or (loss), 60% of line 7. Schedule D, line 11'],
  ['10', 'Losses from straddle positions'],
  ['11a', 'Short-term portion of straddle losses'],
  ['11b', 'Long-term portion of straddle losses'],
  ['12', 'Gains from straddle positions'],
  ['13a', 'Short-term portion of straddle gains'],
  ['13b', 'Long-term portion of straddle gains'],
  ['14', 'Unrecognized gains from positions held at year-end'],
];

/** Form 8949 totals lines. Transaction rows are rendered as a table. */
export const FORM_8949_LINES: readonly IrsCatalogLine[] = catalogFromText('I-2d|Part I line 2 totals — proceeds\nI-2e|Part I line 2 totals — cost or other basis\nI-2g|Part I line 2 totals — adjustments\nI-2h|Part I line 2 totals — gain or (loss)\nII-2d|Part II line 2 totals — proceeds\nII-2e|Part II line 2 totals — cost or other basis\nII-2g|Part II line 2 totals — adjustments\nII-2h|Part II line 2 totals — gain or (loss)\ngain|Net gain or (loss)');

/** Partner outside-basis workpaper lines (not an IRS numbered form). */
export const PARTNER_BASIS_LINES: readonly IrsCatalogLine[] = catalogFromText('1|Beginning outside basis\n2|Capital contributions\n3|Increase in share of liabilities\n4|Income items that increase basis\n5|Distributions\n6|Nondeductible expenses applied to basis\n7|Allowable losses\n8|Decrease in share of liabilities\n9|Ending outside basis\n10|Suspended loss carryforward\n11|Suspended nondeductible expenses\n12|Gain from distributions exceeding outside basis');
