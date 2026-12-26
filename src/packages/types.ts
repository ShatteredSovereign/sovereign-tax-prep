/**
 * Types for CPA Client Delivery Package, Accountant Copy, and Government Copy.
 */
import type { Cents } from '../core/money.ts';
import type { BusinessReturnResult } from '../federal/business.ts';
import type { CalculationTraceEntry, Form1040Result, TaxDiagnostic } from '../federal/types.ts';
import type { StateIndividualResult } from '../states/types.ts';

import type {
  GovernmentAttachmentItem,
  GovernmentMailingSlip,
  InternalFirmWorkpapers,
} from './internal-types.ts';

/** Package kind selector for CLI and API consumers. */
export type DeliveryPackageType = 'client' | 'accountant' | 'government';

/** Output format for delivery package rendering. */
export type DeliveryPackageFormat = 'json' | 'html';

/** Firm branding header input for transmittal letters and binders. */
export interface FirmHeaderInput {
  readonly name: string;
  readonly addressLines: readonly string[];
  readonly phone: string;
  readonly email: string;
  readonly domain: string;
  readonly preparerName?: string;
}

/** Sanitized firm header with bare domain (no protocol prefix). */
export interface FirmHeader {
  readonly name: string;
  readonly addressLines: readonly string[];
  readonly phone: string;
  readonly email: string;
  readonly domain: string;
  readonly preparerName: string;
}

/** Unmasked bank account input; masked immediately to last-4 digits. */
export interface BankAccountSummaryInput {
  readonly routingNumber: string;
  readonly accountNumber: string;
  readonly accountType: 'checking' | 'savings';
  readonly transferType: 'direct-deposit' | 'direct-debit';
  readonly amountCents: Cents;
}

/** Masked bank confirmation (last-4 only). */
export interface MaskedBankAccount {
  readonly routingMasked: string;
  readonly accountMasked: string;
  readonly accountType: 'checking' | 'savings';
  readonly transferType: 'direct-deposit' | 'direct-debit';
  readonly amountCents: Cents;
}

/** Prior-year return summary for side-by-side two-year comparison. */
export interface PriorYearTaxSummary {
  readonly taxYear: number;
  readonly totalIncomeCents: Cents;
  readonly agiCents: Cents;
  readonly deductionsCents: Cents;
  readonly taxableIncomeCents: Cents;
  readonly totalTaxCents: Cents;
  readonly totalPaymentsCents: Cents;
  readonly refundCents: Cents;
  readonly amountOwedCents: Cents;
  readonly effectiveRateBps?: number;
  readonly marginalRateBps?: number;
}

/** Single row in the two-year comparison table (integer cents & bps). */
export interface TwoYearComparisonRow {
  readonly metric: string;
  readonly priorYearCents: Cents | null;
  readonly currentYearCents: Cents;
  readonly varianceCents: Cents | null;
  readonly varianceBps: number | null;
}

/** Two-year tax summary comparison block. */
export interface TwoYearComparison {
  readonly priorTaxYear: number | null;
  readonly currentTaxYear: number;
  readonly rows: readonly TwoYearComparisonRow[];
  readonly priorEffectiveRateBps: number | null;
  readonly currentEffectiveRateBps: number;
  readonly priorMarginalRateBps: number | null;
  readonly currentMarginalRateBps: number;
}

/** Front-page client action checklist item. */
export interface ActionChecklistItem {
  readonly id: string;
  readonly category: 'sign' | 'pay' | 'mail' | 'review' | 'estimated-tax';
  readonly title: string;
  readonly description: string;
  readonly dueDate: string;
  readonly amountCents: Cents | null;
  readonly status: 'required' | 'optional' | 'completed';
}

/** Transmittal / cover letter for the Client Delivery Package. */
export interface TransmittalLetter {
  readonly firm: FirmHeader;
  readonly taxYear: number;
  readonly taxpayerName: string;
  readonly taxpayerTinMasked: string;
  readonly filingStatus: string;
  readonly entityType: '1040' | '1120-S' | '1065' | '1120';
  readonly outcomeType: 'refund' | 'balance-due' | 'even';
  readonly outcomeAmountCents: Cents;
  readonly filingDueDate: string;
  readonly paymentDueDate: string;
  readonly deliveryMethod: 'e-file' | 'paper-mail';
  readonly instructions: readonly string[];
  readonly bankConfirmation: MaskedBankAccount | null;
  readonly estimatedTaxSummary: string;
  readonly closingSignOff: string;
}

