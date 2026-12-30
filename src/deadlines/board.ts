/**
 * Busy-season deadline board: workflow stages, missing-document blockers,
 * ownership chain, partner review queue, and overdue / due-soon risk buckets.
 * Pure functions over immutable engagement records; no I/O.
 */
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { ExtensionDraft } from './extensions.ts';
import {
  daysBetween,
  parseIsoDate,
  statutoryDeadline,
  type DeadlineReturnType,
  type StatutoryDeadline,
} from './calendar.ts';

/** Workflow stages in busy-season order. */
export type WorkflowStage =
  | 'intake'
  | 'missing_docs'
  | 'in_prep'
  | 'partner_review'
  | 'awaiting_8879'
  | 'ready_to_efile'
  | 'filed'
  | 'extended';

/** Status of one requested client document. */
export type DocumentStatus = 'missing' | 'received' | 'waived';

/** One item on a client's missing-documents checklist. */
export interface ChecklistItem {
  readonly itemId: string;
  readonly label: string;
  readonly status: DocumentStatus;
}

/** Explicit ownership chain for one client return. */
export interface OwnershipChain {
  readonly signingPartnerId: string;
  readonly preparerId: string;
  readonly reviewerId: string;
}

/** One tracked client return on the deadline board. */
export interface DeadlineEngagement extends OwnershipChain {
  readonly engagementId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly taxYear: number;
  readonly returnType: DeadlineReturnType;
  readonly stage: WorkflowStage;
  readonly checklist: readonly ChecklistItem[];
  readonly extensionFiled: boolean;
  /** Older saves have no edits or draft. The edit count is the revision for optimistic concurrency. */
  readonly history?: readonly { readonly at: string; readonly event: string; readonly detail: string }[];
  readonly extensionDraft?: ExtensionDraft;
  readonly extensionRecordedOn?: string;
  readonly archived?: boolean;
}

/** Input for creating a tracked engagement. */
export interface CreateEngagementInput extends OwnershipChain {
  readonly engagementId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly taxYear: number;
  readonly returnType: DeadlineReturnType;
  readonly requestedDocuments?: readonly string[];
}

/** Engagement enriched with computed deadline and blocker data. */
export interface BoardRow extends DeadlineEngagement {
  readonly deadline: StatutoryDeadline;
  readonly effectiveDueDate: string;
  readonly daysUntilDue: number;
  readonly blockerCount: number;
  readonly missingDocuments: readonly string[];
}

/** Risk buckets relative to an as-of date. */
export interface RiskBuckets {
  readonly asOf: string;
  readonly withinDays: number;
  readonly overdue: readonly BoardRow[];
  readonly dueSoon: readonly BoardRow[];
  readonly later: readonly BoardRow[];
  readonly completed: readonly BoardRow[];
}

/** Allowed stage transitions (forward progress plus documented step-backs). */
export const STAGE_TRANSITIONS: ReadonlyMap<WorkflowStage, readonly WorkflowStage[]> = new Map<WorkflowStage, readonly WorkflowStage[]>([
  ['intake', ['missing_docs', 'in_prep', 'extended']],
  ['missing_docs', ['in_prep', 'extended']],
  ['in_prep', ['missing_docs', 'partner_review', 'extended']],
  ['partner_review', ['in_prep', 'awaiting_8879', 'ready_to_efile', 'extended']],
  ['awaiting_8879', ['partner_review', 'ready_to_efile', 'extended']],
  ['ready_to_efile', ['awaiting_8879', 'filed', 'extended']],
  ['extended', ['missing_docs', 'in_prep', 'partner_review']],
  ['filed', []],
]);

/** Default documents requested from individual clients. */
export const DEFAULT_DOCUMENT_LABELS: readonly string[] = ['W-2', '1099-NEC', 'K-1', 'Bank Statements'];

const MAX_TEXT = 200;
const MAX_CHECKLIST = 200;
const MAX_BOARD = 100_000;
const MAX_WITHIN_DAYS = 3660;

function cleanId(value: string, label: string): string {
  if (typeof value !== 'string') fail('INVALID_INPUT', `${label} must be a string`);
  const clean = sanitizeText(value);
  if (clean.length === 0 || clean.length > MAX_TEXT) {
    fail('INVALID_INPUT', `${label} must be 1-${MAX_TEXT} visible characters`);
  }
  return clean;
}

