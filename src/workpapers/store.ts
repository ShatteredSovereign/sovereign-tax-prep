/**
 * Atomic persistence for Government Form workpapers, override adjustments,
 * payer templates, and PY-column preference (FM-006, FM-014).
 */
import type { ReturnWorkspace } from '../return-workspace/types.ts';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { assertNotSymlink, readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
import type { OverrideAdjustment, PayerTemplate, WorkpaperAuditEvent } from './types.ts';

const STATE_FILENAME = 'government-form-state.json';

/** Persisted Government Form workstation state. */
export interface PersistedGovernmentFormState {
  readonly adjustments: readonly OverrideAdjustment[];
  readonly audit: readonly WorkpaperAuditEvent[];
  readonly payerTemplates: readonly PayerTemplate[];
  readonly showPyColumn: boolean;
  readonly archivedRowIds: readonly string[];
  readonly deletedRowIds: readonly string[];
  readonly addedRows: readonly { readonly workpaperId: string; readonly rowId: string; readonly label: string }[];
  readonly rowOverrides: Readonly<Record<string, number>>;
}

const EMPTY_STATE: PersistedGovernmentFormState = {
  adjustments: [],
  audit: [],
  payerTemplates: [],
  showPyColumn: true,
  archivedRowIds: [],
  deletedRowIds: [],
  addedRows: [],
  rowOverrides: {},
};

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function scopedPath(dataDir: string, id: string, year: number, owner: number): string {
  if (!/^(?:original|[0-9a-f-]{36})$/.test(id) || !Number.isSafeInteger(year) || !Number.isSafeInteger(owner) || owner < 0) {
    fail('INVALID_INPUT', 'Invalid return reference for the workpaper.');
  }
  return resolve(dataDir, ['workpapers', id, year, owner].join('-') + '.json');
}

// Keep the old unscoped file for the example workstation only. It contains no
// reliable client, owner or tax-year identifier to attach to a live return.
function statePath(dataDir: string, live?: ReturnWorkspace | null): string {
  if (!live?.live) return resolve(dataDir, STATE_FILENAME);
  return scopedPath(dataDir, live.returnId ?? 'original', live.taxYear, live.business.selectedOwner ?? 0);
}

function copyReview(source: string, target: string): void {
  const review = readJsonFileOrNull(source);
  if (review === null) return;
  assertSafeJsonObject(review);
  // Leave the original usable if a later snapshot or active-return write fails.
  writeJsonAtomic(target, review);
}

/** Copy the original draft's per-owner reviews before assigning its first client ID. */
export function migrateLegacyWorkpapers(dataDir: string, ws: ReturnWorkspace, id: string): void {
  if (!ws.live || ws.returnId !== undefined) return;
  const years = new Set<number>([ws.taxYear, ...(ws.savedYears ?? []).map((year) => year.taxYear)]);
  assertNotSymlink(dataDir);
  for (const name of readdirSync(dataDir)) {
    const match = /^workpapers-original-(\d{4})-(0|[1-9]\d*)\.json$/.exec(name);
    if (!match || !years.has(Number(match[1]))) continue;
    const target = scopedPath(dataDir, id, Number(match[1]), Number(match[2]));
    copyReview(resolve(dataDir, name), target);
  }
}

/** Load persisted Government Form state, or empty defaults. */
export function loadGovernmentFormState(dataDir: string, live?: ReturnWorkspace | null): PersistedGovernmentFormState {
  const raw = readJsonFileOrNull(statePath(dataDir, live));
  if (!raw || typeof raw !== 'object') return { ...EMPTY_STATE, showPyColumn: !live?.live };
  assertSafeJsonObject(raw);
  const rec = raw as Record<string, unknown>;
  return {
    adjustments: asArray(rec['adjustments']) as readonly OverrideAdjustment[],
    audit: asArray(rec['audit']) as readonly WorkpaperAuditEvent[],
    payerTemplates: asArray(rec['payerTemplates']) as readonly PayerTemplate[],
    showPyColumn: typeof rec['showPyColumn'] === 'boolean' ? rec['showPyColumn'] : true,
    archivedRowIds: asArray(rec['archivedRowIds']) as readonly string[],
    deletedRowIds: asArray(rec['deletedRowIds']) as readonly string[],
    addedRows: asArray(rec['addedRows']) as PersistedGovernmentFormState['addedRows'],
    rowOverrides: rec['rowOverrides'] !== null && typeof rec['rowOverrides'] === 'object' && !Array.isArray(rec['rowOverrides'])
      ? rec['rowOverrides'] as Readonly<Record<string, number>>
      : {},
  };
}

/** Atomically persist Government Form state. */
export function saveGovernmentFormState(dataDir: string, state: PersistedGovernmentFormState, live?: ReturnWorkspace | null): void {
  writeJsonAtomic(statePath(dataDir, live), state);
}

/** Append an override adjustment and its audit event. */
export function appendAdjustment(
  state: PersistedGovernmentFormState,
  adjustment: OverrideAdjustment,
  audit: WorkpaperAuditEvent,
): PersistedGovernmentFormState {
  return {
    ...state,
    adjustments: [...state.adjustments, adjustment],
    audit: [...state.audit, audit],
  };
}

/** Upsert a payer template by templateId. */
export function upsertPayerTemplate(
  state: PersistedGovernmentFormState,
  template: PayerTemplate,
): PersistedGovernmentFormState {
  const rest = state.payerTemplates.filter((item) => item.templateId !== template.templateId);
  return { ...state, payerTemplates: [...rest, template] };
}

/** Record an archived or deleted row id without dropping history. */
export function markRowLifecycle(
  state: PersistedGovernmentFormState,
  rowId: string,
  status: 'archived' | 'deleted',
  audit: WorkpaperAuditEvent,
): PersistedGovernmentFormState {
  if (rowId.trim().length === 0) fail('INVALID_INPUT', 'Row lifecycle change requires rowId.');
  const archived = status === 'archived' ? [...state.archivedRowIds, rowId] : state.archivedRowIds;
  const deleted = status === 'deleted' ? [...state.deletedRowIds, rowId] : state.deletedRowIds;
  return { ...state, archivedRowIds: archived, deletedRowIds: deleted, audit: [...state.audit, audit] };
}
