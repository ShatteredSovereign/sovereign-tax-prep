/** Review a prior-year correction before changing any saved opening investments. */
import { fail, TaxPrepError } from '../core/errors.ts';
import { computeReturnWorkspace } from './compute.ts';
import { openingBaseline, openingDigest } from './opening-baseline.ts';
import { reviewBusinessOpening } from './business-opening.ts';
import { reconcileOpening } from './opening-rows.ts';
import { rentalCorrection } from './rental-refresh.ts';
import { rollForwardWorkspace } from './rollover.ts';
import type { InvestmentOpening, ReturnWorkspace } from './types.ts';

interface OpeningReview {
  readonly status: 'current' | 'review' | 'blocked';
  readonly message: string;
  readonly changes: readonly string[];
  readonly token?: string;
}

interface Plan {
  readonly review: OpeningReview;
  readonly candidate?: ReturnWorkspace;
}

function verifyPair(prior: ReturnWorkspace, saved: ReturnWorkspace): void {
  if (prior.form !== saved.form || prior.returnId !== saved.returnId || saved.taxYear !== prior.taxYear + 1) {
    fail('INVALID_INPUT', 'Choose consecutive returns of the same type for the same client.');
  }
}

function openingToCompare(saved: ReturnWorkspace, next: InvestmentOpening): InvestmentOpening {
  const old = saved.investmentOpening;
  if (!old) {
    if (openingDigest(openingBaseline(saved)) === openingDigest(next)) return next;
    fail('INVALID_INPUT', 'This return predates opening tracking. Compare both years manually before changing any carryovers or lots.');
  }
  if (old.sourceYear !== next.sourceYear || !Array.isArray(old.rows) || new Map(old.rows).size !== old.rows.length) {
    fail('INVALID_INPUT', 'The original rollover record is incomplete. Review the saved returns separately.');
  }
  return old;
}

function identityCorrection(saved: ReturnWorkspace, fresh: ReturnWorkspace, old: InvestmentOpening, next: InvestmentOpening) {
  if (old.otherBalances === next.otherBalances) return;
  // Recover the previous opening only if substituting the saved identity reproduces
  // the exact old digest. Any competing edit or financial difference blocks the change.
  const taxpayer = saved.individual.taxpayer;
  const original = openingBaseline({ ...fresh, individual: { ...fresh.individual, taxpayer } });
  if (original.otherBalances !== old.otherBalances) {
    fail('INVALID_INPUT', 'Other opening data changed. Compare identity, businesses, properties, asset balances and suspended losses before refreshing investments.');
  }
  const revised = fresh.individual.taxpayer;
  const labels = {
    firstName: 'first name', lastName: 'last name', streetAddress: 'street', city: 'city', state: 'state',
    zip: 'ZIP code', dob: 'birth date', ssn: 'taxpayer number', age65OrOlder: 'age status', blind: 'blindness status',
  };
  const fields = Object.keys(labels) as (keyof typeof labels)[];
  const changes = fields.filter(field => taxpayer[field] !== revised[field]).map(field => labels[field]);
  if (openingDigest(taxpayer.mailing ?? {}) !== openingDigest(revised.mailing ?? {})) changes.push('apartment or foreign address');
  if (!changes.length) fail('INVALID_INPUT', 'Review unrecognized changes to the taxpayer record.');
  return { taxpayer: revised, description: 'Update taxpayer ' + changes.join(', ') + ' from the prior year.' };
}

function investmentChanges(prior: ReturnWorkspace, saved: ReturnWorkspace, fresh: ReturnWorkspace) {
  const next = fresh.investmentOpening;
  if (!next) fail('INVALID_INPUT', 'Choose a rolled individual return.');
  const old = openingToCompare(saved, next);
  if (openingDigest({ ...old, retainedRows: undefined }) === openingDigest(next)) {
    return;
  }
  const { candidate, changes } = reconcileOpening(saved, fresh, old, next);
  const rentals = old.otherBalances === next.otherBalances ? undefined : rentalCorrection(prior, saved, fresh);
  if (rentals) {
    const individual = { ...candidate.individual, ...rentals.fields };
    return { candidate: { ...candidate, individual }, changes: [...rentals.changes, ...changes], next };
  }
  const identity = identityCorrection(saved, fresh, old, next);
  if (!identity) return { candidate, changes, next };
  changes.unshift(identity.description);
  const individual = { ...candidate.individual, taxpayer: identity.taxpayer };
  return { candidate: { ...candidate, individual }, changes, next };
}

function plan(prior: ReturnWorkspace, saved: ReturnWorkspace): Plan {
  verifyPair(prior, saved);
  const fresh = rollForwardWorkspace(prior);
  const updates = prior.form === '1040' ? investmentChanges(prior, saved, fresh) : reviewBusinessOpening(saved, fresh);
  if (!updates) return { review: { status: 'current', message: 'The prior year has no new opening changes.', changes: [] } };
  const { candidate, changes, next } = updates;
  const computed = computeReturnWorkspace(candidate);
  if (computed.result === null) {
    fail('INVALID_INPUT', 'Resolve the later return before refreshing. ' + (computed.tieOut.checks[0]?.detail ?? 'Check the investment entries.'));
  }
  if (!changes.length) changes.push('Update the order of carried transactions and opening records.');
  return {
    candidate,
    review: {
      status: 'review',
      message: 'The prior year changed. Review these opening adjustments before applying them. Later-year entries will be retained.',
      changes,
      token: openingDigest([prior, saved, next]),
    },
  };
}

/** Preview only. A blocked review never supplies an authorization token or a replacement return. */
export function previewOpeningRefresh(prior: ReturnWorkspace, saved: ReturnWorkspace): OpeningReview {
  try {
    return plan(prior, saved).review;
  } catch (error: unknown) {
    if (!(error instanceof TaxPrepError)) throw error;
    return { status: 'blocked', message: 'The saved opening may be out of date. ' + error.message, changes: [] };
  }
}

/** Recompute from the two linked returns and reject edits made after the reviewed preview. */
export function applyOpeningRefresh(prior: ReturnWorkspace, saved: ReturnWorkspace, token: string): ReturnWorkspace {
  const { candidate, review } = plan(prior, saved);
  if (!candidate || !token || review.token !== token) {
    fail('INVALID_INPUT', 'The opening review changed. Review both saved years again before applying corrections.');
  }
  const event = {
    at: new Date().toISOString(), actor: 'preparer', action: 'refresh-opening',
    detail: 'Reviewed ' + String(review.changes.length) + ' opening adjustments from ' + String(prior.taxYear) + '.',
  };
  return { ...candidate, audit: [...saved.audit, event] };
}