function slug(label: string, index: number): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${base.length > 0 ? base : 'item'}-${index + 1}`;
}

/** Create a new engagement in `intake` with a missing-documents checklist. */
export function createEngagement(input: CreateEngagementInput): DeadlineEngagement {
  statutoryDeadline(input.returnType, input.taxYear);
  const labels = input.requestedDocuments ?? DEFAULT_DOCUMENT_LABELS;
  if (!Array.isArray(labels) || labels.length > MAX_CHECKLIST) {
    fail('INVALID_INPUT', `requestedDocuments must be an array of at most ${MAX_CHECKLIST} items`);
  }
  return {
    engagementId: cleanId(input.engagementId, 'engagementId'),
    clientId: cleanId(input.clientId, 'clientId'),
    clientName: cleanId(input.clientName, 'clientName'),
    taxYear: input.taxYear,
    returnType: input.returnType,
    signingPartnerId: cleanId(input.signingPartnerId, 'signingPartnerId'),
    preparerId: cleanId(input.preparerId, 'preparerId'),
    reviewerId: cleanId(input.reviewerId, 'reviewerId'),
    stage: 'intake',
    extensionFiled: false,
    checklist: (labels as readonly string[]).map((label, i) => {
      const clean = cleanId(label, 'document label');
      return { itemId: slug(clean, i), label: clean, status: 'missing' as const };
    }),
  };
}

const NEEDS_DOCUMENTS = new Set<WorkflowStage>(['partner_review', 'awaiting_8879', 'ready_to_efile', 'filed']);

/** Also handle previously saved review rows with unresolved documents, without rewriting them on read. */
export function reviewBlockers(engagement: DeadlineEngagement): DeadlineEngagement {
  if (engagement.stage === 'filed' || !NEEDS_DOCUMENTS.has(engagement.stage)) return engagement;
  return blockerCount(engagement) ? { ...engagement, stage: 'missing_docs' } : engagement;
}

/** Set the status of one checklist item; returns a new engagement. */
export function setDocumentStatus(engagement: DeadlineEngagement, itemId: string, status: DocumentStatus): DeadlineEngagement {
  const known: readonly string[] = ['missing', 'received', 'waived'];
  if (!known.includes(status)) {
    fail('INVALID_INPUT', `Unknown document status: ${status}`);
  }
  if (!engagement.checklist.some((item) => item.itemId === itemId)) {
    fail('INVALID_INPUT', `Checklist item not found: ${itemId}`);
  }
  if (engagement.stage === 'filed') fail('INVALID_INPUT', 'Reopen the filed entry before changing documents.');
  return reviewBlockers({
    ...engagement,
    checklist: engagement.checklist.map((item) => (item.itemId === itemId ? { ...item, status } : item)),
  });
}

/** Append a custom checklist item (initially missing). */
export function addChecklistItem(engagement: DeadlineEngagement, label: string): DeadlineEngagement {
  if (engagement.checklist.length >= MAX_CHECKLIST) fail('INVALID_INPUT', 'Checklist item limit reached');
  const clean = cleanId(label, 'document label');
  if (engagement.stage === 'filed') fail('INVALID_INPUT', 'Reopen the filed entry before changing documents.');
  const ids = new Set(engagement.checklist.map(item => item.itemId));
  let index = engagement.checklist.length;
  while (ids.has(slug(clean, index))) index++;
  const itemId = slug(clean, index);
  if (engagement.checklist.some((item) => item.label.toLowerCase() === clean.toLowerCase())) fail('INVALID_INPUT', `Duplicate checklist item: ${clean}`);
  return reviewBlockers({ ...engagement, checklist: [...engagement.checklist, { itemId, label: clean, status: 'missing' }] });
}

/** Count checklist items still missing. */
export function blockerCount(engagement: DeadlineEngagement): number {
  return engagement.checklist.filter((item) => item.status === 'missing').length;
}

function assertTransitionAllowed(from: WorkflowStage, to: WorkflowStage): void {
  const allowed = STAGE_TRANSITIONS.get(from);
  if (!allowed) fail('INVALID_INPUT', `Unknown workflow stage: ${from}`);
  if (!allowed.includes(to)) {
    fail('INVALID_INPUT', `Invalid stage transition ${from} -> ${to}`);
  }
}

/** Move an engagement to a new stage, enforcing the workflow graph and document blockers. */
export function transitionStage(engagement: DeadlineEngagement, to: WorkflowStage): DeadlineEngagement {
  assertTransitionAllowed(engagement.stage, to);
  const blockers = blockerCount(engagement);
  if (NEEDS_DOCUMENTS.has(to) && blockers > 0) {
    fail('INVALID_INPUT', `Resolve ${blockers} missing document(s) before review or completion.`);
  }
  return { ...engagement, stage: to, extensionFiled: engagement.extensionFiled || to === 'extended' };
}

/** Mark an extension as filed and move the engagement to `extended`. */
export function markExtended(engagement: DeadlineEngagement): DeadlineEngagement {
  return transitionStage(engagement, 'extended');
}

function effectiveDue(engagement: DeadlineEngagement, deadline: StatutoryDeadline): string {
  return engagement.extensionFiled ? deadline.extendedDueDate : deadline.originalDueDate;
}

function toRow(engagement: DeadlineEngagement, asOf: string): BoardRow {
  const deadline = statutoryDeadline(engagement.returnType, engagement.taxYear);
  const effectiveDueDate = effectiveDue(engagement, deadline);
  const missing = engagement.checklist.filter((item) => item.status === 'missing').map((item) => item.label);
  return {
    ...engagement,
    deadline,
    effectiveDueDate,
    daysUntilDue: daysBetween(asOf, effectiveDueDate),
    blockerCount: missing.length,
    missingDocuments: missing,
  };
}

function assertBoard(engagements: readonly DeadlineEngagement[]): void {
  if (!Array.isArray(engagements) || engagements.length > MAX_BOARD) {
    fail('INVALID_INPUT', `Board must be an array of at most ${MAX_BOARD} engagements`);
  }
  const seen = new Set<string>();
  for (const e of engagements as readonly DeadlineEngagement[]) {
    if (seen.has(e.engagementId)) fail('INVALID_INPUT', `Duplicate engagementId on board: ${e.engagementId}`);
    seen.add(e.engagementId);
  }
}

function byDueThenId(a: BoardRow, b: BoardRow): number {
  if (a.effectiveDueDate !== b.effectiveDueDate) return a.effectiveDueDate < b.effectiveDueDate ? -1 : 1;
  return a.engagementId < b.engagementId ? -1 : a.engagementId > b.engagementId ? 1 : 0;
}

/** Build sorted board rows with deadlines, blocker counts, and days until due. */
export function buildDeadlineBoard(engagements: readonly DeadlineEngagement[], asOf: string): readonly BoardRow[] {
  parseIsoDate(asOf, 'asOf');
  assertBoard(engagements);
  return engagements.filter(e => !e.archived).map((e) => toRow(reviewBlockers(e), asOf)).sort(byDueThenId);
}

type ReviewFilter = { readonly signingPartnerId?: string; readonly reviewerId?: string };

/** Partner review queue, optionally scoped to one signing partner or reviewer. */
export function partnerReviewQueue(
  engagements: readonly DeadlineEngagement[],
  asOf: string,
  filter: ReviewFilter = {},
): readonly BoardRow[] {
  return reviewQueue(buildDeadlineBoard(engagements, asOf), filter);
}

function reviewQueue(board: readonly BoardRow[], filter: ReviewFilter) {
  return board.filter((row) => {
    if (row.stage !== 'partner_review') return false;
    if (filter.signingPartnerId !== undefined && row.signingPartnerId !== filter.signingPartnerId) return false;
    if (filter.reviewerId !== undefined && row.reviewerId !== filter.reviewerId) return false;
    return true;
  });
}

function isOpen(row: BoardRow): boolean {
  return row.stage !== 'filed';
}

/** Bucket open returns into overdue, due within N days, later, and completed (filed). */
export function riskBuckets(engagements: readonly DeadlineEngagement[], asOf: string, withinDays: number): RiskBuckets {
  return risks(buildDeadlineBoard(engagements, asOf), asOf, withinDays);
}

function risks(rows: readonly BoardRow[], asOf: string, withinDays: number): RiskBuckets {
  if (!Number.isInteger(withinDays) || withinDays < 0 || withinDays > MAX_WITHIN_DAYS) {
    fail('INVALID_INPUT', `withinDays must be an integer from 0 to ${MAX_WITHIN_DAYS}; received ${String(withinDays)}`);
  }
  const open = rows.filter(isOpen);
  return {
    asOf,
    withinDays,
    overdue: open.filter((r) => r.daysUntilDue < 0),
    dueSoon: open.filter((r) => r.daysUntilDue >= 0 && r.daysUntilDue <= withinDays),
    later: open.filter((r) => r.daysUntilDue > withinDays),
    completed: rows.filter((r) => !isOpen(r)),
  };
}

/** Summarize missing-document blockers across the board. */
export function missingDocumentSummary(engagements: readonly DeadlineEngagement[], asOf: string): {
  readonly engagementsWithBlockers: number;
  readonly totalBlockers: number;
  readonly rows: readonly BoardRow[];
} {
  return missing(buildDeadlineBoard(engagements, asOf));
}

function missing(board: readonly BoardRow[]) {
  const rows = board.filter(r => isOpen(r) && r.blockerCount > 0);
  return {
    engagementsWithBlockers: rows.length,
    totalBlockers: rows.reduce((sum, r) => sum + r.blockerCount, 0),
    rows,
  };
}

/** All four views refer to the same client records. Each deadline is calculated and sorted just once. */
export function deadlineSummary(entries: readonly DeadlineEngagement[], asOf: string, withinDays: number, filter: ReviewFilter = {}) {
  const board = buildDeadlineBoard(entries, asOf);
  return { board, reviewQueue: reviewQueue(board, filter), buckets: risks(board, asOf, withinDays), missingSummary: missing(board) };
}
