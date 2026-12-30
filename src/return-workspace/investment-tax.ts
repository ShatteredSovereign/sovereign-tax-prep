/** Dollar entry for the individual investment tax worksheet. */
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import type { ReturnWorkspace } from './types.ts';
import { NIIT_ENTRIES, positiveEntry, type InvestmentAdjustments } from '../federal/investment-adjustments.ts';
export { saveCapitalReview } from './capital-review.ts';
export { saveIndividualK1 } from './individual-k1.ts';
export { saveItemized } from './itemized-edits.ts';
export { saveSelfEmployed } from './self-employed.ts';
export { saveSection1231 } from './section1231.ts';

function parseAdjustment(raw: unknown, line: string, label: string) {
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Complete the Form 8960 adjustment fields.');
  const cents = parseDollarAmountToCents(raw || '0', label);
  if (positiveEntry(line) && cents < 0) fail('INVALID_INPUT', label + ' cannot be negative.');
  return cents;
}

/** Save the entire Form 8960 adjustment workpaper for this year. */
export function saveInvestmentAdjustments(ws: ReturnWorkspace, body: Partial<Record<typeof NIIT_ENTRIES[number][0], unknown>>): ReturnWorkspace {
  if (ws.form !== '1040') fail('INVALID_INPUT', 'Form 8960 requires an individual return.');
  const investmentAdjustments: InvestmentAdjustments = {};
  for (const [line, label] of NIIT_ENTRIES) {
    investmentAdjustments[line] = parseAdjustment(body[line], line, label);
  }
  return {
    ...ws, individual: { ...ws.individual, investmentAdjustments },
    audit: [...ws.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Form 8960' }],
  };
}
