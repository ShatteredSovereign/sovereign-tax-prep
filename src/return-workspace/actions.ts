/**
 * Working-return actions used by the local UI routes.
 */
import { parseActivityCsv } from '../activity/parse.ts';
import { summarizeActivityImport } from '../activity/import-summary.ts';
import {
  addAsset,
  addDisposition,
  addW2,
  applyWorkspaceField,
  readText,
  upsertScheduleC,
  upsertScheduleEProperty,
} from './edits.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from './opening-refresh.ts';
import { emptyReturnWorkspace } from './empty.ts';
import { saveCapitalReview, saveIndividualK1, saveInvestmentAdjustments, saveItemized, saveSelfEmployed } from './investment-tax.ts';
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

export {
  addAsset,
  addDisposition,
  addInvestmentIncome,
  addOpeningLot,
  addOwner,
  addW2,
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
  individualSummary,
  parseActivityCsv,
  readText,
  rollForwardWorkspace,
  saveCustodialCash,
  saveScheduleL,
  saveSupportAmounts,
  summarizeActivityImport,
  upsertScheduleC,
  upsertScheduleEProperty,
  workspaceReview,
};
