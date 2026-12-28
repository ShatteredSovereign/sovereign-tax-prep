/**
 * Tagged Override Adjustments for manual entries and non-zero deltas.
 * Every adjustment records actor/seat, timestamp, original vs new value, and reason memo.
 */
import { createHash } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { assertPreparerRole } from '../worksheets/overrides.ts';
import type { PreparerRole } from '../worksheets/types.ts';
import type { GovernmentFormId, OverrideAdjustment, WorkpaperAuditEvent } from './types.ts';

/** Input for recording an override adjustment. */
export interface RecordAdjustmentInput {
  readonly workpaperId: string;
  readonly rowId: string;
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly actor: string;
  readonly seat: string;
  readonly timestamp?: string;
  readonly originalCents: Cents;
  readonly newCents: Cents;
  readonly reasonMemo: string;
}

function requireMemo(reasonMemo: string, actor: string): { readonly memo: string; readonly actor: string } {
  const memo = sanitizeText(reasonMemo);
  const cleanActor = sanitizeText(actor);
  if (memo.length === 0) fail('INVALID_INPUT', 'Override adjustment requires a non-empty reason memo.');
  if (cleanActor.length === 0) fail('INVALID_INPUT', 'Override adjustment requires a non-empty actor.');
  return { memo, actor: cleanActor };
}

function adjustmentId(workpaperId: string, rowId: string, timestamp: string, newCents: Cents): string {
  const hash = createHash('sha256')
    .update(`${workpaperId}|${rowId}|${timestamp}|${newCents}`)
    .digest('hex')
    .slice(0, 12);
  return `adj_${hash}`;
}

/** Record a tagged override adjustment. Blank/untouched overrides must not call this. */
export function recordOverrideAdjustment(input: RecordAdjustmentInput): OverrideAdjustment {
  const originalCents = assertCents(input.originalCents, 'originalCents');
  const newCents = assertCents(input.newCents, 'newCents');
  const { memo, actor } = requireMemo(input.reasonMemo, input.actor);
  const seat: PreparerRole = assertPreparerRole(input.seat);
  const timestamp = input.timestamp ? sanitizeText(input.timestamp) : new Date().toISOString();
  const workpaperId = sanitizeText(input.workpaperId);
  const rowId = sanitizeText(input.rowId);
  if (workpaperId.length === 0 || rowId.length === 0) {
    fail('INVALID_INPUT', 'Override adjustment requires workpaperId and rowId.');
  }
  return {
    adjustmentId: adjustmentId(workpaperId, rowId, timestamp, newCents),
    workpaperId,
    rowId,
    formId: input.formId,
    line: sanitizeText(input.line),
    actor,
    seat,
    timestamp,
    originalCents,
    newCents,
    deltaCents: assertCents(newCents - originalCents, 'deltaCents'),
    reasonMemo: memo,
  };
}

/** Build an audit event for add / archive / delete / override. */
export function recordWorkpaperAudit(input: {
  readonly workpaperId: string;
  readonly rowId: string;
  readonly action: WorkpaperAuditEvent['action'];
  readonly actor: string;
  readonly seat: string;
  readonly timestamp?: string;
  readonly detail: string;
}): WorkpaperAuditEvent {
  const actor = sanitizeText(input.actor);
  if (actor.length === 0) fail('INVALID_INPUT', 'Workpaper audit requires a non-empty actor.');
  const timestamp = input.timestamp ? sanitizeText(input.timestamp) : new Date().toISOString();
  const hash = createHash('sha256')
    .update(`${input.workpaperId}|${input.rowId}|${input.action}|${timestamp}`)
    .digest('hex')
    .slice(0, 12);
  return {
    eventId: `aud_${hash}`,
    workpaperId: sanitizeText(input.workpaperId),
    rowId: sanitizeText(input.rowId),
    action: input.action,
    actor,
    seat: assertPreparerRole(input.seat),
    timestamp,
    detail: sanitizeText(input.detail),
  };
}

/** Adjustments that still need CPA review (non-zero delta). */
export function pendingReviewAdjustments(adjustments: readonly OverrideAdjustment[]): readonly OverrideAdjustment[] {
  return adjustments.filter((adj) => adj.deltaCents !== 0);
}
