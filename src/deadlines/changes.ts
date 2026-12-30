/** Audited, immutable changes to a single deadline engagement. This module never files or contacts anyone. */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import {
  addChecklistItem, blockerCount, markExtended, reviewBlockers, setDocumentStatus, transitionStage,
  type DeadlineEngagement, type DocumentStatus, type WorkflowStage,
} from './board.ts';
import { parseIsoDate } from './calendar.ts';
import { assignments, draftEntry, newEngagement, visibleField, type DeadlineFields } from './entry.ts';

type Row = DeadlineEngagement;
/** Controls for changing one engagement. The store supplies the clock and the saved record. */
export interface DeadlineAction extends DeadlineFields {
  readonly action: string;
  readonly itemId?: unknown;
  readonly label?: unknown;
  readonly status?: unknown;
  readonly stage?: unknown;
  readonly confirmed?: unknown;
  readonly filedOn?: unknown;
  readonly reason?: unknown;
}
type Data = DeadlineAction;
type Change = { row: Row; detail: string };
type Edit = (row: Row, body: Data, today: string) => Change;

function confirmed(body: Data) {
  if (body['confirmed'] !== true) fail('INVALID_INPUT', 'Confirm the selected change first.');
}

function editAssignment(row: Row, body: Data) {
  const clientName = visibleField(body['clientName'], 'the client name');
  const revised = { ...row, ...assignments({ ...row, ...body }), clientName };
  const drafts = row.extensionDraft?.drafts.map(d => ({ ...d, clientName }));
  return { row: drafts ? { ...revised, extensionDraft: { drafts } } : revised, detail: 'Updated the client name and team.' };
}

function addDocument(row: Row, body: Data) {
  const label = visibleField(body['label'], 'a document label');
  return { row: addChecklistItem(row, label), detail: 'Requested ' + label };
}

function itemFor(row: Row, body: Data) {
  const item = row.checklist.find(entry => entry.itemId === body['itemId']);
  if (!item) fail('INVALID_INPUT', 'Select an existing document.');
  return item;
}

function updateDocument(row: Row, body: Data) {
  const item = itemFor(row, body);
  const status = visibleField(body['status'], 'a document status') as DocumentStatus;
  const revised = setDocumentStatus(row, item.itemId, status);
  return { row: revised, detail: item.label + ' · ' + item.status + ' → ' + status };
}

function removeDocument(row: Row, body: Data) {
  confirmed(body);
  const item = itemFor(row, body);
  const checklist = row.checklist.filter(entry => entry !== item);
  return { row: { ...row, checklist }, detail: 'Removed ' + item.label + ' · ' + item.status };
}

function move(row: Row, body: Data) {
  const to = visibleField(body['stage'], 'a stage') as WorkflowStage;
  if (to === 'extended' || to === 'filed') fail('INVALID_INPUT', 'Use the separate historical record action.');
  return { row: transitionStage(row, to), detail: row.stage + ' → ' + to };
}

function recordedDate(row: Row, body: Data, today: string) {
  confirmed(body);
  const date = visibleField(body['filedOn'], 'the actual filing date');
  parseIsoDate(date, 'Filing date');
  if (date > today || date <= String(row.taxYear) + '-12-31') {
    fail('INVALID_INPUT', 'Check the filing date against the calendar year end and today.');
  }
  return date;
}

function recordExtension(row: Row, body: Data, today: string) {
  if (row.extensionFiled) fail('INVALID_INPUT', 'This engagement already has an extension record.');
  const date = recordedDate(row, body, today);
  return {
    row: { ...markExtended(row), extensionRecordedOn: date },
    detail: 'Recorded an existing extension dated ' + date + ' for ' + row.returnType,
  };
}

function undoExtension(row: Row, body: Data) {
  confirmed(body);
  if (!row.extensionFiled) fail('INVALID_INPUT', 'No recorded extension to correct.');
  const revised = { ...row, extensionFiled: false };
  delete revised.extensionRecordedOn;
  if (row.stage === 'extended') revised.stage = blockerCount(row) ? 'missing_docs' : 'in_prep';
  return { row: revised, detail: 'Reversed an incorrect extension entry. ' + visibleField(body['reason'], 'the reason') };
}

