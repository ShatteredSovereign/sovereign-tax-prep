/**
 * Glass-Box Tax Calculation Worksheets, Governed Overrides, 3-Tier Review Tickmarks,
 * Cell Review Notes, Zero-PII Override Support Packages, and Live-Formula .xlsx Export.
 */
export type {
  PreparerRole,
  OverrideReviewStatus,
  WorksheetSourceRef,
  WorksheetRow,
  GovernedOverride,
  OverrideInput,
  CalculationWorksheet,
  OverrideReportEntry,
  OverrideReport,
  WorksheetBundle,
  ZeroPiiSupportHeader,
  ScrubbedOverrideDiagnostic,
  OverrideSupportPackage,
} from './types.ts';
export {
  isPartnerRole,
  assertPreparerRole,
  createGovernedOverride,
  approveOverride,
  revertOverride,
  detectCircularDependencies,
  indexActiveOverrides,
  buildOverrideReport,
  formatOverrideReportCsv,
} from './overrides.ts';
export {
  buildForm1040Worksheets,
  type Build1040WorksheetsOptions,
} from './builders-1040.ts';
export {
  buildBusinessWorksheets,
  type BuildBusinessWorksheetsOptions,
} from './builders-business.ts';
export {
  redactPiiForSupport,
  buildOverrideSupportPackage,
  type BuildSupportPackageOptions,
} from './support-package.ts';
export {
  assertReviewTier,
  assertCellNoteStatus,
  makeTargetKey,
  toggleReviewTickmark,
  evaluateTickmarksForStaleness,
  createCellReviewNote,
  addCellReviewNoteReply,
  updateCellReviewNoteStatus,
  buildReviewSummary,
  type ReviewTier,
  type CellNoteStatus,
  type ReviewTickmark,
  type CellReviewNoteReply,
  type CellReviewNote,
  type ToggleTickmarkInput,
  type CreateCellNoteInput,
  type AddCellNoteReplyInput,
  type ReviewSummary,
} from './review.ts';
export {
  exportWorksheetsToXlsx,
  packSpreadsheetSheets,
  readXlsxArchiveEntries,
} from './xlsx-export.ts';
