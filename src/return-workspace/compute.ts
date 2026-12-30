/**
 * Compute the live working return and its honest internal tie-out.
 */
import { computeForm1065, computeForm1120, computeForm1120S } from '../federal/business.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { workspaceToBusinessInput, workspaceToForm1040Input } from './map-input.ts';
import { build1040InternalTieOut, buildBusinessInternalTieOut } from './tie-out.ts';
import type { InternalTieOut, ReturnWorkspace } from './types.ts';

function draftTieOut(workspace: ReturnWorkspace, message: string): InternalTieOut {
  return {
    form: workspace.form,
    taxYear: workspace.taxYear,
    entityName: workspace.form === '1040'
      ? `${workspace.individual.taxpayer.firstName} ${workspace.individual.taxpayer.lastName}`.trim() || 'Individual return'
      : workspace.business.entityName || 'Entity return',
    rows: [],
    checks: [{
      checkId: 'draft',
      label: 'Internal check: return is ready to compute',
      applies: true,
      passed: false,
      detail: message,
      leftCents: null,
      rightCents: null,
      differenceCents: null,
    }],
  };
}

/** Compute the working return. Identity may be incomplete while the CPA is still typing. */
export function computeReturnWorkspace(workspace: ReturnWorkspace): {
  readonly tieOut: InternalTieOut;
  readonly result: unknown;
} {
  if (workspace.openingReviewWarning) return { tieOut: draftTieOut(workspace, workspace.openingReviewWarning), result: null };
  try {
    if (workspace.form === '1040') {
      const input = workspaceToForm1040Input(workspace);
      const result = computeForm1040(input, { allowIncompleteIdentity: true });
      return { tieOut: build1040InternalTieOut(workspace, result), result };
    }
    const input = workspaceToBusinessInput(workspace);
    const result = workspace.form === '1120-S'
      ? computeForm1120S(input)
      : workspace.form === '1065'
        ? computeForm1065(input)
        : computeForm1120(input);
    return { tieOut: buildBusinessInternalTieOut(workspace, result, input), result };
  } catch (err: unknown) {
    // Draft returns stay open while ownership or identity is still incomplete.
    const message = err instanceof Error ? err.message : 'Return could not be computed yet.';
    return { tieOut: draftTieOut(workspace, message), result: null };
  }
}
