/** Determine owner opening evidence from the amounts, including on older saved returns. */
import type { OwnerShareInput } from '../federal/business-types.ts';
import { fail } from '../core/errors.ts';
import type { ReturnFormKind, ReturnWorkspace } from './types.ts';

/** Contributions or current-year income alone never establish opening basis. */
export function missingBasis(owner: OwnerShareInput, form: ReturnFormKind): boolean {
  if (form === '1065') return owner.beginningOutsideBasisCents == null;
  if (form !== '1120-S') return false;
  if (owner.beginningStockBasisCents == null) return true;
  return (owner.beginningLoanBalanceCents ?? 0) > 0 && owner.beginningDebtBasisCents == null;
}

/** Recheck on read without clearing any unresolved review or changing the saved entry. */
export function reviewedOwners(owners: readonly OwnerShareInput[], form: ReturnFormKind): readonly OwnerShareInput[] {
  return owners.map(owner => {
    if (owner.basisPending || !missingBasis(owner, form)) return owner;
    return { ...owner, basisPending: true };
  });
}

/** Stop before creating any carryover from an unconfirmed balance. */
export function requireOwnerBasis(workspace: ReturnWorkspace): void {
  const owners = reviewedOwners(workspace.business.owners, workspace.form);
  if (owners.some(owner => owner.basisPending)) {
    fail('INVALID_INPUT', 'Complete the owner opening basis before rolling forward.');
  }
}