/** Signature authorization form item (Form 8879 / state e-file auth). */
export interface SignatureAuthorizationItem {
  readonly jurisdiction: string;
  readonly form: string;
  readonly title: string;
  readonly required: boolean;
  readonly status: 'pending-signature' | 'signed' | 'not-required';
  readonly instructions: string;
}

/** Payment or estimated tax voucher item (1040-V, 1040-ES, state vouchers). */
export interface PaymentVoucherItem {
  readonly jurisdiction: string;
  readonly form: string;
  readonly quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4' | null;
  readonly dueDate: string;
  readonly amountCents: Cents;
  readonly payableTo: string;
  readonly mailingAddress: readonly string[];
  readonly memo: string;
}

/** Bundled signature forms, balance-due vouchers, and estimated tax vouchers. */
export interface SignatureAndPaymentPacket {
  readonly signatureForms: readonly SignatureAuthorizationItem[];
  readonly balanceDueVouchers: readonly PaymentVoucherItem[];
  readonly estimatedTaxVouchers: readonly PaymentVoucherItem[];
}

/** Single carryforward item rolling into the next tax year. */
export interface CarryforwardItem {
  readonly category: 'nol' | 'capital-loss' | 'charitable' | 'passive-loss' | 'amt-credit' | 'depreciation' | 'qbi-loss' | 'ira-basis';
  readonly label: string;
  readonly amountCents: Cents;
  readonly irsReference: string;
  readonly notes: string;
}

/** Carryforward summary sheet for next tax year. */
export interface CarryforwardSummary {
  readonly fromTaxYear: number;
  readonly toTaxYear: number;
  readonly items: readonly CarryforwardItem[];
  readonly totalCarryforwardCents: Cents;
}

/** Extra carryforward inputs beyond core Form 1040 SALY fields. */
export interface CarryforwardExtraInput {
  readonly nolCarryforwardCents?: Cents;
  readonly charitableCarryforwardCents?: Cents;
  readonly passiveActivityLossCents?: Cents;
  readonly amtCreditCarryforwardCents?: Cents;
}

/** Owner basis/at-risk context for a single K-1 packet. */
export interface OwnerBasisInput {
  readonly beginningBasisCents: Cents;
  readonly endingBasisCents: Cents;
  readonly atRiskAmountCents: Cents;
}

/** Strictly isolated Schedule K-1 owner distribution packet. */
export interface K1OwnerPacket {
  readonly packetType: 'k1-owner-packet';
  readonly taxYear: number;
  readonly entityForm: '1120-S' | '1065';
  readonly entityName: string;
  readonly entityEinMasked: string;
  readonly ownerName: string;
  readonly ownerTinMasked: string;
  readonly ownershipBps: number;
  readonly ownershipPercentLabel: string;
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly interestIncomeCents: Cents;
  readonly dividendsCents: Cents;
  readonly guaranteedPaymentsCents: Cents;
  readonly selfEmploymentEarningsCents: Cents;
  readonly distributionsCents: Cents;
  readonly basisAndAtRisk: OwnerBasisInput | null;
  readonly ownerFilingInstructions: readonly string[];
}

/** Optional fee/invoice summary linkable from sovereign-time-billing. */
export interface FeeInvoiceSummary {
  readonly invoiceNumber: string;
  readonly issuedDate: string;
  readonly dueDate: string;
  readonly amountCents: Cents;
  readonly status: 'paid' | 'due' | 'included-in-retainer';
  readonly billingRef?: string;
}

/** Return copy section included inside Client Delivery Package. */
export interface ReturnCopySection {
  readonly watermark: string;
  readonly tinMasked: boolean;
  readonly taxpayerName: string;
  readonly taxpayerTin: string;
  readonly federalForm: string;
  readonly filingStatus: string;
  readonly federalLines: readonly CalculationTraceEntry[];
  readonly stateReturn: StateIndividualResult | null;
}

