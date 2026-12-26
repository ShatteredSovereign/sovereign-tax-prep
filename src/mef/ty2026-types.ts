/**
 * Types for TY 2026 IRS MeF Form 1040 (2026v5.0 / 2026v5.1) and Form 4868 (2026v4.0)
 * XML generation, preflight validation, and ZIP packaging.
 */
import type { Cents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type { FilingSecurityInput } from './filing-security.ts';
import type { MefBinaryAttachment, MefZipPackageResult } from './package-zip.ts';
import type { Irs1040SchemaVersion } from './schema-version.ts';
import type { MefSoftwareConfig, MefValidationIssue } from './types.ts';

/** Form W-2G gambling winnings input for ATS / TY 2026 MeF XML. */
export interface MefW2GInput {
  readonly payerName: string;
  readonly payerEin: string;
  readonly grossWinningsCents: Cents;
  readonly federalWithheldCents: Cents;
  readonly wagerTypeTxt?: string;
}

/** Form 5695 Residential Energy Credit supplemental data. */
export interface MefForm5695Input {
  readonly priorYearCarryforwardCents: Cents;
  readonly currentYearQualifiedCostsCents: Cents;
  readonly creditCents: Cents;
}

/** Schedule H Household Employment Taxes supplemental data. */
export interface MefScheduleHInput {
  readonly employerEin: string;
  readonly totalCashWagesCents: Cents;
  readonly householdEmploymentTaxCents: Cents;
}

/** Form 8283 Noncash Charitable Contributions supplemental data. */
export interface MefForm8283Input {
  readonly doneeName: string;
  readonly propertyDescription: string;
  readonly fairMarketValueCents: Cents;
}

/** Schedule F Profit or Loss From Farming supplemental data. */
export interface MefScheduleFInput {
  readonly principalProductTxt: string;
  readonly grossFarmIncomeCents: Cents;
  readonly totalFarmExpensesCents: Cents;
  readonly netFarmProfitCents: Cents;
}

/** Form 4835 Farm Rental Income and Expenses supplemental data. */
export interface MefForm4835Input {
  readonly grossFarmRentalIncomeCents: Cents;
  readonly totalExpensesCents: Cents;
  readonly netFarmRentalIncomeCents: Cents;
}

/** Form 2441 Child and Dependent Care Expenses supplemental data. */
export interface MefForm2441Input {
  readonly careProviderName: string;
  readonly careProviderTin: string;
  readonly qualifiedExpensesCents: Cents;
  readonly creditCents: Cents;
}

/** Form 8863 Education Credits supplemental data. */
export interface MefForm8863Input {
  readonly institutionName: string;
  readonly qualifiedTuitionCents: Cents;
  readonly refundableCreditCents: Cents;
  readonly nonrefundableCreditCents: Cents;
}

/** Form 8888 Split Refund Allocation entry. */
export interface MefForm8888Allocation {
  readonly routingTransitNum: string;
  readonly bankAccountNum: string;
  readonly accountTypeCd: '1' | '2'; // 1 = Checking, 2 = Savings
  readonly refundAmountCents: Cents;
}

/** Form 1062 supplemental data (XML or PDF attachment mode per spec §1.4). */
export interface MefForm1062Input {
  readonly mode: 'xml' | 'pdf-attachment';
  readonly electionDescription?: string;
  readonly deferredGainCents?: Cents;
  readonly pdfFileName?: string;
}

/** Optional supplemental schedules/forms beyond base Form1040Input (ATS Scenarios 1–6). */
export interface Ty2026SupplementalForms {
  readonly w2gList?: readonly MefW2GInput[];
  readonly scheduleH?: MefScheduleHInput;
  readonly form5695?: MefForm5695Input;
  readonly form8283?: readonly MefForm8283Input[];
  readonly scheduleF?: MefScheduleFInput;
  readonly form4835?: MefForm4835Input;
  readonly form2441?: MefForm2441Input;
  readonly form8862Required?: boolean;
  readonly form8863?: MefForm8863Input;
  readonly schedule3ACreditCents?: Cents;
  readonly form8888?: readonly MefForm8888Allocation[];
  readonly form1062?: MefForm1062Input;
  readonly primaryIpPin?: string;
  readonly spouseIpPin?: string;
}

/** Input for generating a complete TY 2026 IRS Form 1040 MeF submission package. */
export interface Ty2026Form1040MefInput {
  readonly submissionId: string;
  readonly schemaVersion?: Irs1040SchemaVersion;
  readonly returnTimestamp: string;
  readonly signatureDate: string;
  readonly originatorType: 'ERO' | 'OnlineFiler';
  readonly software: MefSoftwareConfig;
  readonly filingSecurity: FilingSecurityInput;
  readonly returnInput: Form1040Input;
  readonly returnResult?: Form1040Result;
  readonly supplemental?: Ty2026SupplementalForms;
  readonly attachments?: readonly MefBinaryAttachment[];
}

/** Electronic Funds Withdrawal (EFW) payment block for Form 4868 (ATS Scenario 7). */
export interface Form4868PaymentInput {
  readonly routingTransitNum: string;
  readonly bankAccountNum: string;
  readonly accountTypeCd: '1' | '2'; // 1 = Checking, 2 = Savings
  readonly paymentAmountCents: Cents;
  readonly requestedPaymentDt: string; // YYYY-MM-DD
  readonly taxpayerDaytimePhoneNum: string;
}

/** Input for generating a TY 2026 IRS Form 4868 Extension MeF submission package (2026v4.0). */
export interface Ty2026Form4868MefInput {
  readonly submissionId: string;
  readonly returnTimestamp: string;
  readonly originatorType: 'ERO' | 'OnlineFiler';
  readonly software: MefSoftwareConfig;
  readonly filingSecurity: FilingSecurityInput;
  readonly primaryTaxpayer: Form1040Input['taxpayer'];
  readonly spouse?: Form1040Input['spouse'];
  readonly totalTaxLiabilityCents: Cents;
  readonly totalPaymentsCents: Cents;
  readonly balanceDueCents: Cents;
  readonly payment?: Form4868PaymentInput;
}

/** Generated TY 2026 IRS MeF submission bundle (XML + Manifest + ZIP + Preflight issues). */
export interface Ty2026MefSubmissionResult {
  readonly valid: boolean;
  readonly submissionId: string;
  readonly formFamily: '1040' | '4868';
  readonly returnVersion: string;
  readonly taxYear: 2026;
  readonly documentCount: number;
  readonly binaryAttachmentCount: number;
  readonly manifestXml: string;
  readonly submissionXml: string;
  readonly submissionSha256: string;
  readonly zipPackage?: MefZipPackageResult;
  readonly issues: readonly MefValidationIssue[];
}
