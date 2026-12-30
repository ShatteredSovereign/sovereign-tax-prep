/** Validate saved board structure and recalculate stored draft amounts before presenting them. */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { canonicalJson } from '../compliance/consent/consent-record.ts';
import { STAGE_TRANSITIONS, type DeadlineEngagement } from './board.ts';
import { parseIsoDate, statutoryDeadline } from './calendar.ts';
import { visibleField } from './entry.ts';
import { generateExtensionDraft, type ExtensionPayload, type ExtensionDraftInput } from './extensions.ts';

const MAX_ROWS = 100_000;
const MAX_CHECKLIST = 200;
const RECORD_FIELDS = ['clientId', 'clientName', 'engagementId', 'signingPartnerId', 'preparerId', 'reviewerId'] as const;
const DOCUMENT_STATES = new Set(['received', 'missing', 'waived']);

function invalid(): never {
  fail('INVALID_INPUT', 'Check the saved deadline records. The board was left unchanged.');
}

function requireList(items: unknown) {
  if (!Array.isArray(items)) invalid();
}

function requireObject(item: unknown) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) invalid();
}

function checkDocuments(row: DeadlineEngagement) {
  requireList(row.checklist);
  if (row.checklist.length > MAX_CHECKLIST) invalid();
  const ids = new Set<string>();
  for (const item of row.checklist) {
    requireObject(item);
    if (typeof item.itemId !== 'string' || !item.itemId || ids.has(item.itemId)) invalid();
    if (!DOCUMENT_STATES.has(item.status)) invalid();
    visibleField(item.label, 'the saved document label');
    ids.add(item.itemId);
  }
}

function separateState(state?: ExtensionPayload): Partial<ExtensionDraftInput> {
  if (!state) return {};
  if (state.returnType !== 'IT-540' && state.returnType !== 'IT-540B') invalid();
  return {
    includeLouisiana: true, louisianaReturnType: state.returnType,
    louisianaEstimatedTaxLiabilityCents: state.estimatedTaxLiabilityCents, louisianaPaymentsToDateCents: state.paymentsToDateCents,
  };
}

function checkDraft(row: DeadlineEngagement) {
  if (row.extensionDraft === undefined) return;
  requireObject(row.extensionDraft);
  requireList(row.extensionDraft.drafts);
  const [first, state] = row.extensionDraft.drafts;
  if (!first || (state && row.returnType !== '1040')) invalid();
  const expected = generateExtensionDraft({
    clientName: row.clientName, taxYear: row.taxYear, returnType: row.returnType,
    estimatedTaxLiabilityCents: first.estimatedTaxLiabilityCents, paymentsToDateCents: first.paymentsToDateCents,
    ...separateState(state),
  });
  if (canonicalJson(expected) !== canonicalJson(row.extensionDraft)) invalid();
}

function checkHistory(row: DeadlineEngagement) {
  if (row.history === undefined) return;
  requireList(row.history);
  for (const entry of row.history) {
    requireObject(entry);
    if (typeof entry.at !== 'string' || !Number.isFinite(Date.parse(entry.at))) invalid();
    if (typeof entry.event !== 'string' || typeof entry.detail !== 'string') invalid();
  }
}

function checkState(row: DeadlineEngagement) {
  if (!STAGE_TRANSITIONS.has(row.stage)) invalid();
  if (typeof row.extensionFiled !== 'boolean') invalid();
  if (row.stage === 'extended' && !row.extensionFiled) invalid();
  if (row.extensionRecordedOn === undefined) return;
  if (!row.extensionFiled) invalid();
  parseIsoDate(row.extensionRecordedOn);
}

function checkRecord(row: DeadlineEngagement) {
  requireObject(row);
  if (row.archived !== undefined && typeof row.archived !== 'boolean') invalid();
  for (const name of RECORD_FIELDS) visibleField(row[name], 'the saved ' + name);
  checkState(row);
  statutoryDeadline(row.returnType, row.taxYear);
  checkDocuments(row);
  checkHistory(row);
  checkDraft(row);
}

/** Validate the entire prospective file. Duplicate IDs also include archived entries. */
export function checkedEngagements(raw: unknown): readonly DeadlineEngagement[] {
  assertSafeJsonObject(raw);
  if (!Array.isArray(raw)) fail('INVALID_INPUT', 'deadlines.json must contain an array');
  if (raw.length > MAX_ROWS) invalid();
  const rows = raw as readonly DeadlineEngagement[];
  const ids = new Set<string>();
  for (const row of rows) {
    checkRecord(row);
    if (ids.has(row.engagementId)) fail('INVALID_INPUT', 'Duplicate engagement ID on the deadline board.');
    ids.add(row.engagementId);
  }
  return rows;
}
