/**
 * Atomic persistence for Government Form workpapers, override adjustments,
 * payer templates, and PY-column preference (FM-006, FM-014).
 */
import { resolve } from 'node:path';
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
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

/** Load persisted Government Form state, or empty defaults. */
export function loadGovernmentFormState(dataDir: string): PersistedGovernmentFormState {
  const raw = readJsonFileOrNull(resolve(dataDir, STATE_FILENAME));
  if (!raw || typeof raw !== 'object') return EMPTY_STATE;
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
export function saveGovernmentFormState(dataDir: string, state: PersistedGovernmentFormState): void {
  writeJsonAtomic(resolve(dataDir, STATE_FILENAME), state);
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
