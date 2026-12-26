/**
 * CPA Delivery Packages: Client Delivery Package, Accountant Copy, and Government Copy.
 */
export {
  buildAccountantCopyPackage,
  buildCarryforwardSummary,
  buildClientDeliveryPackage,
  buildGovernmentCopyPackage,
} from './builders.ts';
export {
  buildTwoYearComparison,
  computeEffectiveRateBps,
  computeMarginalRateBps,
  computeVarianceBps,
} from './comparison.ts';
export { buildK1OwnerPackets } from './k1-packets.ts';
export {
  escapeHtml,
  formatBpsPercent,
  maskBankAccount,
  maskTin,
  normalizeBareDomain,
  sanitizeFirmHeader,
} from './masking.ts';
export { renderPackageHtml } from './render-html.ts';
export { renderK1OwnerHtmlSection } from './render-sections.ts';
export {
  buildGovernmentMailingSlips,
  buildSignatureAndPaymentPacket,
  getFilingDueDate,
  splitQuarterlyCents,
} from './vouchers.ts';
export type {
  AccountantCopyPackage,
  ActionChecklistItem,
  AnyDeliveryPackage,
  BankAccountSummaryInput,
  CarryforwardExtraInput,
  CarryforwardItem,
  CarryforwardSummary,
  CellReviewNoteEntry,
  ClientDeliveryPackage,
  DeliveryPackageFormat,
  DeliveryPackageInput,
  DeliveryPackageType,
  FeeInvoiceSummary,
  FirmHeader,
  FirmHeaderInput,
  GovernmentAttachmentItem,
  GovernmentCopyPackage,
  GovernmentMailingSlip,
  InternalFirmWorkpapers,
  K1OwnerPacket,
  MaskedBankAccount,
  MefAcceptanceReceipt,
  OverrideAuditEntry,
  OwnerBasisInput,
  PaymentVoucherItem,
  PriorYearTaxSummary,
  ResearchMemoRef,
  ReturnCopySection,
  ReviewTickmarkEntry,
  SignatureAndPaymentPacket,
  SignatureAuthorizationItem,
  TransmittalLetter,
  TwoYearComparison,
  TwoYearComparisonRow,
  WorkpaperIndexEntry,
} from './types.ts';
