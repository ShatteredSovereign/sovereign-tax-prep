/** Derived workpapers for both live routes. Calculated balances never enter the saved return. */
import { TaxPrepError } from '../core/errors.ts';
import { individualSummary } from './individual-summary.ts';
export { individualSummary };
import { custodialCash } from './custodial-cash.ts';
import { rollInvestments } from './roll-investments.ts';
import { reviewMedicareWages } from './wage-edits.ts';
import type { ReturnWorkspace } from './types.ts';

function individualReview(ws: ReturnWorkspace) {
  const w2s = ws.individual.w2s.map(reviewMedicareWages);
  const rows = ws.individual.scheduleK1s;
  if (!rows) return { ...ws.individual, w2s };
  const scheduleK1s = rows.map(entry => ({
    ...entry, entityEin: entry.entityEin ? '••-•••' + entry.entityEin.slice(-4) : '',
  }));
  return { ...ws.individual, w2s, scheduleK1s };
}

function investmentReview(ws: ReturnWorkspace) {
  try {
    const end = String(ws.taxYear) + '-12-31';
    const cash = custodialCash(ws);
    const holdings = rollInvestments(ws).lots.filter(lot => lot.dateAcquired <= end);
    return { cash, holdings };
  } catch (error: unknown) {
    if (!(error instanceof TaxPrepError)) throw error;
    return { error: error.message };
  }
}

/** Keep incomplete and stale returns free of apparent year-end totals. */
export function workspaceReview(ws: ReturnWorkspace, ready: boolean) {
  const show = ready && ws.form === '1040' && !ws.openingReviewWarning;
  return {
    ...ws,
    individual: individualReview(ws),
    individualSummary: show ? individualSummary(ws) : undefined,
    investmentReview: show ? investmentReview(ws) : undefined,
  };
}
