/**
 * Excel-like rollover workpapers: prior-year rows + current auto-flow,
 * add rows, archive closed accounts without losing history, delete bad auto-flow rows.
 */
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { applyOverrideAmount, crossFootColumns, footWorkpaperRows, totalsCrossFoot } from './crossfoot.ts';
import { recordWorkpaperAudit } from './adjustments.ts';
import type {
  GlassBoxWorkpaper,
  GovernmentFormId,
  SourceDocumentRef,
  WorkpaperAuditEvent,
  WorkpaperRow,
} from './types.ts';
import type { Cents } from '../core/money.ts';

/** Seed row used when rolling a workpaper forward. */
export interface RolloverSeedRow {
  readonly rowId: string;
  readonly label: string;
  readonly source: SourceDocumentRef | null;
  readonly pyCents: Cents | null;
  readonly autoFlowCents: Cents;
  readonly origin: WorkpaperRow['origin'];
}

function toActiveRow(seed: RolloverSeedRow): WorkpaperRow {
  return {
    rowId: seed.rowId,
    label: seed.label,
    source: seed.source,
    columns: crossFootColumns(seed.pyCents, seed.autoFlowCents, null),
    status: 'active',
    origin: seed.origin,
  };
}

function assembleWorkpaper(
  workpaperId: string,
  formId: GovernmentFormId,
  line: string,
  title: string,
  rows: readonly WorkpaperRow[],
): GlassBoxWorkpaper {
  const totals = footWorkpaperRows(rows);
  return {
    workpaperId,
    formId,
    line,
    title,
    rows,
    totals,
    footsVertically: true,
    crossFoots: totalsCrossFoot(totals),
  };
}

/** Pre-build a workpaper from prior-year rollover plus current auto-flow rows. */
export function buildRolloverWorkpaper(input: {
  readonly workpaperId: string;
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly title: string;
  readonly priorYearRows: readonly RolloverSeedRow[];
  readonly autoFlowRows: readonly RolloverSeedRow[];
}): GlassBoxWorkpaper {
  const byId = new Map<string, WorkpaperRow>();
  for (const seed of input.priorYearRows) {
    byId.set(seed.rowId, toActiveRow({ ...seed, origin: 'prior_year' }));
  }
  for (const seed of input.autoFlowRows) {
    const existing = byId.get(seed.rowId);
    if (existing) {
      byId.set(seed.rowId, {
        ...existing,
        source: seed.source ?? existing.source,
        columns: crossFootColumns(existing.columns.pyCents, seed.autoFlowCents, existing.columns.overrideCents),
        origin: seed.origin,
      });
    } else {
      byId.set(seed.rowId, toActiveRow(seed));
    }
  }
  return assembleWorkpaper(input.workpaperId, input.formId, input.line, input.title, [...byId.values()]);
}

function replaceRow(workpaper: GlassBoxWorkpaper, rowId: string, next: WorkpaperRow): GlassBoxWorkpaper {
  const rows = workpaper.rows.map((row) => (row.rowId === rowId ? next : row));
  if (!rows.some((row) => row.rowId === rowId)) {
    fail('INVALID_INPUT', `Unknown workpaper row "${rowId}".`);
  }
  return assembleWorkpaper(workpaper.workpaperId, workpaper.formId, workpaper.line, workpaper.title, rows);
}

function findRow(workpaper: GlassBoxWorkpaper, rowId: string): WorkpaperRow {
  const row = workpaper.rows.find((item) => item.rowId === rowId);
  if (!row) fail('INVALID_INPUT', `Unknown workpaper row "${rowId}".`);
  return row;
}

/** Add a manual row. Auto-flow values stay zero until mapped. */
export function addWorkpaperRow(
  workpaper: GlassBoxWorkpaper,
  input: { readonly rowId: string; readonly label: string; readonly pyCents?: Cents | null },
): GlassBoxWorkpaper {
  const rowId = sanitizeText(input.rowId);
  const label = sanitizeText(input.label);
  if (rowId.length === 0 || label.length === 0) fail('INVALID_INPUT', 'New workpaper rows require rowId and label.');
  if (workpaper.rows.some((row) => row.rowId === rowId)) fail('INVALID_INPUT', `Duplicate workpaper row "${rowId}".`);
  const row: WorkpaperRow = {
    rowId,
    label,
    source: null,
    columns: crossFootColumns(input.pyCents ?? null, 0, null),
    status: 'active',
    origin: 'manual',
  };
  return assembleWorkpaper(workpaper.workpaperId, workpaper.formId, workpaper.line, workpaper.title, [...workpaper.rows, row]);
}

/** Archive a closed account. History is retained; the row no longer foots. */
export function archiveWorkpaperRow(workpaper: GlassBoxWorkpaper, rowId: string): GlassBoxWorkpaper {
  const row = findRow(workpaper, rowId);
  if (row.status === 'deleted') fail('INVALID_INPUT', `Cannot archive deleted row "${rowId}".`);
  return replaceRow(workpaper, rowId, { ...row, status: 'archived' });
}

/** Delete a bad auto-flow row. The row remains in the binder with deleted status. */
export function deleteAutoFlowRow(workpaper: GlassBoxWorkpaper, rowId: string): GlassBoxWorkpaper {
  const row = findRow(workpaper, rowId);
  if (row.origin !== 'auto_flow') fail('INVALID_INPUT', `Only auto-flow rows can be deleted as bad imports; "${rowId}" is ${row.origin}.`);
  return replaceRow(workpaper, rowId, { ...row, status: 'deleted' });
}

/** Set or clear an override cell. Null restores the blank/muted untouched state. */
export function setWorkpaperOverride(
  workpaper: GlassBoxWorkpaper,
  rowId: string,
  overrideCents: Cents | null,
): GlassBoxWorkpaper {
  const row = findRow(workpaper, rowId);
  if (row.status !== 'active') fail('INVALID_INPUT', `Cannot override inactive row "${rowId}".`);
  return replaceRow(workpaper, rowId, { ...row, columns: applyOverrideAmount(row.columns, overrideCents) });
}

/** Recompute live footing after any row mutation. */
export function refreshWorkpaperFooting(workpaper: GlassBoxWorkpaper): GlassBoxWorkpaper {
  return assembleWorkpaper(workpaper.workpaperId, workpaper.formId, workpaper.line, workpaper.title, workpaper.rows);
}

/** Audit helper used by the store when rows change. */
export function auditRowChange(
  workpaperId: string,
  rowId: string,
  action: WorkpaperAuditEvent['action'],
  actor: string,
  seat: string,
  detail: string,
): WorkpaperAuditEvent {
  return recordWorkpaperAudit({ workpaperId, rowId, action, actor, seat, detail });
}
