/**
 * Working-return actions used by the local UI routes.
 */
import { parseActivityCsv, summarizeActivityImport } from '../activity/import-summary.ts';
import {
  addAsset,
  addDisposition,
  reverseDisposition,
  addW2,
  BUSINESS_ADDRESS_FIELDS,
  applyWorkspaceField,
  readText,
  upsertScheduleC,
  saveRentalDraws,
  saveRentalQuestions,
  upsertScheduleEProperty,
} from './edits.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from './opening-refresh.ts';
import { emptyReturnWorkspace } from './empty.ts';
import { saveCapitalReview, saveIndividualK1, saveInvestmentAdjustments, saveItemized, saveSelfEmployed, saveSection1231 } from './investment-tax.ts';
import { saveCustodialCash } from './custodial-cash.ts';
import { individualSummary, workspaceReview } from './workspace-review.ts';
import {
  addInvestmentIncome,
  addOpeningLot,
  addOwner,
  saveScheduleL,
  saveSupportAmounts,
} from './more-edits.ts';
import { applyPriorYearTakeover, rollForwardWorkspace } from './rollover.ts';

export { saveIndividualIdentity } from './individual-identity.ts';

export {
  addAsset,
  addDisposition,
  reverseDisposition,
  addInvestmentIncome,
  addOpeningLot,
  addOwner,
  addW2,
  BUSINESS_ADDRESS_FIELDS,
  applyOpeningRefresh,
  previewOpeningRefresh,
  applyPriorYearTakeover,
  applyWorkspaceField,
  emptyReturnWorkspace,
  saveCapitalReview,
  saveIndividualK1,
  saveInvestmentAdjustments,
  saveItemized,
  saveSelfEmployed,
  saveSection1231,
  individualSummary,
  parseActivityCsv,
  readText,
  rollForwardWorkspace,
  saveCustodialCash,
  saveScheduleL,
  saveSupportAmounts,
  summarizeActivityImport,
  upsertScheduleC,
  saveRentalDraws,
  saveRentalQuestions,
  upsertScheduleEProperty,
  workspaceReview,
};
