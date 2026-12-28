/**
 * sovereign-tax-prep explicit public API surface.
 */
export { TaxPrepError, fail, type TaxPrepErrorCode } from './core/errors.ts';
export { assertCents, dollars, toWholeDollars, roundToDollarCents, applyRateBps, sumCents, clampMinZero,
  computeBracketTax, formatUsd, type Cents, type RateBracket,
} from './core/money.ts';
export { sanitizeText, neutralizeSpreadsheetCell, assertSafeJsonObject } from './core/sanitizer.ts';
export { assertNotSymlink, assertContainedPath, ensureSafeDir, writeTextAtomic, writeBytesAtomic, writeJsonAtomic,
  readSafeTextOrNull, readSafeBytesOrNull, readJsonFileOrNull,
} from './storage/fs-atomic.ts';
export { SOVEREIGN_MODULE_CONTRACT, TAX_PREP_CONTRACT_TAG, TAX_PREP_MODULE_ID, TAX_PREP_MODULE_MANIFEST,
  createStandaloneContext, resolveTaxPrepStorageDir, type ContextSeatRole, type SuiteContextState,
  type SovereignModuleManifest,
} from './module/contract.ts';
export { TERMS_VERSION, TERMS_ENTITY, BUNDLED_TERMS_TEXT, computeTermsHash, recordTermsAcceptance, checkTermsStatus,
  assertTermsAccepted, type TermsAcceptanceRecord, type TermsStatus,
} from './compliance/terms.ts';
export { PRE_FILING_STATEMENT, createPreFilingAttestation, verifyPreFilingAttestation, evaluateIrc7216Warning,
  type PreFilingAttestation, type CreateAttestationInput, type Irc7216WarningResult,
} from './compliance/attestation.ts';
export { getFederalTaxPack, listFederalTaxPacks, type FederalTaxPack, type FormPackMeta, type TaxYear } from './tax-packs/registry.ts';
export type { FilingStatus, PackStatus, EitcTier, SaversCreditTier } from './tax-packs/types.ts';
export type { FilingMode, SelfSelectPinSignature, PaidPreparerCredentials, TaxpayerIdentity, DependentInput, W2Input,
  Form1099Int, Form1099Div, Form1099B, Form1099Nec, Form1099R, ScheduleK1Input, Form5498Input,
  FixedAssetDepreciationInput, ScheduleCInput, ScheduleEPropertyInput, ScheduleAInput, Form8606Input,
  PriorYearSalyInfo, Form1040Input, CalculationTraceEntry, TaxDiagnostic, SalyCarryforwards, Form1040Result,
  OpenSecurityLotInput, Form8582Input, Form6781Input,
} from './federal/types.ts';
export { computeForm1040 } from './federal/form1040.ts';
export { computeScheduleF, type ScheduleFInput, type ScheduleFResult } from './federal/schedule-f.ts';
export { computeForm6251, type Form6251Input, type Form6251Result } from './federal/form-6251.ts'; export { computeForm8995A, type Form8995AResult, type QbiActivityInput, type QbiActivityResult } from './federal/form-8995-a.ts';
export { computeQbiDeduction, computeScheduleSe, computeIrsTaxTableTax, computeRegularAndLtcgTax, computeForeignTaxCredit, computeNiit, computeAdditionalMedicareTax } from './federal/schedules-tax.ts';
export { computeSaversCredit, computeCtcAndActc, computeDeduction, computeEitc, computeSeniorDeduction, computeSeniorDeductionMagiCents, form1040QbiDeductionLine, form1040SeniorDeductionLine, form1040SeniorWorksheetId, schedule1ASeniorDeductionLine, type Form1040DeductionLine } from './federal/schedules-credits.ts';
export { parseChangelogMarkdown, parseGitHubReleases, type ChangelogGroup, type ChangelogRelease, type GitHubReleaseLike } from './support/changelog-parse.ts';
export { computeChangelogDelta, changelogDeltaHasNotes, formatChangelogDelta, type ChangelogDelta, type ChangelogDeltaFormat } from './support/changelog-delta.ts';
export { isVaultPath, markVersionSeen, readLastSeenVersion, shouldShowWhatsNew, type WhatsNewStateFile } from './support/whats-new-state.ts';
export { compareSemver, normalizeVersion } from './support/semver.ts';
export { computeForm1120S, computeForm1065, computeForm1120, type BusinessIncomeInput, type BusinessReturnResult, type GeneratedK1, type OwnerShareInput, type Form7203Result, type PartnerBasisResult, type ScheduleLColumnInput, type ScheduleLResult, type ScheduleM2Input, type ScheduleM2Result } from './federal/business.ts';
export { computeForm8582, computeSpecialAllowanceCents, type Form8582Result } from './federal/form-8582.ts';
export { allocateByOwnershipBps } from './federal/k1-allocation.ts';
export { computeForm6781, splitSection1256GainLoss, type Form6781Result } from './federal/form-6781.ts';
export {
  detectWashSales,
  lotHasBrokerReportedWashSale,
  normalizeSecurityDescription,
  securitiesAreSubstantiallyIdentical,
  type WashSaleResult,
  type Form8949AdjustedRow,
  type Form8949AdjustmentCode,
  type SecurityIdentity,
} from './federal/wash-sales.ts';
export { executeCompareCommand, type ReturnCompareResult, type ReturnCompareRow } from './cli/compare-command.ts';
export { STATE_TAX_CONTRACT, type StateWave, type StateIndividualInput, type StateIndividualResult,
  type StateBusinessInput, type StateBusinessResult, type StateCatalogEntry, type StateTaxPlugin,
} from './states/types.ts';
export { LOUISIANA_STATE_PLUGIN } from './states/louisiana.ts';
export { STATE_CATALOG, registerStatePlugin, getStatePlugin, listImplementedStateCodes, listAllStates } from './states/catalog.ts';
export { IRS_KBA_MAX_ATTEMPTS, createEsignPacket, signInPersonWithPhotoId, runRemoteKbaAttempt,
} from './esign/engine.ts';
export type { AuthorizationFormType, SignerVerificationMethod, EsignPacketStatus, InPersonPhotoIdRecord,
  KbaAnswerSubmission, KbaVerificationOutcome, KbaAdapter, Pub1345AuditEntry, EsignPacket,
} from './esign/types.ts';
export { escapeXml, isValidSsn, isValidEin, isValidPtin, isValidPin5, validateMef1040, generateMef1040Xml,
  generateMefBusinessXml, transmitMefReturn,
} from './mef/generator.ts';
export type { MefSoftwareConfig, MefValidationIssue, MefGenerationResult, MefTransmissionReceipt,
  MefTransmitterAdapter,
} from './mef/types.ts';
export { generateClientCopy, generateAccountantCopy, type ClientCopyPacket, type AccountantCopyPacket } from './reports/copies.ts';
export { renderPrintableReturnHtml } from './reports/printable.ts';
export { assertLoopbackHost, startLocalUiServer, type StartLocalUiOptions, type StartedUiServer,
} from './ui/server.ts';
export { ENTITY_PROFILE_SCHEMA_VERSION, MAX_ENTITY_PROFILE_BYTES, DEFAULT_FISCAL_YEAR_END, DEFAULT_ACCOUNTING_METHOD,
  type EntityProfile, type MaskedEntityProfile, type EntityProfileRawDoc,
  type EntityProfileAutofill, type EntityProfileAddress, type EntityProfileOwner, type EntityProfileEntityType,
  type EntityProfileAccountingMethod, type EntityProfileStateRegistration,
} from './profile/entity-profile-types.ts';
export { maskEntityTin, maskAccountNumber, parseEntityProfile, parseEntityProfileText, redactTinText } from './profile/entity-profile.ts';
export { maskEntityProfile, maskEntityProfileDocument, entityProfileAutofill, overlayForm1040FromEntityProfile } from './profile/entity-profile-apply.ts';
export { serializeEntityProfile, serializeEntityProfileEdit, writeEntityProfileFile } from './profile/entity-profile-write.ts';
export { readEntityProfileFile, readEntityProfileIfPresent, resolveEntityProfilePath } from './profile/read-entity-profile.ts';
export { assertSafeUiOpenUrl, planBrowserOpen, openLocalUiBrowser, type BrowserOpenPlan } from './cli/browser-open.ts';
export { SOVEREIGN_DARK_TOKENS, SOVEREIGN_LIGHT_TOKENS, TAX_PREP_TUTORIAL_STEPS, escapeHtml, renderSovereignEmblemSvg,
  type TaxPrepTutorialStep,
} from './ui/brand.ts';
export { renderWebUiHtml } from './ui/html.ts';
export { buildWorkspaceSnapshot, loadEngagements, loadStoredEsignPackets, saveEngagements, saveStoredEsignPackets,
  type EvaluatedEsignPacket, type PacketStatusBadge, type StoredEsignPacket, type WorkspaceSnapshot,
  type WorkspaceSnapshotOptions,
} from './ui/workspace-store.ts';
export { runCli, type CliIo } from './cli/main.ts';
export { EMBEDDED_LICENSE_PUBLIC_KEY, resolveLicensePublicKey } from './support/license-public-key.ts';
export {
  activateLicenseKey,
  getActiveLicenseStatus,
  licenseKeyFingerprint,
  LICENSE_PERPETUAL_NOTICE,
  type ActiveLicenseStatus,
} from './support/license-store.ts';
export {
  readVerifiedLicenseMeta,
  skuCoversTaxPrep,
  taxPrepGateFailure,
  updateWindowThrough,
  type ProductGateFailure,
  type VerifiedLicenseMeta,
} from './support/product-entitlement.ts';
export { verifyLicenseEntitlement } from './support/licensing.ts';
export { TAX_HANDOFF_SCHEMA_VERSION, verifyTaxHandoffSeal, importTaxHandoff,
  type TaxHandoffTrialBalanceRow, type TaxHandoffLineMapping, type SealedTaxHandoffContract,
  type TaxHandoffImportOptions, type TaxHandoffScheduleCSummary, type ImportedTaxHandoff, type TaxHandoffReturnBundle,
  type TaxHandoff1040Bundle, type TaxHandoffBusinessBundle, type HandoffReturnForm,
} from './handoff/import-tax-handoff.ts';
export { computeReturnFromTaxHandoff, buildHandoffWorkspaceDocument } from './handoff/handoff-compute.ts';
export { generateEngagementLetter, assertNoConsentSignatureLines,
} from './compliance/documents/generate-engagement.ts';
export { generate7216Consent, DEFAULT_CLOUD_AI_INFORMATION, DEFAULT_CLOUD_AI_PURPOSE, type GeneratedConsent,
} from './compliance/documents/generate-consent.ts';
export { generateGlbaPrivacyNotice, FULL_NOTICE_REQUIRED } from './compliance/documents/generate-glba.ts';
export { mandatoryPlan, mandatoryVariantFor, verifyMandatoryBlocks, offshoreStatementFor, type MandatoryPlan,
} from './compliance/documents/mandatory-blocks.ts';
export { MANDATORY_STATEMENTS, MANDATORY_STATEMENT_SHA256, verifyMandatoryStatementPins, sha256Hex,
} from './compliance/documents/verbatim.ts';
export { canonicalizeText, hasHiddenCharacters } from './compliance/documents/canonical.ts';
export { renderTemplate, type RenderContext, type TemplateValue } from './compliance/documents/render-template.ts';
export type { OutputFormat, TaxpayerKind, EngagementKind, ProviderId, FirmProfile, EngagementClient,
  ApiCostPassthrough, EngagementLetterInput, ConsentKind, DisclosureContext, MandatoryVariant, ConsentSelection,
  Consent7216Input, GlbaNoticeInput, GeneratedDocument,
} from './compliance/documents/types.ts';
export { evaluateConsent7216Gate, type GateRequest, type GateDecision, type GateDenyReason,
} from './compliance/consent/consent-gate.ts';
export { recordSignedConsent, revokeConsent, recordEngagementAcceptance, type RecordSignedConsentInput,
} from './compliance/consent/record-consent.ts';
export { loadLedger, appendLedgerEntry, type LoadedLedger } from './compliance/consent/consent-store.ts';
export { listConsentStatus, appendGateAudit, type ConsentStatusRow, type ConsentStatusBadge,
} from './compliance/consent/consent-status.ts';
export { canonicalJson, computeEntryHash, displayedTextHash, computeExpiresOn, LEDGER_GENESIS, type Consent7216Record,
  type ConsentSigner, type ConsentRevocation, type EngagementAcceptance, type LedgerEntry, type SignatureMethod,
} from './compliance/consent/consent-record.ts';
export { lookupProvider, listProviders, isLoopbackHost, normalizeRecipient, type ProviderDescriptor,
} from './compliance/consent/providers.ts';
export { SIGNING_KEYFILE_SCHEMA, SIGNING_RECORD_SCHEMA, SIGNING_LEDGER_SCHEMA, SIGNING_LEDGER_GENESIS,
  VALID_MILESTONE_TYPES, deriveKeyId, maskPtinLast4, summarizePreparerKeyfile, generatePreparerKeyfile,
  assertValidKeyfileStructure, decryptPreparerPrivateKey, rotatePreparerKey, signPayloadWithKeyfile,
  verifyPayloadSignature, savePreparerKeyfile, loadPreparerKeyfile, createEmptySignOffLedger,
  computeSignOffRecordHash, registerPreparerKey, revokePreparerKey, rotateLedgerPreparerKey, appendSignOffRecord,
  verifySignOffChain, verifyMilestoneSignOff, loadSignOffLedger, saveSignOffLedger, serializeSignOffRecordsJsonl,
  type MilestoneType, type KeyfileKdfParams, type KeyfileCipherParams, type PreparerKeyfile, type PreparerKeySummary,
  type GeneratePreparerKeyInput, type RotatePreparerKeyInput, type KeyRegistryEntry, type SignOffPayload,
  type SignOffRecord, type SignOffLedger, type AppendSignOffInput, type SignOffIssueCode,
  type SignOffVerificationIssue, type SignOffChainVerification, type MilestoneVerificationResult,
} from './signing/index.ts';
export { computeLaApportionmentRatio, computeLaIt540B, type LaResidencyStatus, type LaIt540BInput,
  type LaIt540BResult,
} from './states/la-it540b.ts';
export { isValidOfficeIp, hasUnsafeXmlText, buildMefEnvelopeXml, type MefSchemaVersion, type MefEnvelopeReturnType,
  type MefPreparerFirmInput, type MefFilerInput, type MefReturnSummaryInput, type MefSignOffGateInput,
  type MefConsentGateInput, type MefEnvelopeInput, type MefEnvelopeResult,
} from './mef/envelope.ts';
export { CLIENT_ESIGN_PACKET_SCHEMA, createClientEsignPacket, evaluateEfileSignaturePreflight, hashDocumentBytes,
  recordClientSignature, revokeClientEsignPacket, verifyClientEsignPacket, verifyEsignPacket,
  type ClientEsignDocumentKind, type ClientEsignPacket, type ClientEsignRevocation, type ClientEsignVerification,
  type ClientIdentityMethod, type ClientSignatureCertificate, type ClientSignerRole, type ClientSignerSlot,
  type CreateClientEsignPacketInput, type EfileSignaturePreflightInput, type EfileSignaturePreflightResult,
  type PractitionerPinFields, type RecordClientSignatureInput, type VerifyClientEsignOptions,
} from './esign/packet-api.ts';
export { DEADLINE_RETURN_TYPES, DEFAULT_DOCUMENT_LABELS, STAGE_TRANSITIONS, addChecklistItem,
  adjustForWeekendsAndHolidays, assertTaxYear, blockerCount, buildDeadlineBoard, createEngagement, daysBetween,
  generateExtensionDraft, markExtended, missingDocumentSummary, observedEmancipationDay, parseIsoDate,
  partnerReviewQueue, riskBuckets, setDocumentStatus, statutoryDeadline, transitionStage, type BoardRow,
  type ChecklistItem, type CreateEngagementInput, type DeadlineEngagement, type DeadlineJurisdiction,
  type DeadlineReturnType, type DocumentStatus, type ExtensionDraft, type ExtensionDraftInput, type ExtensionForm,
  type ExtensionPayload, type OwnershipChain, type RiskBuckets, type StatutoryDeadline, type WorkflowStage,
} from './deadlines/index.ts';
export { isPartnerRole, assertPreparerRole, createGovernedOverride, approveOverride, revertOverride,
  detectCircularDependencies, indexActiveOverrides, buildOverrideReport, formatOverrideReportCsv,
  buildForm1040Worksheets, buildBusinessWorksheets, redactPiiForSupport, buildOverrideSupportPackage,
  assertReviewTier, assertCellNoteStatus, makeTargetKey, toggleReviewTickmark, evaluateTickmarksForStaleness,
  createCellReviewNote, addCellReviewNoteReply, updateCellReviewNoteStatus, buildReviewSummary,
  exportWorksheetsToXlsx, readXlsxArchiveEntries, type PreparerRole, type OverrideReviewStatus,
  type WorksheetSourceRef, type WorksheetRow, type GovernedOverride, type OverrideInput, type CalculationWorksheet,
  type OverrideReportEntry, type OverrideReport, type WorksheetBundle, type ZeroPiiSupportHeader,
  type ScrubbedOverrideDiagnostic, type OverrideSupportPackage, type Build1040WorksheetsOptions,
  type BuildBusinessWorksheetsOptions, type BuildSupportPackageOptions, type ReviewTier, type CellNoteStatus,
  type ReviewTickmark, type CellReviewNoteReply, type CellReviewNote, type ToggleTickmarkInput,
  type CreateCellNoteInput, type AddCellNoteReplyInput, type ReviewSummary,
} from './worksheets/index.ts';
export {
  applyOverrideAmount, assertCrossFoot, columnsCrossFoot, crossFootColumns, footWorkpaperRows, totalsCrossFoot,
  pendingReviewAdjustments, recordOverrideAdjustment, recordWorkpaperAudit,
  classifyDrillDown, isPassThroughDrillDown,
  addWorkpaperRow, archiveWorkpaperRow, buildRolloverWorkpaper, deleteAutoFlowRow,
  refreshWorkpaperFooting, setWorkpaperOverride,
  buildForm1116Reconciliation, computeOilGasLos, scheduleCOilGasNetCents, scheduleEOilGasNetCents,
  applyPayerTemplate, mapStatementField, parseMoneyTokenToCents, savePayerTemplate, tokenizeStatement,
  pyVarianceFlags, sideBySideAmount,
  appendAdjustment, loadGovernmentFormState, markRowLifecycle, saveGovernmentFormState, upsertPayerTemplate,
  buildGovernmentFormWorkstation, buildSampleGovernmentFormWorkstation, exportWorkpapersToXlsx,
  applyPersistedWorkstationState, workpaperOverrideKey,
  SAMPLE_TALENT_STATEMENT, sampleForm1116Lines, sampleFtcCarryforwards, sampleOilGasLos, samplePriorYearBoxes, sampleWorkstation1040, buildReturnFace,
  assertFtcBasket, computeForm1116, normalizeCountryCode,
  type CrossFootColumns, type CrossFootTotals, type DrillDownKind, type DrillDownTarget,
  type Form1116Reconciliation, type Form1116SourceLine, type Form1116TableRow, type FtcBasket, type FtcCarryforwardVintage,
  type GlassBoxWorkpaper, type GovernmentFormBox, type GovernmentFormId, type GovernmentFormWorkstation,
  type OilGasInterestKind, type OilGasLosInput, type OilGasLosResult, type OverrideAdjustment, type PayerTemplate,
  type PyVarianceFlag, type SourceDocumentKind, type SourceDocumentRef, type SourceDocumentView,
  type StatementFieldMapping, type WorkpaperAuditEvent, type WorkpaperRow, type WorkpaperRowStatus,
  type RecordAdjustmentInput, type RolloverSeedRow, type TokenizedStatement, type PersistedGovernmentFormState,
  type WorkstationBuildInput, type Form1116ComputeResult,
} from './workpapers/index.ts';
export { buildAccountantCopyPackage, buildCarryforwardSummary, buildClientDeliveryPackage, buildGovernmentCopyPackage,
  buildGovernmentMailingSlips, buildK1OwnerPackets, buildSignatureAndPaymentPacket, buildTwoYearComparison,
  computeEffectiveRateBps, computeMarginalRateBps, computeVarianceBps, formatBpsPercent, getFilingDueDate,
  maskBankAccount, maskTin, normalizeBareDomain, renderK1OwnerHtmlSection, renderPackageHtml, sanitizeFirmHeader,
  splitQuarterlyCents, type AccountantCopyPackage, type ActionChecklistItem, type AnyDeliveryPackage,
  type BankAccountSummaryInput, type CarryforwardExtraInput, type CarryforwardItem, type CarryforwardSummary,
  type CellReviewNoteEntry, type ClientDeliveryPackage, type DeliveryPackageFormat, type DeliveryPackageInput,
  type DeliveryPackageType, type FeeInvoiceSummary, type FirmHeader, type FirmHeaderInput,
  type GovernmentAttachmentItem, type GovernmentCopyPackage, type GovernmentMailingSlip, type InternalFirmWorkpapers,
  type K1OwnerPacket, type MaskedBankAccount, type MefAcceptanceReceipt, type OverrideAuditEntry,
  type OwnerBasisInput, type PaymentVoucherItem, type PriorYearTaxSummary, type ResearchMemoRef,
  type ReturnCopySection, type ReviewTickmarkEntry, type SignatureAndPaymentPacket, type SignatureAuthorizationItem,
  type TransmittalLetter, type TwoYearComparison, type TwoYearComparisonRow, type WorkpaperIndexEntry,
} from './packages/index.ts';
export {
  assessIrmaa, buildBusinessExitScenarios, buildEntityComparisonScenarios, buildRothConversionScenarios,
  compareTaxScenarios, computeQuarterlyEstimates, renderPlanningReportHtml, splitExactCents,
  type AnnualizedPeriodInput, type AnnualizedQuarterDetail, type BusinessExitComparison, type BusinessExitInput,
  type CompareScenariosInput, type EntityCandidateDetail, type EntityComparisonInput, type EntityComparisonResult,
  type InstallmentMultiYearSummary, type IrmaaAssessment, type IrmaaTier, type MidYearActualPayments,
  type PlanningReportInput, type QuarterInstallment, type QuarterNumber, type QuarterlyEstimatesInput,
  type QuarterlyEstimatesResult, type RothConversionComparison, type RothConversionInput,
  type RothConversionScenarioDetail, type ScenarioComparisonMatrix, type ScenarioComparisonRow,
  type StateEstimateSchedule, type WhatIfScenarioInput,
} from './planning/index.ts';
export {
  allocateExactCentsByBps, computeProFormaK1s, resolveOwnerCompMap, validateFlowThroughInput,
  mergeK1IntoOwner1040, runEntityFlowThroughPlanning, renderFlowThroughReportHtml,
  type LinkedEntityType, type EntityTaxInputs, type LinkedEntityProfile, type OwnerEstimateProfile,
  type LinkedOwnerProfile, type EntityWhatIfScenario, type EntityFlowThroughInput,
  type ResolvedEntityScenarioTotals, type ProFormaOwnerK1, type K1ReconciliationTotals,
  type ProFormaK1Batch, type OwnerScenarioOutcome, type GroupScenarioTotals,
  type EntityScenarioOutcome, type EntityFlowThroughResult,
} from './planning/index.ts';
export {
  IRS_1040_SCHEMA_VERSIONS, DEFAULT_IRS_1040_SCHEMA_VERSION, IRS_4868_SCHEMA_VERSION,
  LA_STATE_SCHEMA_VERSION, IRS_MEF_NAMESPACE, resolveTy2026ReturnVersion,
  type Irs1040SchemaVersion, type Irs4868SchemaVersion, type Ty2026FormFamily,
} from './mef/schema-version.ts';
export {
  XML_DECLARATION, escapeXmlText, containsUnsafeXmlCharacters, xmlEl, xmlGroup, serializeXmlDocument,
  type XmlNode,
} from './mef/xml-writer.ts';
export {
  isPublicRoutableIp, isValidPub1345DeviceId, isValidSystemTimestamp, resolveOfficeIp,
  validateFilingSecurity, buildFilingSecurityNode,
  type MefDeviceTypeCd, type FilingSecuritySnapshot, type FilingSecurityInput,
  type OfficeIpMode, type ResolveOfficeIpOptions, type ResolvedOfficeIp,
} from './mef/filing-security.ts';
export {
  isLeapYear, computeJulianDay, formatSubmissionId, parseSubmissionId, allocateSubmissionId,
  type ParsedSubmissionId, type FormatSubmissionIdInput,
} from './mef/submission-id.ts';
export {
  deriveNameControl, validateIrsManifest, buildIrsSubmissionManifestXml,
  validateStateManifest, buildStateSubmissionManifestXml,
  type IrsSubmissionManifestInput, type StateSubmissionManifestInput,
} from './mef/manifest.ts';
export {
  computeCrc32, buildMefSubmissionZip, inspectMefSubmissionZip,
  type MefBinaryAttachment, type MefZipPackageInput, type MefZipPackageResult,
  type InspectedZipEntry, type InspectedMefZip,
} from './mef/package-zip.ts';
export {
  parseMefAcknowledgementXml,
  type MefAcceptanceStatus, type MefAcknowledgementError,
  type ParsedMefAcknowledgement, type ParseAcknowledgementOptions,
} from './mef/acknowledgement.ts';
export {
  isValidAbaRoutingNumber, isAtsTestSsn, generateTy2026Form1040Mef,
  generateTy2026Form4868Mef, validateTy2026MefXmlString,
} from './mef/ty2026-generator.ts';
export type {
  MefW2GInput, MefForm5695Input, MefScheduleHInput, MefForm8283Input, MefScheduleFInput,
  MefForm4835Input, MefForm2441Input, MefForm8863Input, MefForm8888Allocation, MefForm1062Input,
  Ty2026SupplementalForms, Ty2026Form1040MefInput, Form4868PaymentInput,
  Ty2026Form4868MefInput, Ty2026MefSubmissionResult,
} from './mef/ty2026-types.ts';
export {
  generateLouisianaIt540Mef, generateLouisianaIt540BMef,
  type LouisianaEfileFormType, type LouisianaIt540EfileInput,
  type LouisianaIt540BEfileInput, type LouisianaEfileSubmissionResult,
} from './mef/louisiana-efile.ts';
export {
  ATS_TEST_OFFICE_IP, ATS_TEST_DEVICE_ID, ATS_TEST_TIMESTAMP, ATS_TEST_SIG_DATE,
  ATS_SOFTWARE_CONFIG, buildAtsFilingSecurity, buildIrsAtsForm1040Scenarios,
  buildIrsAtsForm4868Scenario, buildLouisianaAtsScenarios,
} from './mef/ats-scenarios.ts';
export {
  runTy2026AtsHarness,
  type AtsSuiteFilter, type AtsScenarioRunResult, type AtsHarnessReport,
} from './mef/ats-harness.ts';
