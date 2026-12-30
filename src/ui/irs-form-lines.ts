/**
 * Official IRS numbered-line catalogs for business and investment forms.
 * Line numbers follow the current IRS forms (1120-S / 1065 2026, 7203 Rev. 12-2022,
 * 4562 / 4797 / 8949 2025, 8582 / 6781 2026).
 */

export type IrsCatalogLine = readonly [line: string, label: string];

/** Parse `line|label` rows into an IRS catalog. */
export function catalogFromText(text: string): IrsCatalogLine[] {
  return text.split('\n').map((row) => {
    const splitAt = row.indexOf('|');
    return [row.slice(0, splitAt), row.slice(splitAt + 1)];
  });
}


/** Form 1120-S page 1 income, deductions, and tax lines. */
const FORM_1120S_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1a|Gross receipts or sales\n1b|Less returns and allowances\n1c|Balance. Subtract line 1b from line 1a\n2|Cost of goods sold (attach Form 1125-A)\n3|Gross profit. Subtract line 2 from line 1c\n4|Net gain (loss) from Form 4797, Part II\n5|Other income (loss)\n6|Total income (loss). Add lines 3 through 5\n7|Compensation of officers\n8|Salaries and wages (less employment credits)\n9|Repairs and maintenance\n10|Bad debts\n11|Rents\n12|Taxes and licenses\n13|Interest\n14|Depreciation from Form 4562 not claimed elsewhere\n15|Depletion (do not deduct oil and gas depletion)');
const FORM_1120S_LINES_B: readonly IrsCatalogLine[] = catalogFromText('16|Advertising\n17|Pension, profit-sharing, etc., plans\n18|Employee benefit programs\n19|Energy efficient commercial buildings deduction\n20|Other deductions\n21|Total deductions. Add lines 7 through 20\n22|Ordinary business income (loss). Subtract line 21 from line 6\n23a|Excess net passive income or LIFO recapture tax\n23b|Tax from Schedule D (Form 1120-S)\n23c|Add lines 23a and 23b\n24a|Estimated tax payments and preceding-year overpayment credited\n24b|Tax deposited with Form 7004\n24c|Credit for federal tax paid on fuels\n24d|Elective payment election amount from Form 3800\n24z|Add lines 24a through 24d\n25|Estimated tax penalty\n26|Amount owed\n27|Overpayment');
export const FORM_1120S_LINES: readonly IrsCatalogLine[] = [...FORM_1120S_LINES_A, ...FORM_1120S_LINES_B];

/** Form 1120-S Schedule K. */
const FORM_1120S_K_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1|Ordinary business income (loss) (page 1, line 22)\n2|Net rental real estate income (loss)\n3a|Other gross rental income (loss)\n3b|Expenses from other rental activities\n3c|Other net rental income (loss)\n4|Interest income\n5a|Ordinary dividends\n5b|Qualified dividends\n6|Royalties\n7|Net short-term capital gain (loss)\n8a|Net long-term capital gain (loss)\n8b|Collectibles (28%) gain (loss)\n8c|Unrecaptured section 1250 gain\n9|Net section 1231 gain (loss)\n10|Other income (loss)\n11|Section 179 deduction\n12a|Cash charitable contributions\n12b|Noncash charitable contributions\n12c|Investment interest expense\n12d|Section 59(e)(2) expenditures\n12e|Other deductions\n13a|Low-income housing credit (section 42(j)(5))\n13b|Low-income housing credit (other)');
const FORM_1120S_K_LINES_B: readonly IrsCatalogLine[] = catalogFromText('13c|Qualified rehabilitation expenditures\n13d|Other rental real estate credits\n13e|Other rental credits\n13f|Biofuel producer credit\n13g|Other credits\n14a|Schedule K-2 attached\n14b|Exception to filing Schedule K-2\n15a|Post-1986 depreciation adjustment\n15b|Adjusted gain or loss\n15c|Depletion (other than oil and gas)\n15d|Oil, gas, and geothermal properties — gross income\n15e|Oil, gas, and geothermal properties — deductions\n15f|Other AMT items\n16a|Tax-exempt interest income\n16b|Other tax-exempt income\n16c|Nondeductible expenses\n16d|Distributions\n16e|Repayment of loans from shareholders\n16f|Foreign taxes paid or accrued\n17a|Investment income\n17b|Investment expenses\n17c|Dividend distributions paid from accumulated earnings and profits\n17d|Other items and amounts\n18|Income (loss) reconciliation');
export const FORM_1120S_K_LINES: readonly IrsCatalogLine[] = [...FORM_1120S_K_LINES_A, ...FORM_1120S_K_LINES_B];

