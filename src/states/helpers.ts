/**
 * Shared builders for Wave 1 no-individual-income-tax state plugins.
 */
const DRAFT_TAX_YEAR = 2026;
import { clampMinZero, type Cents } from '../core/money.ts';
import {
  STATE_TAX_CONTRACT,
  type StateBusinessInput,
  type StateBusinessResult,
  type StateIndividualInput,
  type StateIndividualResult,
} from './types.ts';

/** Build an individual-return handler for states with no general individual income tax. */
export function noIndividualTax(stateCode: string, sourceUrl: string, note: string): (input: StateIndividualInput) => StateIndividualResult {
  return (input) => ({
    contract: STATE_TAX_CONTRACT,
    stateCode,
    formId: 'NONE',
    taxYear: input.taxYear,
    packStatus: input.taxYear === DRAFT_TAX_YEAR ? 'DRAFT' : 'FINAL',
    hasIndividualIncomeTax: false,
    stateAgiCents: 0,
    stateDeductionCents: 0,
    stateTaxableIncomeCents: 0,
    stateTaxCents: 0,
    stateWithholdingAndPaymentsCents: clampMinZero(input.stateWithheldCents ?? 0),
    refundCents: clampMinZero(input.stateWithheldCents ?? 0),
    amountOwedCents: 0,
    sourceUrl,
    notes: [note],
  });
}

/** Build a normalized StateBusinessResult for state business/franchise/excise filings. */
export function buildBusinessResult(params: {
  readonly stateCode: string;
  readonly formId: string;
  readonly input: StateBusinessInput;
  readonly incomeTax: Cents;
  readonly franchiseTax: Cents;
  readonly additionalForms?: readonly string[];
  readonly sourceUrl: string;
  readonly notes: readonly string[];
}): StateBusinessResult {
  const total = params.incomeTax + params.franchiseTax;
  const paid = clampMinZero(params.input.estimatedPaymentsCents ?? 0);
  return {
    contract: STATE_TAX_CONTRACT,
    stateCode: params.stateCode,
    formId: params.formId,
    taxYear: params.input.taxYear,
    packStatus: params.input.taxYear === DRAFT_TAX_YEAR ? 'DRAFT' : 'FINAL',
    incomeOrExciseTaxCents: params.incomeTax,
    franchiseOrGrossReceiptsTaxCents: params.franchiseTax,
    totalStateBusinessTaxCents: total,
    amountOwedCents: clampMinZero(total - paid),
    refundCents: clampMinZero(paid - total),
    additionalFormsRequired: params.additionalForms ?? [],
    sourceUrl: params.sourceUrl,
    notes: params.notes,
  };
}
