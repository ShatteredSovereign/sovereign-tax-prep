/**
 * Form 1040 pre-compute diagnostics for DRAFT packs and filing-mode credentials.
 */
import type { Form1040Input, TaxDiagnostic } from './types.ts';

/** The page 1 list lacks age and EIC eligibility. It cannot support childless EIC either. */
export function pendingDependentCredits(input: Form1040Input): boolean {
  return !input.dependents?.length && input.personalHeader?.taxYear === input.taxYear &&
    input.personalHeader.dependents.length > 0;
}

/** Collect Form 1040 diagnostics that do not change computed tax. */
export function collectForm1040Diagnostics(input: Form1040Input, packStatus: 'FINAL' | 'DRAFT'): TaxDiagnostic[] {
  const diags: TaxDiagnostic[] = [];
  if (pendingDependentCredits(input)) {
    diags.push({
      severity: 'warning',
      code: 'DEPENDENT_CREDITS_PENDING',
      message: 'Identity records dependents only. Estimates exclude child, other dependent and earned income credits. Review Schedule 8812 and EIC separately.',
    });
  }
  if (packStatus === 'DRAFT') {
    diags.push({
      severity: 'warning',
      code: 'DRAFT_TAX_PACK',
      message: `Tax year ${input.taxYear} federal pack is DRAFT; verify against final IRS instructions before filing.`,
    });
  }
  if (input.filingMode === 'cpa' && !input.paidPreparer) {
    diags.push({
      severity: 'error',
      code: 'MISSING_CPA_CREDENTIALS',
      message: 'CPA filing mode requires PTIN, EFIN, and Practitioner PIN credentials.',
    });
  }
  if (input.filingMode === 'diy' && input.paidPreparer) {
    diags.push({
      severity: 'warning',
      code: 'DIY_WITH_PREPARER_IGNORED',
      message: 'DIY Self-Prepared mode ignores paid preparer credentials; switch filingMode to "cpa" if paid preparer.',
    });
  }
  return diags;
}
