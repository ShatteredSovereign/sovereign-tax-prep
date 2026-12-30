/** Determine owner opening evidence from the amounts, including on older saved returns. */
import { randomUUID } from 'node:crypto';
import type { OwnerShareInput } from '../federal/business-types.ts';
import { fail } from '../core/errors.ts';
import { legacyBlank } from '../federal/balance-evidence.ts';
import { incompleteDebt } from './partner-liabilities.ts';
import type { ReturnFormKind, ReturnWorkspace } from './types.ts';

/** Reusing a slot for another person starts a new private history, even on a subsequent name reversal. */
export function replaceOwners(business: ReturnWorkspace['business'], owners: readonly OwnerShareInput[]) {
  const ids = { ...business.ownerReviewIds };
  owners.forEach((owner, index) => {
    const old = business.owners[index];
    if (old?.name !== owner.name || old.tin !== owner.tin) ids[index] = randomUUID();
  });
  return { ...business, owners, ownerReviewIds: ids };
}

/** Contributions or current-year income alone never establish opening basis. */
export function missingBasis(owner: OwnerShareInput, form: ReturnFormKind): boolean {
  if (form === '1065') return owner.beginningOutsideBasisCents == null;
  if (form !== '1120-S') return false;
  if (owner.beginningStockBasisCents == null) return true;
  return (owner.beginningLoanBalanceCents ?? 0) > 0 && owner.beginningDebtBasisCents == null;
}

/** The 1065 editor first preserved distribution blanks and liability blanks in the same version. */
export function legacyDistribution(owner: OwnerShareInput | undefined, form: ReturnFormKind): boolean {
  return form === '1065' && owner?.distributionsCents === 0 && owner.explicitLiabilityZeros !== true;
}

/** Prior returns allocated a business total when every partner distribution was zero. */
export function requireReviewedDistributions(ws: ReturnWorkspace, actual: number | undefined): void {
  if (actual !== 0 || !ws.business.distributionsCents) return;
  if (ws.business.owners.some(owner => legacyDistribution(owner, ws.form))) {
    fail('INVALID_INPUT', 'An older distribution zero could replace the business total. In Owners and basis, review each flagged partner. Leave all distributions blank to allocate the total or enter 0 to confirm a zero.');
  }
}

/** Recheck on read, including after an opening correction changed the carried shares. */
export function reviewedOwners(owners: readonly OwnerShareInput[], form: ReturnFormKind): readonly OwnerShareInput[] {
  return owners.map(owner => {
    const basisPending = owner.basisPending || missingBasis(owner, form);
    const debtSharesPending = form === '1065' && incompleteDebt(owner);
    return { ...owner, basisPending, debtSharesPending };
  });
}

/** Stop before creating any carryover from an unconfirmed balance. */
export function requireOwnerBasis(workspace: ReturnWorkspace): void {
  const owners = reviewedOwners(workspace.business.owners, workspace.form);
  if (owners.some(owner => owner.basisPending)) {
    fail('INVALID_INPUT', 'Complete the owner opening basis before rolling forward.');
  }
  if (owners.some(owner => owner.debtSharesPending)) {
    fail('INVALID_INPUT', 'Complete both liability shares in Owners and basis before rolling forward. Enter 0 for a confirmed zero.');
  }
}

/** Preserve the saved record while showing unconfirmed legacy balances as blank. */
export function reviewedBusiness(workspace: ReturnWorkspace) {
  const { business, form } = workspace;
  const { scheduleLBeginning, scheduleLEnding } = business;
  const partner = form === '1065';
  return {
    ...business,
    owners: reviewedOwners(business.owners, form).map(owner => ({
      ...owner, reviewDistribution: legacyDistribution(owner, form),
    })),
    ...(scheduleLBeginning && legacyBlank(scheduleLBeginning, partner) ? { scheduleLBeginning: undefined } : {}),
    ...(scheduleLEnding && legacyBlank(scheduleLEnding, partner) ? { scheduleLEnding: undefined } : {}),
  };
}
