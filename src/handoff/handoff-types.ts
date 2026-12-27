/**
 * Shared types for sealed sovereign.tax-handoff.v1 import and computation.
 */
import type { Cents } from '../core/money.ts';
import type { FilingMode, Form1040Input, Form1040Result, TaxpayerIdentity, W2Input } from '../federal/types.ts';
import type { EntityProfile } from '../profile/entity-profile-types.ts';
import type { StateIndividualResult } from '../states/types.ts';
import type { TaxYear } from '../tax-packs/registry.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { HandoffBusinessComputation } from './handoff-business.ts';
import type { HandoffIdentity } from './handoff-identity.ts';
import type { HandoffReturnForm } from './handoff-route.ts';
import { TAX_HANDOFF_SCHEMA_VERSION } from './seal.ts';

export type { HandoffReturnForm };

/** Serialized 6-column trial balance row inside sovereign.tax-handoff.v1. */
export interface TaxHandoffTrialBalanceRow {
  readonly account: string;
  readonly name: string;
  readonly class: string;
  readonly unadjusted: string;
  readonly aje: string;
  readonly rje: string;
  readonly tje: string;
  readonly adjusted: string;
  readonly tax: string;
}

/** Account-to-tax-line mapping carried in sovereign.tax-handoff.v1. */
export interface TaxHandoffLineMapping {
  readonly account: string;
  readonly taxLine: string;
}

/** Validated shape of a sealed sovereign.tax-handoff.v1 contract. */
export interface SealedTaxHandoffContract {
  readonly schemaVersion: typeof TAX_HANDOFF_SCHEMA_VERSION;
  readonly tier: string;
  readonly entity: { readonly name: string; readonly ein?: string };
  readonly taxYear: TaxYear;
  readonly generatedAt: string;
  readonly booksHeadHash: string;
  readonly sixColumnTrialBalance: {
    readonly asOf: string | null;
    readonly unadjustedBalanced: boolean;
    readonly adjustedBalanced: boolean;
    readonly taxBalanced: boolean;
    readonly rows: readonly TaxHandoffTrialBalanceRow[];
  };
  readonly taxLineMappings: readonly TaxHandoffLineMapping[];
  readonly integrity: {
    readonly algorithm: 'rfc8785-sha256';
    readonly payloadSha256: string;
  };
}

/** Options for converting a verified tax handoff into a return input. */
export interface TaxHandoffImportOptions {
  readonly filingStatus?: FilingStatus;
  readonly filingMode?: FilingMode;
  readonly taxpayer?: TaxpayerIdentity;
  readonly principalBusinessCode?: string;
  readonly isSstb?: boolean;
  readonly stateCode?: string;
  readonly w2s?: readonly W2Input[];
  readonly stateWithheldCents?: Cents;
  readonly form?: string;
  readonly entityProfile?: EntityProfile;
}

/** Schedule C tie-out summary derived from the 6-column tax trial balance. */
export interface TaxHandoffScheduleCSummary {
  readonly businessName: string;
  readonly grossReceiptsCents: Cents;
  readonly returnsAndAllowancesCents: Cents;
  readonly costOfGoodsSoldCents: Cents;
  readonly operatingExpensesCents: Cents;
  readonly netProfitCents: Cents;
  readonly mappedLineCount: number;
}

/** Verified tax handoff mapped into sovereign-tax-prep return input structures. */
export interface ImportedTaxHandoff {
  readonly schemaVersion: typeof TAX_HANDOFF_SCHEMA_VERSION;
  readonly verifiedSealSha256: string;
  readonly booksHeadHash: string;
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly form: HandoffReturnForm;
  readonly entityType: string;
  readonly identity: HandoffIdentity;
  readonly missingFields: readonly string[];
  readonly warnings: readonly string[];
  readonly scheduleCSummary: TaxHandoffScheduleCSummary;
  readonly form1040Input?: Form1040Input;
  readonly business?: HandoffBusinessComputation;
}

interface TaxHandoffBundleBase {
  readonly entityType: string;
  readonly missingFields: readonly string[];
  readonly warnings: readonly string[];
  readonly handoff: ImportedTaxHandoff;
}

/** Form 1040 bundle computed from a sealed tax handoff. */
export interface TaxHandoff1040Bundle extends TaxHandoffBundleBase {
  readonly form: '1040';
  readonly selfEmploymentTaxCents: number;
  readonly federal: Form1040Result;
  readonly state: StateIndividualResult | null;
  readonly input: Form1040Input;
}

/** Entity-return bundle computed from a sealed tax handoff. */
export interface TaxHandoffBusinessBundle extends TaxHandoffBundleBase {
  readonly form: '1120-S' | '1065' | '1120';
  readonly selfEmploymentTaxCents: 0;
  readonly federal: HandoffBusinessComputation['result'];
  readonly state: null;
  readonly input: HandoffBusinessComputation['input'];
  readonly scheduleL: HandoffBusinessComputation['scheduleL'];
  readonly scheduleK: HandoffBusinessComputation['scheduleK'];
}

/** Combined Federal + optional State return computed from a sealed tax handoff. */
export type TaxHandoffReturnBundle = TaxHandoff1040Bundle | TaxHandoffBusinessBundle;
