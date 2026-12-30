/** One edition-aware set of numbered lines for the paper sheet and its dollar workpapers. */
import { rentalExpenseLines } from '../federal/rental-paper.ts';

type Line = readonly [number: string, label: string];

/** The 2026 interest heading also serves as a comparison subtotal. Count only its components. */
export function propertyLines(year: number): readonly Line[] {
  const expenses: Line[] = [];
  for (const entry of rentalExpenseLines(year)) {
    if (entry[0] === '13a') expenses.push(['13', 'Interest · subtotal of 13a and 13b']);
    if (entry[0] === '19') expenses.push(['18', 'Depreciation or depletion']);
    expenses.push(entry);
  }
  return [
    ['3', 'Rents received'], ['4', 'Royalties received'],
    ...expenses,
    ['20', 'Total expenses, lines 5–19'], ['21', 'Income or loss before passive limits'],
    ['22', 'Deductible rental loss after limitations'],
  ];
}

/** Income and loss columns stay separate, including when an issuer has both kinds of activity. */
export const ISSUER_COLUMNS = {
  business: [
    ['g', 'Passive loss allowed'], ['h', 'Passive income'], ['i', 'Nonpassive loss allowed'],
    ['j', 'Section 179 deduction'], ['k', 'Nonpassive income'],
  ],
  trust: [
    ['c', 'Passive loss allowed'], ['d', 'Passive income'], ['e', 'Other deduction or loss'], ['f', 'Other income'],
  ],
} as const;

/** Grouped as printed. Lines 23a–e appear once even if more than one property sheet is needed. */
export const E_TOTALS = {
  property: [
    ['23a', 'Rents received · total of line 3'], ['23b', 'Royalties received · total of line 4'],
    ['23c', 'Mortgage interest · total of line 12'], ['23d', 'Depreciation or depletion · total of line 18'],
    ['23e', 'All expenses · total of line 20'],
  ],
  rental: [
    ['24', 'Income · positive amounts on line 21'], ['25', 'Losses · royalty losses and line 22'],
    ['26', 'Total rental real estate and royalty income or (loss)'],
  ],
  business: [
    ['30', 'Income · columns (h) and (k) of 29a'], ['31', 'Losses · columns (g), (i) and (j) of 29b'],
    ['32', 'Partnership and S corporation income or (loss)'],
  ],
  trust: [
    ['35', 'Income · columns (d) and (f) of 34a'], ['36', 'Losses · columns (c) and (e) of 34b'],
    ['37', 'Estate and trust income or (loss)'],
  ],
  remic: [
    ['38c', 'Excess inclusion from Schedule Q, line 2c'], ['38d', 'Taxable income or loss from Schedule Q, line 1b'],
    ['38e', 'Schedule Q income, line 3b'], ['39', 'Combine only columns (d) and (e)'],
  ],
  summary: [
    ['40', 'Net farm rental income or loss from Form 4835'],
    ['41', 'Total income or loss · lines 26, 32, 37, 39 and 40 to Schedule 1, line 5'],
    ['42', 'Gross farming and fishing income reconciliation'],
    ['43', 'Real estate professional reconciliation'],
  ],
} as const;
