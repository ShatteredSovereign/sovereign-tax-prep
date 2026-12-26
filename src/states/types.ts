/**
 * 50-State + DC Tax Plugin Architecture (sovereign.state-tax.v1).
 * Supports both individual income tax AND business/corporate/franchise/excise/B&O returns.
 */
import type { Cents } from '../core/money.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { FilingStatus, PackStatus, TaxYear } from '../tax-packs/types.ts';

/** Constant `STATE_TAX_CONTRACT`. */
export const STATE_TAX_CONTRACT = 'sovereign.state-tax.v1' as const;

/** Type `StateWave`. */
export type StateWave = 1 | 2 | 3;

/** Type `StateIndividualInput`. */
export interface StateIndividualInput {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly federal: Form1040Result;
  readonly stateAdditionsCents?: Cents;
  readonly stateSubtractionsCents?: Cents;
  readonly stateWithheldCents?: Cents;
  readonly stateEstimatedPaymentsCents?: Cents;
  readonly dependentsCount?: number;
  readonly stateLongTermCapGainsCents?: Cents; // e.g., WA Capital Gains Tax
}

/** Type `StateIndividualResult`. */
export interface StateIndividualResult {
  readonly contract: typeof STATE_TAX_CONTRACT;
  readonly stateCode: string;
  readonly formId: string;
  readonly taxYear: TaxYear;
  readonly packStatus: PackStatus;
  readonly hasIndividualIncomeTax: boolean;
  readonly stateAgiCents: Cents;
  readonly stateDeductionCents: Cents;
  readonly stateTaxableIncomeCents: Cents;
  readonly stateTaxCents: Cents;
  readonly stateWithholdingAndPaymentsCents: Cents;
  readonly refundCents: Cents;
  readonly amountOwedCents: Cents;
  readonly sourceUrl: string;
  readonly notes: readonly string[];
}

/** Type `StateBusinessInput`. */
export interface StateBusinessInput {
  readonly taxYear: TaxYear;
  readonly entityType: 'c-corp' | 's-corp' | 'partnership' | 'llc' | 'bank';
  readonly grossReceiptsCents: Cents;
  readonly netIncomeCents: Cents;
  readonly netWorthOrAssetsCents?: Cents;
  readonly compensationAndInterestBaseCents?: Cents; // e.g. NH BET enterprise value base
  readonly naicsCategory?: 'retail-wholesale' | 'service' | 'other';
  readonly estimatedPaymentsCents?: Cents;
}

/** Type `StateBusinessResult`. */
export interface StateBusinessResult {
  readonly contract: typeof STATE_TAX_CONTRACT;
  readonly stateCode: string;
  readonly formId: string;
  readonly taxYear: TaxYear;
  readonly packStatus: PackStatus;
  readonly incomeOrExciseTaxCents: Cents;
  readonly franchiseOrGrossReceiptsTaxCents: Cents;
  readonly totalStateBusinessTaxCents: Cents;
  readonly amountOwedCents: Cents;
  readonly refundCents: Cents;
  readonly additionalFormsRequired: readonly string[];
  readonly sourceUrl: string;
  readonly notes: readonly string[];
}

/** Type `StateCatalogEntry`. */
export interface StateCatalogEntry {
  readonly stateCode: string;
  readonly name: string;
  readonly wave: StateWave;
  readonly hasIndividualIncomeTax: boolean;
  readonly individualForm: string;
  readonly individualTopRate2025: string;
  readonly businessForms: readonly string[];
  readonly businessTaxSummary: string;
  readonly dorUrl: string;
}

/** Type `StateTaxPlugin`. */
export interface StateTaxPlugin {
  readonly contract: typeof STATE_TAX_CONTRACT;
  readonly stateCode: string;
  readonly name: string;
  readonly wave: StateWave;
  readonly computeIndividual: (input: StateIndividualInput) => StateIndividualResult;
  readonly computeBusiness: (input: StateBusinessInput) => StateBusinessResult;
}