export type {
  CellReviewNoteEntry,
  GovernmentAttachmentItem,
  GovernmentMailingSlip,
  InternalFirmWorkpapers,
  MefAcceptanceReceipt,
  OverrideAuditEntry,
  ResearchMemoRef,
  ReviewTickmarkEntry,
  WorkpaperIndexEntry,
} from './internal-types.ts';

/** Complete CPA Client Delivery Package. */
export interface ClientDeliveryPackage {
  readonly packageType: 'client-delivery-package';
  readonly copyType: 'client-copy';
  readonly watermark: 'CLIENT COPY — DO NOT FILE';
  readonly taxYear: number;
  readonly generatedAt: string;
  readonly sectionOrder: readonly string[];
  readonly transmittalLetter: TransmittalLetter;
  readonly actionChecklist: readonly ActionChecklistItem[];
  readonly twoYearComparison: TwoYearComparison;
  readonly signatureAndPaymentPacket: SignatureAndPaymentPacket;
  readonly returnCopy: ReturnCopySection;
  readonly carryforwardSummary: CarryforwardSummary;
  readonly k1OwnerPackets: readonly K1OwnerPacket[];
  readonly feeInvoiceSummary: FeeInvoiceSummary | null;
}

/** Complete CPA Accountant Copy (Firm Permanent File). */
export interface AccountantCopyPackage {
  readonly packageType: 'accountant-copy-package';
  readonly copyType: 'accountant-preparer-copy';
  readonly watermark: 'ACCOUNTANT COPY — INTERNAL FIRM PERMANENT FILE';
  readonly taxYear: number;
  readonly generatedAt: string;
  readonly sectionOrder: readonly string[];
  readonly clientPackage: ClientDeliveryPackage;
  readonly internalWorkpapers: InternalFirmWorkpapers;
  readonly diagnostics: readonly TaxDiagnostic[];
  readonly cpaReviewChecklist: readonly string[];
  readonly packStatus: string;
  readonly sourceAuthority: string;
}

/** Clean Government Paper-Filing Copy (zero watermarks, zero internal data). */
export interface GovernmentCopyPackage {
  readonly packageType: 'government-copy-package';
  readonly copyType: 'government-copy';
  readonly watermark: null;
  readonly taxYear: number;
  readonly generatedAt: string;
  readonly sectionOrder: readonly string[];
  readonly taxpayerName: string;
  readonly taxpayerTin: string;
  readonly filingStatus: string;
  readonly filingOrderForms: readonly string[];
  readonly returnLines: readonly CalculationTraceEntry[];
  readonly stateReturn: StateIndividualResult | null;
  readonly requiredAttachments: readonly GovernmentAttachmentItem[];
  readonly mailingSlips: readonly GovernmentMailingSlip[];
}

/** Union of all three delivery package types. */
export type AnyDeliveryPackage = ClientDeliveryPackage | AccountantCopyPackage | GovernmentCopyPackage;

/** Shared input to assemble Client, Accountant, or Government packages. */
export interface DeliveryPackageInput {
  readonly federal: Form1040Result;
  readonly state?: StateIndividualResult;
  readonly business?: BusinessReturnResult;
  readonly taxpayerName: string;
  readonly taxpayerTin: string;
  readonly deliveryMethod?: 'e-file' | 'paper-mail';
  readonly firm?: FirmHeaderInput;
  readonly priorYear?: PriorYearTaxSummary;
  readonly bankAccount?: BankAccountSummaryInput;
  readonly maskTin?: boolean;
  readonly estimatedTaxQuarterCents?: readonly Cents[];
  readonly carryforwardsExtra?: CarryforwardExtraInput;
  readonly k1BasisByOwner?: ReadonlyMap<string, OwnerBasisInput>;
  readonly feeInvoice?: FeeInvoiceSummary;
  readonly internalWorkpapers?: Partial<InternalFirmWorkpapers>;
  readonly generatedAt?: string;
}
