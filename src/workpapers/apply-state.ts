/**
 * Apply persisted overrides, added rows, and archive/delete lifecycle onto live workpapers.
 */
import {
  addWorkpaperRow,
  archiveWorkpaperRow,
  deleteAutoFlowRow,
  setWorkpaperOverride,
} from './rollover.ts';
import type { PersistedGovernmentFormState } from './store.ts';
import type { GlassBoxWorkpaper, GovernmentFormBox, GovernmentFormWorkstation } from './types.ts';

function overrideKey(workpaperId: string, rowId: string): string {
  return `${workpaperId}::${rowId}`;
}

function applyAddedRows(wp: GlassBoxWorkpaper, state: PersistedGovernmentFormState): GlassBoxWorkpaper {
  let next = wp;
  for (const added of state.addedRows.filter((row) => row.workpaperId === wp.workpaperId)) {
    if (!next.rows.some((row) => row.rowId === added.rowId)) {
      next = addWorkpaperRow(next, { rowId: added.rowId, label: added.label });
    }
  }
  return next;
}

function applyRowOverrides(wp: GlassBoxWorkpaper, state: PersistedGovernmentFormState): GlassBoxWorkpaper {
  let next = wp;
  for (const row of next.rows) {
    const ovr = state.rowOverrides[overrideKey(wp.workpaperId, row.rowId)];
    if (typeof ovr === 'number' && row.status === 'active') next = setWorkpaperOverride(next, row.rowId, ovr);
  }
  return next;
}

function applyLifecycle(wp: GlassBoxWorkpaper, state: PersistedGovernmentFormState): GlassBoxWorkpaper {
  let next = wp;
  for (const rowId of state.archivedRowIds) {
    if (next.rows.some((row) => row.rowId === rowId && row.status === 'active')) next = archiveWorkpaperRow(next, rowId);
  }
  for (const rowId of state.deletedRowIds) {
    const row = next.rows.find((item) => item.rowId === rowId);
    if (row?.origin === 'auto_flow' && row.status !== 'deleted') next = deleteAutoFlowRow(next, rowId);
  }
  return next;
}

function applyOneWorkpaper(wp: GlassBoxWorkpaper, state: PersistedGovernmentFormState): GlassBoxWorkpaper {
  return applyLifecycle(applyRowOverrides(applyAddedRows(wp, state), state), state);
}

function boxWithOverride(box: GovernmentFormBox, workpapers: readonly GlassBoxWorkpaper[]): GovernmentFormBox {
  const wpId = box.drillDown.workpaperId;
  if (!wpId) return box;
  const wp = workpapers.find((item) => item.workpaperId === wpId);
  if (!wp) return box;
  return {
    ...box,
    columns: {
      ...box.columns,
      overrideCents: wp.totals.overrideCents === 0 && wp.rows.every((row) => row.columns.overrideCents === null)
        ? null
        : wp.totals.finalCents,
      deltaCents: wp.totals.deltaCents,
      finalCents: wp.totals.finalCents,
    },
    reviewBadge: box.reviewBadge || wp.totals.deltaCents !== 0,
  };
}

/** Overlay persisted workstation mutations onto a freshly built workstation. */
export function applyPersistedWorkstationState(
  workstation: GovernmentFormWorkstation,
  state: PersistedGovernmentFormState,
): GovernmentFormWorkstation {
  const workpapers = workstation.workpapers.map((wp) => applyOneWorkpaper(wp, state));
  return {
    ...workstation,
    workpapers,
    boxes: workstation.boxes.map((box) => boxWithOverride(box, workpapers)),
    adjustments: state.adjustments,
    audit: state.audit,
    reviewQueue: state.adjustments.filter((adj) => adj.deltaCents !== 0),
    payerTemplates: state.payerTemplates,
    showPyColumn: state.showPyColumn,
  };
}

/** Persist key for a workpaper row override. */
export function workpaperOverrideKey(workpaperId: string, rowId: string): string {
  return overrideKey(workpaperId, rowId);
}