function recordReturn(row: Row, body: Data, today: string) {
  const filedOn = recordedDate(row, body, today);
  return { row: transitionStage(row, 'filed'), detail: 'Recorded a return filed separately on ' + filedOn };
}

function reopen(row: Row, body: Data): Change {
  confirmed(body);
  if (row.stage !== 'filed') fail('INVALID_INPUT', 'Only a recorded filing can be reopened.');
  return {
    row: { ...row, stage: blockerCount(row) ? 'missing_docs' : 'in_prep' },
    detail: 'Corrected return status. ' + visibleField(body['reason'], 'the reason'),
  };
}

function discardDraft(row: Row, body: Data) {
  confirmed(body);
  if (!row.extensionDraft) fail('INVALID_INPUT', 'There is no saved extension draft.');
  const revised = { ...row };
  delete revised.extensionDraft;
  return { row: revised, detail: 'Removed the local extension draft.' };
}

function archive(row: Row, body: Data) {
  confirmed(body);
  return { row: { ...row, archived: true }, detail: 'Archived the engagement.' };
}

const changes = new Map<string, Edit>([
  ['details', editAssignment], ['add-document', addDocument], ['status', updateDocument], ['remove-document', removeDocument],
  ['stage', move], ['record-extension', recordExtension], ['undo-extension', undoExtension],
  ['record-return', recordReturn], ['reopen', reopen], ['archive', archive],
  ['restore', row => ({ row: { ...row, archived: false }, detail: 'Restored the engagement.' })],
  ['save-draft', (row, body) => ({ row: { ...row, extensionDraft: draftEntry(body, row) }, detail: 'Saved a local extension draft.' })],
  ['discard-draft', discardDraft],
]);

function checkSelection(row: Row, body: Data, action: string) {
  if (row.clientId !== body['clientId'] || row.taxYear !== body['taxYear'] || row.returnType !== body['returnType']) {
    fail('INVALID_INPUT', 'The engagement, client, year or return type has changed.');
  }
  if (!!row.archived !== (action === 'restore')) fail('INVALID_INPUT', 'Check the archived status of the engagement.');
  if (row.stage === 'filed' && !['archive', 'restore', 'reopen'].includes(action)) {
    fail('INVALID_INPUT', 'Reopen this filing record before making changes.');
  }
}

/** Preview and mutation both require the originally selected client, return year, and revision. */
export function selectedDeadline(rows: readonly Row[], body: Data, action: string) {
  const row = rows.find(item => item.engagementId === body['engagementId']);
  if (!row || (row.history?.length ?? 0) !== body['revision']) {
    fail('INVALID_INPUT', 'The engagement changed. Refresh the board and reopen it before saving.');
  }
  checkSelection(row, body, action);
  return row;
}

function ensureUnique(rows: readonly Row[], row: Row) {
  const duplicate = rows.some(item => !item.archived && item.clientId === row.clientId &&
    item.taxYear === row.taxYear && item.returnType === row.returnType);
  if (duplicate) fail('INVALID_INPUT', 'This client already has that return on the board for the year.');
}

function applyChange(rows: readonly Row[], body: Data, action: string, today: string) {
  if (action === 'create') {
    const row = newEngagement(body);
    if (rows.some(item => item.engagementId === row.engagementId)) fail('INVALID_INPUT', 'Choose a unique engagement ID.');
    ensureUnique(rows, row);
    return { row, detail: 'Created an engagement.' };
  }
  const edit = changes.get(action);
  if (!edit) fail('INVALID_INPUT', 'Choose an available deadline action.');
  const row = selectedDeadline(rows, body, action);
  if (action === 'restore') ensureUnique(rows, row);
  return edit(reviewBlockers(row), body, today);
}

/** Checked against the latest saved row while holding the local board writer lock. */
export function changeDeadline(rows: readonly Row[], body: Data, today: string) {
  assertSafeJsonObject(body);
  const event = visibleField(body['action'], 'an action');
  const { row, detail } = applyChange(rows, body, event, today);
  const history = [...(row.history ?? []), { at: new Date().toISOString(), event, detail }];
  const revised = { ...row, history };
  const updated = event === 'create' ? [...rows, revised] : rows.map(item => item.engagementId === row.engagementId ? revised : item);
  return { updated, revised };
}