/** Form 1120-S Schedule L balance-sheet lines. */
const FORM_1120S_L_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1|Cash\n2a|Trade notes and accounts receivable\n2b|Less allowance for bad debts\n3|Inventories\n4|U.S. government obligations\n5|Tax-exempt securities\n6|Other current assets\n7|Loans to shareholders\n8|Mortgage and real estate loans\n9|Other investments\n10a|Buildings and other depreciable assets\n10b|Less accumulated depreciation\n11a|Depletable assets\n11b|Less accumulated depletion\n12|Land (net of any amortization)');
const FORM_1120S_L_LINES_B: readonly IrsCatalogLine[] = catalogFromText('13a|Intangible assets (amortizable only)\n13b|Less accumulated amortization\n14|Other assets\n15|Total assets\n16|Accounts payable\n17|Mortgages, notes, bonds payable in less than 1 year\n18|Other current liabilities\n19|Loans from shareholders\n20|Mortgages, notes, bonds payable in 1 year or more\n21|Other liabilities\n22|Capital stock\n23|Additional paid-in capital\n24|Retained earnings\n25|Adjustments to shareholders’ equity\n26|Less cost of treasury stock\n27|Total liabilities and shareholders’ equity');
export const FORM_1120S_L_LINES: readonly IrsCatalogLine[] = [...FORM_1120S_L_LINES_A, ...FORM_1120S_L_LINES_B];

/** Form 1120-S Schedule M-1. */
export const FORM_1120S_M1_LINES: readonly IrsCatalogLine[] = catalogFromText('1|Net income (loss) per books\n2|Income included on Schedule K not recorded on books this year\n3|Expenses recorded on books this year not included on Schedule K\n3a|Depreciation\n3b|Travel and entertainment\n4|Add lines 1 through 3\n5|Income recorded on books this year not included on Schedule K\n5a|Tax-exempt interest\n6|Deductions included on Schedule K not charged against book income\n6a|Depreciation\n7|Add lines 5 and 6\n8|Income (loss) (Schedule K, line 18). Subtract line 7 from line 4');

/** Form 1120-S Schedule M-2. */
export const FORM_1120S_M2_LINES: readonly IrsCatalogLine[] = catalogFromText('1|Balance at beginning of tax year\n2|Ordinary income from page 1, line 22\n3|Other additions\n4|Loss from page 1, line 22\n5|Other reductions\n6|Combine lines 1 through 5\n7|Distributions\n8|Balance at end of tax year. Subtract line 7 from line 6');

/** Each account uses the printed M-2 rows that can have amounts in that column. */
export const M2_ACCOUNTS = [
  ['', '(a) AAA', '12345678'],
  ['b', '(b) PTI', '1678'],
  ['c', '(c) AE&P', '1678'],
  ['d', '(d) OAA', '135678'],
] as const;

/** Preserve existing AAA line IDs while identifying the other accounts by column. */
export const M2_ACCOUNT_LINES: readonly IrsCatalogLine[] = FORM_1120S_M2_LINES.flatMap(([line, label]) =>
  M2_ACCOUNTS.filter(([, , rows]) => rows.includes(line)).map(([suffix, title]): IrsCatalogLine =>
    [line + suffix, title + ' · ' + label]));

/** The officer list is shown separately from these Form 1125-E amounts. */
export const FORM_1125E_LINES: readonly IrsCatalogLine[] = [
  ['2', 'Total compensation of officers'],
  ['3', 'Compensation claimed on Form 1125-A or elsewhere on the return'],
  ['4', 'Subtract line 3 from line 2. Compensation for Form 1120-S line 7'],
];

/** Schedule K-1 (Form 1120-S) boxes used on the shareholder statement. */
const FORM_1120S_K1_LINES_A: readonly IrsCatalogLine[] = catalogFromText('1|Ordinary business income (loss)\n2|Net rental real estate income (loss)\n3|Other net rental income (loss)\n4|Interest income\n5a|Ordinary dividends\n5b|Qualified dividends\n6|Royalties\n7|Net short-term capital gain (loss)\n8a|Net long-term capital gain (loss)\n8b|Collectibles (28%) gain (loss)');
const FORM_1120S_K1_LINES_B: readonly IrsCatalogLine[] = catalogFromText('8c|Unrecaptured section 1250 gain\n9|Net section 1231 gain (loss)\n10|Other income (loss)\n11|Section 179 deduction\n12-cash|Cash contributions, review deduction code\n12-property|Noncash contributions at basis, review deduction code\n12H|Investment interest expense\n12J|Section 59(e)(2) expenditures\n12-other|Other deductions, review deduction code\n13|Credits\n14|Schedule K-3 attached / international items\n15|Alternative minimum tax (AMT) items\n16A|Tax-exempt interest income\n16B|Other tax-exempt income\n16C|Nondeductible expenses\n16D|Nondividend distributions\n16E|Shareholder loan repayments\n16F|Foreign taxes paid or accrued\n17|Other information');
export const FORM_1120S_K1_LINES: readonly IrsCatalogLine[] = [
  ['I-begin', 'Item I · Loans from shareholder, beginning principal'],
  ['I-end', 'Item I · Loans from shareholder, ending principal'],
  ...FORM_1120S_K1_LINES_A, ...FORM_1120S_K1_LINES_B,
];
