/**
 * sovereign-tax-prep explicit public API surface.
 */
export { TaxPrepError, fail, type TaxPrepErrorCode } from './core/errors.ts';
export {
  assertCents, dollars, toWholeDollars, roundToDollarCents, applyRateBps,
  sumCents, clampMinZero, computeBracketTax, formatUsd, type Cents, type RateBracket,
} from './core/money.ts';
export { sanitizeText, neutralizeSpreadsheetCell, assertSafeJsonObject } from './core/sanitizer.ts';
export {
  assertNotSymlink, assertContainedPath, ensureSafeDir, writeTextAtomic,
  writeJsonAtomic, readSafeTextOrNull, readJsonFileOrNull,
} from './storage/fs-atomic.ts';
export {
  SOVEREIGN_MODULE_CONTRACT, TAX_PREP_CONTRACT_TAG, TAX_PREP_MODULE_ID,
  TAX_PREP_MODULE_MANIFEST, createStandaloneContext, resolveTaxPrepStorageDir,
  type ContextSeatRole, type SuiteContextState, type SovereignModuleManifest,
} from './module/contract.ts';
export {
  TERMS_VERSION, TERMS_ENTITY, BUNDLED_TERMS_TEXT, computeTermsHash,
  recordTermsAcceptance, checkTermsStatus, assertTermsAccepted,
  type TermsAcceptanceRecord, type TermsStatus,
} from './compliance/terms.ts';
export {
  PRE_FILING_STATEMENT, createPreFilingAttestation, verifyPreFilingAttestation,
  evaluateIrc7216Warning, type PreFilingAttestation, type CreateAttestationInput, type Irc7216WarningResult,
} from './compliance/attestation.ts';
export { getFederalTaxPack, listFederalTaxPacks, type FederalTaxPack, type FormPackMeta, type TaxYear } from './tax-packs/registry.ts';
export type { FilingStatus, PackStatus, EitcTier, SaversCreditTier } from './tax-packs/types.ts';
export type {
  FilingMode, SelfSelectPinSignature, PaidPreparerCredentials, TaxpayerIdentity, DependentInput,
  W2Input, Form1099Int, Form1099Div, Form1099B, Form1099Nec, Form1099R, ScheduleK1Input,
  Form5498Input, FixedAssetDepreciationInput, ScheduleCInput, ScheduleEPropertyInput,
  ScheduleAInput, Form8606Input, PriorYearSalyInfo, Form1040Input, CalculationTraceEntry,
  TaxDiagnostic, SalyCarryforwards, Form1040Result,
} from './federal/types.ts';
export { computeForm1040 } from './federal/form1040.ts';
export { computeQbiDeduction, computeScheduleSe, computeIrsTaxTableTax, computeRegularAndLtcgTax, computeForeignTaxCredit, computeNiit, computeAdditionalMedicareTax } from './federal/schedules-tax.ts';
export { computeSaversCredit, computeCtcAndActc, computeDeduction, computeEitc } from './federal/schedules-credits.ts';
export { computeForm1120S, computeForm1065, computeForm1120, type BusinessIncomeInput, type BusinessReturnResult, type GeneratedK1, type OwnerShareInput } from './federal/business.ts';
export {
  STATE_TAX_CONTRACT, type StateWave, type StateIndividualInput, type StateIndividualResult,
  type StateBusinessInput, type StateBusinessResult, type StateCatalogEntry, type StateTaxPlugin,
} from './states/types.ts';
export { LOUISIANA_STATE_PLUGIN } from './states/louisiana.ts';
export { STATE_CATALOG, registerStatePlugin, getStatePlugin, listImplementedStateCodes, listAllStates } from './states/catalog.ts';
export {
  IRS_KBA_MAX_ATTEMPTS, createEsignPacket, signInPersonWithPhotoId, runRemoteKbaAttempt, verifyEsignPacket,
} from './esign/engine.ts';
export type {
  AuthorizationFormType, SignerVerificationMethod, EsignPacketStatus, InPersonPhotoIdRecord,
  KbaAnswerSubmission, KbaVerificationOutcome, KbaAdapter, Pub1345AuditEntry, EsignPacket,
} from './esign/types.ts';
export {
  escapeXml, isValidSsn, isValidEin, isValidPtin, isValidPin5,
  validateMef1040, generateMef1040Xml, generateMefBusinessXml, transmitMefReturn,
} from './mef/generator.ts';
export type {
  MefSoftwareConfig, MefValidationIssue, MefGenerationResult, MefTransmissionReceipt, MefTransmitterAdapter,
} from './mef/types.ts';
export { generateClientCopy, generateAccountantCopy, type ClientCopyPacket, type AccountantCopyPacket } from './reports/copies.ts';
export { renderPrintableReturnHtml } from './reports/printable.ts';
export { startLocalUiServer, type StartedUiServer } from './ui/server.ts';
export { runCli, type CliIo } from './cli/main.ts';

export {
  TAX_HANDOFF_SCHEMA_VERSION,
  verifyTaxHandoffSeal,
  importTaxHandoff,
  computeReturnFromTaxHandoff,
  type TaxHandoffTrialBalanceRow,
  type TaxHandoffLineMapping,
  type SealedTaxHandoffContract,
  type TaxHandoffImportOptions,
  type TaxHandoffScheduleCSummary,
  type ImportedTaxHandoff,
  type TaxHandoffReturnBundle,
} from './handoff/import-tax-handoff.ts';
