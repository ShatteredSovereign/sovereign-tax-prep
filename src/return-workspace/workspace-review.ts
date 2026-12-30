/** Derived workpapers for both live routes. Calculated balances never enter the saved return. */
import { TaxPrepError } from '../core/errors.ts';
import { individualSummary } from './individual-summary.ts';
import { assetDepreciationSchedule } from './business-assets.ts';
import { isRealProperty } from '../federal/macrs.ts';
export { individualSummary };
import { custodialCash } from './custodial-cash.ts';
import { rollInvestments } from './roll-investments.ts';
import { reviewWageEvidence } from './wage-edits.ts';
import { reviewedOwners } from './owner-basis.ts';
import { reviewShareholder } from '../federal/shareholder-distributions.ts';
import type { ReturnWorkspace } from './types.ts';

function individualReview(ws: ReturnWorkspace, ready: boolean) {
  const w2s = ws.individual.w2s.map(reviewWageEvidence);
  const rows = ws.individual.scheduleK1s;
  if (!rows) return { ...ws.individual, w2s };
  const scheduleK1s = rows.map(entry => ({
    distributionReview: ready ? reviewShareholder(entry) : undefined,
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

function businessRegister(ws: ReturnWorkspace) {
  return assetDepreciationSchedule(ws).map(({ asset, computed, midQuarter }) => ({
    assetId: asset.assetId,
    convention: isRealProperty(asset.recoveryYears) ? 'Mid-month' : midQuarter ? 'Mid-quarter' : 'Half-year',
    bonusCents: computed.bonusCents,
    deductionCents: computed.totalCents,
  }));
}

/** Keep incomplete and stale returns free of apparent year-end totals. */
export function workspaceReview(ws: ReturnWorkspace, ready: boolean) {
  const show = ready && ws.form === '1040' && !ws.openingReviewWarning;
  return {
    ...ws,
    business: { ...ws.business, owners: reviewedOwners(ws.business.owners, ws.form) },
    individual: individualReview(ws, show),
    individualSummary: show ? individualSummary(ws) : undefined,
    businessRegister: ready && ws.form !== '1040' && !ws.openingReviewWarning ? businessRegister(ws) : undefined,
    investmentReview: show ? investmentReview(ws) : undefined,
  };
}
