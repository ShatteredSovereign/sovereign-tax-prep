/**
 * 3-Tier Adaptive Government Form workpapers, Form 1116 reconciliation,
 * statement mapping, Oil & Gas LOS, and live-formula binder export.
 */
export type {
  CrossFootColumns,
  CrossFootTotals,
  DrillDownKind,
  DrillDownTarget,
  Form1116Reconciliation,
  Form1116SourceLine,
  Form1116TableRow,
  FtcBasket,
  FtcCarryforwardVintage,
  GlassBoxWorkpaper,
  GovernmentFormBox,
  GovernmentFormId,
  GovernmentFormWorkstation,
  OilGasInterestKind,
  OilGasLosInput,
  OilGasLosResult,
  OverrideAdjustment,
  PayerTemplate,
  PyVarianceFlag,
  SourceDocumentKind,
  SourceDocumentRef,
  SourceDocumentView,
  StatementFieldMapping,
  WorkpaperAuditEvent,
  WorkpaperRow,
  WorkpaperRowStatus,
} from './types.ts';
export type { ReturnFace, ReturnFaceDependent, ReturnFacePerson, ReturnFacePreparer } from './return-face.ts';
export { buildReturnFace } from './return-face.ts';
export { applyOverrideAmount, assertCrossFoot, columnsCrossFoot, crossFootColumns, footWorkpaperRows, totalsCrossFoot } from './crossfoot.ts';
export { pendingReviewAdjustments, recordOverrideAdjustment, recordWorkpaperAudit, type RecordAdjustmentInput } from './adjustments.ts';
export { classifyDrillDown, isPassThroughDrillDown } from './drilldown.ts';
export {
  addWorkpaperRow,
  archiveWorkpaperRow,
  buildRolloverWorkpaper,
  deleteAutoFlowRow,
  refreshWorkpaperFooting,
  setWorkpaperOverride,
  type RolloverSeedRow,
} from './rollover.ts';
export { buildForm1116Reconciliation } from './form-1116-table.ts';
export { computeOilGasLos, scheduleCOilGasNetCents, scheduleEOilGasNetCents } from './oil-gas.ts';
export {
  applyPayerTemplate,
  mapStatementField,
  parseMoneyTokenToCents,
  savePayerTemplate,
  tokenizeStatement,
  type TokenizedStatement,
} from './statement-mapping.ts';
export { pyVarianceFlags, sideBySideAmount } from './py-compare.ts';
export {
  appendAdjustment,
  loadGovernmentFormState,
  markRowLifecycle,
  saveGovernmentFormState,
  upsertPayerTemplate,
  type PersistedGovernmentFormState,
} from './store.ts';
export {
  buildGovernmentFormWorkstation,
  buildSampleGovernmentFormWorkstation,
  type WorkstationBuildInput,
} from './government-form.ts';
export { buildWorkstationBoxes, countBoxesForForm } from './government-form-boxes.ts';
export {
  SAMPLE_TALENT_STATEMENT,
  sampleForm1116Lines,
  sampleFtcCarryforwards,
  sampleOilGasLos,
  samplePriorYearBoxes,
  sampleWorkstation1040,
} from './sample.ts';
export { exportWorkpapersToXlsx } from './xlsx-export.ts';
export { applyPersistedWorkstationState, resolveWorkstationReviews, workpaperOverrideKey } from './apply-state.ts';
export { assertFtcBasket, computeForm1116, normalizeCountryCode, type Form1116ComputeResult } from '../federal/form-1116.ts';
