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
import { individualSummary } from './individual-summary.ts';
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
  individualSummary,
  parseActivityCsv,
  readText,
  rollForwardWorkspace,
  saveScheduleL,
  saveSupportAmounts,
  summarizeActivityImport,
  upsertScheduleC,
  upsertScheduleEProperty,
};
