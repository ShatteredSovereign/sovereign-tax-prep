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
import { emptyReturnWorkspace } from './empty.ts';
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
  applyPriorYearTakeover,
  applyWorkspaceField,
  emptyReturnWorkspace,
  parseActivityCsv,
  readText,
  rollForwardWorkspace,
  saveScheduleL,
  saveSupportAmounts,
  summarizeActivityImport,
  upsertScheduleC,
  upsertScheduleEProperty,
};
