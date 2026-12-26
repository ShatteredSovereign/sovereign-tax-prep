/**
 * Client Copy & Accountant/Preparer Copy Generators.
 */
import { formatUsd } from '../core/money.ts';
import type { CalculationTraceEntry, Form1040Result, SalyCarryforwards, TaxDiagnostic } from '../federal/types.ts';
import type { StateIndividualResult } from '../states/types.ts';

/** Type `ClientCopyPacket`. */
export interface ClientCopyPacket {
  readonly copyType: 'client-copy';
  readonly taxYear: number;
  readonly filingStatus: string;
  readonly summary: {
    readonly federalAgi: string;
    readonly federalTaxableIncome: string;
    readonly federalTotalTax: string;
    readonly federalPayments: string;
    readonly federalOutcome: string;
    readonly stateSummary: string | null;
  };
  readonly filingInstructions: readonly string[];
  readonly paymentVoucher: {
    readonly required: boolean;
    readonly form: '1040-V' | 'NONE';
    readonly amountUsd: string;
  };
}

/** Type `AccountantCopyPacket`. */
export interface AccountantCopyPacket {
  readonly copyType: 'accountant-preparer-copy';
  readonly taxYear: number;
  readonly packStatus: string;
  readonly sourceAuthority: string;
  readonly diagnostics: readonly TaxDiagnostic[];
  readonly calculationTrace: readonly CalculationTraceEntry[];
  readonly salyCarryforwards: SalyCarryforwards;
  readonly cpaReviewChecklist: readonly string[];
  readonly stateResult: StateIndividualResult | null;
}

/** Operation `generateClientCopy`. */
export function generateClientCopy(
  federal: Form1040Result,
  state?: StateIndividualResult,
): ClientCopyPacket {
  const federalOutcome = formatOutcome(federal.refundCents, federal.amountOwedCents);
  const stateSummary = state ? formatStateSummary(state) : null;

  const instructions: string[] = [
    `Review every line of your ${federal.taxYear} Federal Form 1040 before signing or transmitting.`,
    federal.filingMode === 'diy'
      ? 'Sign electronically using your 5-digit IRS Self-Select PIN (with DOB and prior-year AGI/PIN) or print and mail paper Form 1040.'
      : 'Sign Form 8879 (IRS e-file Signature Authorization) for your CPA/preparer before electronic transmission.',
  ];
  if (federal.amountOwedCents > 0) {
    instructions.push(`Pay ${formatUsd(federal.amountOwedCents)} via IRS Direct Pay or attach Form 1040-V by April 15.`);
  }
  if (state && state.hasIndividualIncomeTax) {
    instructions.push(`Review and file your ${state.stateCode} ${state.formId} state return alongside your federal return.`);
  }

  return {
    copyType: 'client-copy',
    taxYear: federal.taxYear,
    filingStatus: federal.filingStatus,
    summary: {
      federalAgi: formatUsd(federal.agiCents),
      federalTaxableIncome: formatUsd(federal.taxableIncomeCents),
      federalTotalTax: formatUsd(federal.totalTaxCents),
      federalPayments: formatUsd(federal.totalPaymentsCents),
      federalOutcome,
      stateSummary,
    },
    filingInstructions: instructions,
    paymentVoucher: {
      required: federal.amountOwedCents > 0,
      form: federal.amountOwedCents > 0 ? '1040-V' : 'NONE',
      amountUsd: formatUsd(federal.amountOwedCents),
    },
  };
}

/** Operation `generateAccountantCopy`. */
export function generateAccountantCopy(
  federal: Form1040Result,
  state?: StateIndividualResult,
): AccountantCopyPacket {
  const checklist: string[] = [
    'Tie out W-2 Box 1/2/3/5 and all 1099s to source transcripts and organizer.',
    `Confirm ${federal.deductionUsed} deduction election (${formatUsd(federal.deductionAmountCents)}) vs Schedule A.`,
    'Verify prior-year SALY carryforwards (capital loss, QBI loss, Form 8606 IRA basis).',
    federal.filingMode === 'cpa'
      ? 'Verify signed Form 8879 (in-person photo ID or KBA audit trail) prior to MeF transmission.'
      : 'Self-Prepared DIY return: verify Self-Select PIN and prior-year AGI.',
  ];
  return {
    copyType: 'accountant-preparer-copy',
    taxYear: federal.taxYear,
    packStatus: federal.packMeta.status,
    sourceAuthority: federal.packMeta.sourceAuthority,
    diagnostics: federal.diagnostics,
    calculationTrace: federal.trace,
    salyCarryforwards: federal.salyCarryforwards,
    cpaReviewChecklist: checklist,
    stateResult: state ?? null,
  };
}

function formatOutcome(refundCents: number, owedCents: number): string {
  if (refundCents > 0) return `Refund: ${formatUsd(refundCents)}`;
  if (owedCents > 0) return `Balance Due: ${formatUsd(owedCents)}`;
  return 'Even ($0.00)';
}

function formatStateSummary(state: StateIndividualResult): string {
  const delta = state.refundCents > 0 ? `Refund ${formatUsd(state.refundCents)}` : `Due ${formatUsd(state.amountOwedCents)}`;
  return `${state.stateCode} (${state.formId}): Tax ${formatUsd(state.stateTaxCents)} — ${delta}`;
}
