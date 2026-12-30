/**
 * Apply persisted overrides, added rows, and archive/delete lifecycle onto live workpapers.
 */
import { createHash } from 'node:crypto';
import { applyOverrideAmount } from './crossfoot.ts';
import { manualWorkpaperRow, refreshWorkpaperFooting } from './rollover.ts';
import { currentSourceReviews } from './source-review.ts';
import { workpaperOverrideKey, type PersistedGovernmentFormState } from './store.ts';
import type { GlassBoxWorkpaper, GovernmentFormBox, GovernmentFormWorkstation, WorkpaperRow } from './types.ts';

export { workpaperOverrideKey };

function addedRows(wp: GlassBoxWorkpaper, state: PersistedGovernmentFormState): WorkpaperRow[] {
  const rows = [...wp.rows];
  const known = new Set(rows.map(row => row.rowId));
  for (const entry of state.addedRows) {
    if (entry.workpaperId !== wp.workpaperId || known.has(entry.rowId)) continue;
    known.add(entry.rowId);
    rows.push(manualWorkpaperRow(entry));
  }
  return rows;
}

// Earlier clients saved bare document IDs. Recover their line from the original
// audit entry. Without an audit, a shared document is ambiguous and must stay active.
function lifecycleKeys(state: PersistedGovernmentFormState, action: 'archive' | 'delete', fallback: readonly GlassBoxWorkpaper[]) {
  const stored = new Set(action === 'archive' ? state.archivedRowIds : state.deletedRowIds);
  if (!stored.size) return stored;
  const unknown = new Set(stored);
  for (const event of state.audit) {
    if (event.action !== action || !stored.has(event.rowId)) continue;
    stored.add(workpaperOverrideKey(event.workpaperId, event.rowId));
    unknown.delete(event.rowId);
  }
  if (unknown.size) resolveLegacyKeys(fallback, unknown, stored);
  return stored;
}

function resolveLegacyKeys(papers: readonly GlassBoxWorkpaper[], unknown: ReadonlySet<string>, stored: Set<string>) {
  const matches = new Map<string, string | null>();
  for (const paper of papers) {
    const keys = paper.rows.map(row => row.rowId).filter(id => unknown.has(id));
    for (const id of keys) matches.set(id, matches.has(id) ? null : paper.workpaperId);
  }
  matches.forEach((paper, id) => { if (paper) stored.add(workpaperOverrideKey(paper, id)); });
}

function reviewIndex(state: PersistedGovernmentFormState, fallback: readonly GlassBoxWorkpaper[]) {
  return {
    state,
    archived: lifecycleKeys(state, 'archive', fallback),
    deleted: lifecycleKeys(state, 'delete', fallback),
  };
}

function applyOneWorkpaper(wp: GlassBoxWorkpaper, index: ReturnType<typeof reviewIndex>, context: string) {
  const rows = addedRows(wp, index.state).map(row => {
    const key = workpaperOverrideKey(wp.workpaperId, row.rowId);
    const override = index.state.rowOverrides[key];
    const columns = typeof override === 'number' ? applyOverrideAmount(row.columns, override) : row.columns;
    const removed = row.origin === 'auto_flow' && index.deleted.has(key);
    const status = removed ? 'deleted' : index.archived.has(key) ? 'archived' : row.status;
    return { ...row, columns, status } satisfies WorkpaperRow;
  });
  const revision = createHash('sha256').update(JSON.stringify([context, wp.workpaperId, rows, index.state.audit.length])).digest('hex');
  return { ...refreshWorkpaperFooting({ ...wp, rows }), revision };
}

function openAdjustments(state: PersistedGovernmentFormState, papers: readonly GlassBoxWorkpaper[]) {
  const latest = new Map(state.adjustments.map(item => [workpaperOverrideKey(item.workpaperId, item.rowId), item]));
  return papers.flatMap(paper => paper.rows.flatMap(row => {
    if (row.status !== 'active' || !row.columns.deltaCents) return [];
    const item = latest.get(workpaperOverrideKey(paper.workpaperId, row.rowId));
    return item ? [{ ...item, originalCents: row.columns.autoFlowCents, deltaCents: row.columns.deltaCents }] : [];
  }));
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
    reviewBadge: box.reviewBadge || wp.rows.some(row => row.status !== 'active' || row.columns.deltaCents !== 0),
  };
}

/** Resolve the current proposals and any automatic retirements as one snapshot. */
export function resolveWorkstationReviews(
  workstation: GovernmentFormWorkstation,
  saved: PersistedGovernmentFormState,
  context = '',
) {
  const live = 'liveReturn' in workstation && workstation.liveReturn === true;
  const persisted = live && context !== '';
  const state = live ? currentSourceReviews(saved, workstation.workpapers, persisted) : saved;
  const index = reviewIndex(state, persisted ? [] : workstation.workpapers);
  const workpapers = workstation.workpapers.map((wp) => applyOneWorkpaper(wp, index, context));
  const projected = {
    ...workstation,
    workpapers,
    // Keep projections available for review without altering the return behind
    // the calculation engine, its dependent lines or the next year's basis.
    boxes: workstation.boxes.map((box) => {
      const adjusted = boxWithOverride(box, workpapers);
      return live ? { ...box, reviewBadge: adjusted.reviewBadge } : adjusted;
    }),
    adjustments: state.adjustments,
    audit: state.audit,
    reviewQueue: openAdjustments(state, workpapers),
    payerTemplates: state.payerTemplates,
    showPyColumn: state.showPyColumn,
  };
  return { projected, state };
}

/** Overlay persisted workstation mutations onto a freshly built workstation. */
export function applyPersistedWorkstationState(
  workstation: GovernmentFormWorkstation,
  saved: PersistedGovernmentFormState,
): GovernmentFormWorkstation {
  return resolveWorkstationReviews(workstation, saved).projected;
}
