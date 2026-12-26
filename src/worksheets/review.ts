/**
 * ProSystem fx / Axcess-style 3-Tier Review Tickmarks (Preparer, In-Charge, Partner)
 * with auto-stale invalidation on value change, plus threaded Cell Review Notes
 * (open -> addressed -> cleared, with optional carryForwardNextYear) and Pre-File Diagnostics.
 */
import { createHash } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { assertCents, formatUsd, type Cents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { TaxDiagnostic } from '../federal/types.ts';
import { assertPreparerRole } from './overrides.ts';
import type { CalculationWorksheet, PreparerRole } from './types.ts';

/** 3-Tier CPA review sign-off levels. */
export type ReviewTier = 'preparer' | 'in_charge' | 'partner';

/** Lifecycle status for a cell-level review note. */
export type CellNoteStatus = 'open' | 'addressed' | 'cleared';

const VALID_TIERS: ReadonlySet<string> = new Set(['preparer', 'in_charge', 'partner']);
const VALID_NOTE_STATUSES: ReadonlySet<string> = new Set(['open', 'addressed', 'cleared']);

/** Single 3-tier review checkmark bound to a worksheet line or cell value snapshot. */
export interface ReviewTickmark {
  readonly tickmarkId: string;
  readonly targetKey: string;
  readonly worksheetId: string;
  readonly cellRef?: string;
  readonly tier: ReviewTier;
  readonly reviewer: string;
  readonly timestamp: string;
  readonly signedValueSnapshotCents: Cents;
  readonly stale: boolean;
  readonly currentValueCents?: Cents;
}

/** Threaded reply inside a cell review note. */
export interface CellReviewNoteReply {
  readonly replyId: string;
  readonly author: string;
  readonly role: PreparerRole;
  readonly text: string;
  readonly timestamp: string;
}

/** Right-click cell review note attached to any worksheet line or cell. */
export interface CellReviewNote {
  readonly noteId: string;
  readonly targetKey: string;
  readonly worksheetId: string;
  readonly cellRef?: string;
  readonly formName: string;
  readonly lineNumber: string;
  readonly author: string;
  readonly authorRole: PreparerRole;
  readonly text: string;
  readonly timestamp: string;
  readonly status: CellNoteStatus;
  readonly carryForwardNextYear: boolean;
  readonly replies: readonly CellReviewNoteReply[];
  readonly updatedAt: string;
  readonly clearedBy?: string;
  readonly clearedAt?: string;
}

/** Input for creating or toggling a 3-tier review tickmark. */
export interface ToggleTickmarkInput {
  readonly worksheetId: string;
  readonly cellRef?: string;
  readonly tier: ReviewTier;
  readonly reviewer: string;
  readonly signedValueSnapshotCents: Cents;
  readonly timestamp?: string;
}

/** Input for creating a new cell review note. */
export interface CreateCellNoteInput {
  readonly worksheetId: string;
  readonly cellRef?: string;
  readonly formName: string;
  readonly lineNumber: string;
  readonly author: string;
  readonly authorRole: PreparerRole;
  readonly text: string;
  readonly carryForwardNextYear?: boolean;
  readonly timestamp?: string;
}

/** Input for replying to an existing cell review note. */
export interface AddCellNoteReplyInput {
  readonly author: string;
  readonly role: PreparerRole;
  readonly text: string;
  readonly timestamp?: string;
}

/** Aggregated Open Review Notes & Tickmark Summary with Pre-File Diagnostics. */
export interface ReviewSummary {
  readonly tickmarks: readonly ReviewTickmark[];
  readonly notes: readonly CellReviewNote[];
  readonly openNotesCount: number;
  readonly addressedNotesCount: number;
  readonly clearedNotesCount: number;
  readonly staleTickmarksCount: number;
  readonly carryForwardNotesCount: number;
  readonly preFileDiagnostics: readonly TaxDiagnostic[];
}

/** Assert that a review tier is preparer, in_charge, or partner. */
export function assertReviewTier(tier: string): ReviewTier {
  if (!VALID_TIERS.has(tier)) {
    fail('INVALID_INPUT', `Invalid review tier "${tier}". Expected preparer, in_charge, or partner.`);
  }
  return tier as ReviewTier;
}

/** Assert that a cell note status is open, addressed, or cleared. */
export function assertCellNoteStatus(status: string): CellNoteStatus {
  if (!VALID_NOTE_STATUSES.has(status)) {
    fail('INVALID_INPUT', `Invalid cell note status "${status}". Expected open, addressed, or cleared.`);
  }
  return status as CellNoteStatus;
}

/** Build canonical target key for a worksheet total or specific cell. */
export function makeTargetKey(worksheetId: string, cellRef?: string): string {
  const cleanWs = sanitizeText(worksheetId);
  const cleanCell = cellRef ? sanitizeText(cellRef) : '';
  return cleanCell ? `${cleanWs}:${cleanCell}` : cleanWs;
}

function shortHash(seed: string): string {
  return createHash('sha256').update(seed).digest('hex').slice(0, 12);
}

/**
 * Toggle a 3-tier review tickmark on a worksheet line or cell.
 * If an identical non-stale tickmark for (targetKey, tier) already exists, removes it;
 * otherwise records a fresh non-stale tickmark snapped to signedValueSnapshotCents.
 */
function buildTickmarkRecord(
  input: ToggleTickmarkInput,
  tier: ReviewTier,
  reviewer: string,
  snapshot: Cents,
): ReviewTickmark {
  const targetKey = makeTargetKey(input.worksheetId, input.cellRef);
  const timestamp = input.timestamp ? sanitizeText(input.timestamp) : new Date().toISOString();
  return {
    tickmarkId: `tmk_${shortHash(`${targetKey}|${tier}|${reviewer}|${timestamp}`)}`,
    targetKey,
    worksheetId: sanitizeText(input.worksheetId),
    ...(input.cellRef ? { cellRef: sanitizeText(input.cellRef) } : {}),
    tier,
    reviewer,
    timestamp,
    signedValueSnapshotCents: snapshot,
    stale: false,
    currentValueCents: snapshot,
  };
}

/** Toggle a 3-tier review tickmark on a worksheet line or cell. */
export function toggleReviewTickmark(
  existing: readonly ReviewTickmark[],
  input: ToggleTickmarkInput,
): readonly ReviewTickmark[] {
  const tier = assertReviewTier(input.tier);
  const reviewer = sanitizeText(input.reviewer);
  if (reviewer.length === 0) fail('INVALID_INPUT', 'Review tickmark requires a non-empty reviewer name.');
  const snapshot = assertCents(input.signedValueSnapshotCents, 'signedValueSnapshotCents');
  const targetKey = makeTargetKey(input.worksheetId, input.cellRef);
  const sameSlot = (t: ReviewTickmark): boolean => t.targetKey === targetKey && t.tier === tier;
  const found = existing.find(sameSlot);
  const withoutSlot = existing.filter((t) => !sameSlot(t));
  if (found && !found.stale && found.signedValueSnapshotCents === snapshot) return withoutSlot;
  return [...withoutSlot, buildTickmarkRecord(input, tier, reviewer, snapshot)];
}

function buildLiveValueIndex(worksheets: readonly CalculationWorksheet[]): ReadonlyMap<string, Cents> {
  const index = new Map<string, Cents>();
  for (const ws of worksheets) {
    index.set(ws.worksheetId, ws.finalReturnTotalCents);
    for (const row of ws.rows) {
      index.set(makeTargetKey(ws.worksheetId, row.cellRef), row.computedCents);
      index.set(makeTargetKey(ws.worksheetId, row.rowId), row.computedCents);
    }
  }
  return index;
}

/**
 * Auto-stale invalidation: compares every tickmark's signedValueSnapshotCents against
 * the live worksheet finalReturnTotalCents (or cell value) and marks stale=true on any change.
 */
export function evaluateTickmarksForStaleness(
  tickmarks: readonly ReviewTickmark[],
  worksheets: readonly CalculationWorksheet[],
): readonly ReviewTickmark[] {
  const live = buildLiveValueIndex(worksheets);
  return tickmarks.map((t) => {
    const current = live.get(t.targetKey);
    if (current === undefined) {
      return { ...t, stale: true };
    }
    return {
      ...t,
      stale: current !== t.signedValueSnapshotCents,
      currentValueCents: current,
    };
  });
}

/** Create a new cell-level review note (starts in "open" status). */
export function createCellReviewNote(input: CreateCellNoteInput): CellReviewNote {
  const authorRole = assertPreparerRole(input.authorRole);
  const author = sanitizeText(input.author);
  const text = sanitizeText(input.text);
  if (author.length === 0) fail('INVALID_INPUT', 'Cell review note requires a non-empty author.');
  if (text.length === 0) fail('INVALID_INPUT', 'Cell review note requires non-empty text.');
  const timestamp = input.timestamp ? sanitizeText(input.timestamp) : new Date().toISOString();
  const targetKey = makeTargetKey(input.worksheetId, input.cellRef);
  return {
    noteId: `note_${shortHash(`${targetKey}|${author}|${timestamp}|${text}`)}`,
    targetKey,
    worksheetId: sanitizeText(input.worksheetId),
    ...(input.cellRef ? { cellRef: sanitizeText(input.cellRef) } : {}),
    formName: sanitizeText(input.formName),
    lineNumber: sanitizeText(input.lineNumber),
    author,
    authorRole,
    text,
    timestamp,
    status: 'open',
    carryForwardNextYear: Boolean(input.carryForwardNextYear),
    replies: [],
    updatedAt: timestamp,
  };
}

/** Append a threaded reply to an existing cell review note. */
export function addCellReviewNoteReply(
  note: CellReviewNote,
  input: AddCellNoteReplyInput,
): CellReviewNote {
  const role = assertPreparerRole(input.role);
  const author = sanitizeText(input.author);
  const text = sanitizeText(input.text);
  if (author.length === 0) fail('INVALID_INPUT', 'Reply requires a non-empty author.');
  if (text.length === 0) fail('INVALID_INPUT', 'Reply requires non-empty text.');
  const timestamp = input.timestamp ? sanitizeText(input.timestamp) : new Date().toISOString();
  const reply: CellReviewNoteReply = {
    replyId: `rep_${shortHash(`${note.noteId}|${author}|${timestamp}|${text}`)}`,
    author,
    role,
    text,
    timestamp,
  };
  return {
    ...note,
    replies: [...note.replies, reply],
    updatedAt: timestamp,
  };
}

/** Input for updating a cell review note status. */
export interface UpdateCellNoteStatusInput {
  readonly status: CellNoteStatus;
  readonly actorName: string;
  readonly actorRole: PreparerRole;
  readonly timestamp?: string;
}

/** Transition a cell review note between open, addressed, and cleared. */
export function updateCellReviewNoteStatus(
  note: CellReviewNote,
  input: UpdateCellNoteStatusInput,
): CellReviewNote {
  const nextStatus = assertCellNoteStatus(input.status);
  assertPreparerRole(input.actorRole);
  const actor = sanitizeText(input.actorName);
  if (actor.length === 0) fail('INVALID_INPUT', 'Updating note status requires a non-empty actor name.');
  const ts = input.timestamp ? sanitizeText(input.timestamp) : new Date().toISOString();
  return {
    ...note,
    status: nextStatus,
    updatedAt: ts,
    ...(nextStatus === 'cleared' ? { clearedBy: actor, clearedAt: ts } : {}),
  };
}

function collectNoteDiagnostics(notes: readonly CellReviewNote[]): readonly TaxDiagnostic[] {
  return notes
    .filter((n) => n.status === 'open' || n.status === 'addressed')
    .map((n) => ({
      severity: n.status === 'open' ? 'error' : 'warning',
      code: 'open_review_notes',
      message: `Review note [${n.status}] on ${n.formName} Line ${n.lineNumber} (${n.targetKey}) by ${n.author}: ${n.text}`,
    }));
}

function collectStaleTickmarkDiagnostics(tickmarks: readonly ReviewTickmark[]): readonly TaxDiagnostic[] {
  return tickmarks
    .filter((t) => t.stale)
    .map((t) => {
      const currentDisp = t.currentValueCents !== undefined ? formatUsd(t.currentValueCents) : 'missing';
      return {
        severity: t.tier === 'partner' ? 'error' : 'warning',
        code: 'stale_signoffs',
        message: `Stale ${t.tier} tickmark on ${t.targetKey} (signed at ${formatUsd(t.signedValueSnapshotCents)} by ${t.reviewer}; current value ${currentDisp}). Re-review required.`,
      };
    });
}

function collectReviewDiagnostics(
  tickmarks: readonly ReviewTickmark[],
  notes: readonly CellReviewNote[],
): readonly TaxDiagnostic[] {
  return [...collectNoteDiagnostics(notes), ...collectStaleTickmarkDiagnostics(tickmarks)];
}

/** Build the Open Review Notes & Tickmark Summary with auto-stale invalidation & pre-file diagnostics. */
export function buildReviewSummary(
  worksheets: readonly CalculationWorksheet[],
  tickmarks: readonly ReviewTickmark[],
  notes: readonly CellReviewNote[],
): ReviewSummary {
  const evaluated = evaluateTickmarksForStaleness(tickmarks, worksheets);
  let openNotesCount = 0;
  let addressedNotesCount = 0;
  let clearedNotesCount = 0;
  let carryForwardNotesCount = 0;
  for (const n of notes) {
    if (n.status === 'open') openNotesCount += 1;
    else if (n.status === 'addressed') addressedNotesCount += 1;
    else clearedNotesCount += 1;
    if (n.carryForwardNextYear) carryForwardNotesCount += 1;
  }
  const staleTickmarksCount = evaluated.filter((t) => t.stale).length;
  return {
    tickmarks: evaluated,
    notes,
    openNotesCount,
    addressedNotesCount,
    clearedNotesCount,
    staleTickmarksCount,
    carryForwardNotesCount,
    preFileDiagnostics: collectReviewDiagnostics(evaluated, notes),
  };
}
