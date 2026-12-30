/** Validate a single review against the visible workpaper before recording any audit event. */
import { randomUUID } from 'node:crypto';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { isCalendarDate } from '../core/identity.ts';
import { formatUsd } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { recordOverrideAdjustment, recordWorkpaperAudit } from './adjustments.ts';
import { sourceStamp } from './source-review.ts';
import { appendAdjustment, markRowLifecycle, workpaperOverrideKey, type PersistedGovernmentFormState } from './store.ts';
import type { GlassBoxWorkpaper, GovernmentFormWorkstation, WorkpaperRow } from './types.ts';

type Body = Record<string, unknown>;
type Station = GovernmentFormWorkstation & { readonly liveReturn?: boolean };
type State = PersistedGovernmentFormState;
type Edit = { body: Body; state: State; paper: GlassBoxWorkpaper; year: number; live: boolean };
const MAX_LABEL = 120;

function text(body: Body, name: string, fallback = ''): string {
  if (!Object.hasOwn(body, name)) return fallback;
  const value = body[name];
  if (typeof value !== 'string') fail('INVALID_INPUT', 'Check the workpaper entry.');
  return sanitizeText(value);
}

function selectedPaper(station: Station, body: Body): GlassBoxWorkpaper {
  const paper = station.workpapers.find(item => item.workpaperId === body['workpaperId']);
  if (!paper) fail('INVALID_INPUT', 'Reopen the workpaper for this return.');
  validateSelection(paper, body, station.liveReturn === true);
  return paper;
}

function validateSelection(paper: GlassBoxWorkpaper, body: Body, live: boolean) {
  if ((live || body['revision'] !== undefined) && body['revision'] !== paper.revision) {
    fail('INVALID_INPUT', 'This workpaper changed. Reopen the form and review the current amounts.');
  }
  if ((body['formId'] ?? paper.formId) !== paper.formId) fail('INVALID_INPUT', 'Select the current form.');
  if ((body['line'] ?? paper.line) !== paper.line) fail('INVALID_INPUT', 'Select the current line.');
}

function selectedRow({ paper, body }: Edit): WorkpaperRow {
  const row = paper.rows.find(item => item.rowId === body['rowId']);
  if (!row || row.status !== 'active') fail('INVALID_INPUT', 'Select an active row on this workpaper.');
  if (row.origin === 'prior_year') fail('INVALID_INPUT', 'Prior-year rows are read-only. Open the saved year to make corrections.');
  return row;
}

function actor({ paper, body }: Edit) {
  return { workpaperId: paper.workpaperId, actor: text(body, 'actor', 'Staff Preparer'), seat: text(body, 'seat', 'staff') };
}

function rowName(row: Pick<WorkpaperRow, 'label' | 'entryDate'>): string {
  return row.entryDate ? row.entryDate + ' · ' + row.label : row.label;
}

function proposedAmount(edit: Edit): number {
  const cents = edit.body['overrideCents'];
  if (typeof cents === 'number' && !edit.live) return Math.round(cents);
  const raw = edit.body['overrideDollars'];
  if (raw == null || (typeof raw === 'string' && !/\d/.test(raw))) {
    fail('INVALID_INPUT', 'Enter the override amount, including zero, or use Clear override.');
  }
  return parseDollarAmountToCents(raw, 'Override');
}

function changeOverride(edit: Edit, row: WorkpaperRow): State {
  const { paper, state, body } = edit;
  const clear = body['clearOverride'] === true;
  if (clear && row.columns.overrideCents === null) fail('INVALID_INPUT', 'There is no override to clear.');
  const amount = clear ? row.columns.autoFlowCents : proposedAmount(edit);
  if (!clear && amount === row.columns.overrideCents) fail('INVALID_INPUT', 'This override is already saved.');
  const adjustment = recordOverrideAdjustment({
    ...actor(edit), rowId: row.rowId, formId: paper.formId, line: paper.line,
    originalCents: row.columns.finalCents, newCents: amount, reasonMemo: text(body, 'reasonMemo'),
  });
  const change = formatUsd(adjustment.originalCents) + ' → ' + formatUsd(amount);
  const audit = recordWorkpaperAudit({
    ...actor(edit), rowId: row.rowId, action: 'override', timestamp: adjustment.timestamp,
    detail: rowName(row) + (clear ? ' · Cleared override · ' : ' · ') + change + ' · ' + adjustment.reasonMemo,
  });
  const key = workpaperOverrideKey(paper.workpaperId, row.rowId);
  const rowOverrides = clear ? Object.fromEntries(Object.entries(state.rowOverrides).filter(([id]) => id !== key))
    : { ...state.rowOverrides, [key]: amount };
  return appendAdjustment({ ...state, rowOverrides }, adjustment, { ...audit, sourceStamp: sourceStamp(row) });
}

function manualName(candidate: string) {
  return candidate.normalize('NFKC').replace(/[\p{Cf}\s]+/gu, '').toLowerCase();
}

function manualDate(edit: Edit) {
  const date = text(edit.body, 'entryDate');
  if (date && (!isCalendarDate(date) || !date.startsWith(String(edit.year)))) {
    fail('INVALID_INPUT', 'Enter a valid date in the workpaper year or leave the date blank.');
  }
  return date;
}

function manualLabel(edit: Edit) {
  const label = text(edit.body, 'label', edit.live ? '' : 'Manual row');
  if (!manualName(label) || label.length > MAX_LABEL) fail('INVALID_INPUT', 'Enter a row description of up to 120 characters.');
  return label;
}

function manualDetails(edit: Edit) {
  const label = manualLabel(edit);
  const normalized = manualName(label);
  const date = manualDate(edit);
  function sameDay(row: WorkpaperRow) {
    return row.status === 'active' && manualName(row.label) === normalized && (row.entryDate ?? '') === date;
  }
  if (edit.paper.rows.some(sameDay)) fail('INVALID_INPUT', 'That row already exists. Select it or use a distinct description or date.');
  return { label, ...(date ? { entryDate: date } : {}) };
}

function addManual(edit: Edit): State {
  const { body, state, paper } = edit;
  const rowId = text(body, 'rowId', 'manual-' + randomUUID());
  if (!/^manual-[A-Za-z0-9_-]+$/.test(rowId) || paper.rows.some(row => row.rowId === rowId)) {
    fail('INVALID_INPUT', 'This row identifier is already used or invalid. Reopen the workpaper.');
  }
  const row = { workpaperId: paper.workpaperId, rowId, ...manualDetails(edit) };
  const audit = recordWorkpaperAudit({ ...actor(edit), rowId, action: 'add', detail: rowName(row) });
  return { ...state, addedRows: [...state.addedRows, row], audit: [...state.audit, audit] };
}

/** The caller applies the result before saving so a failed recalculation never leaves a false audit record. */
export function editWorkpaper(station: Station, state: State, body: Body, override: boolean): State {
  const paper = selectedPaper(station, body);
  const edit = { paper, state, body, live: station.liveReturn === true, year: station.taxYear };
  if (override) return changeOverride(edit, selectedRow(edit));
  const action = body['action'];
  if (action === 'add') return addManual(edit);
  if (action !== 'archive' && action !== 'delete') fail('INVALID_INPUT', 'Choose a workpaper row action.');
  const row = selectedRow(edit);
  if (action === 'delete' && row.origin !== 'auto_flow') fail('INVALID_INPUT', 'Only auto-flow rows can be deleted. Archive this row instead.');
  const detail = rowName(row) + ' · ' + formatUsd(row.columns.finalCents);
  const audit = recordWorkpaperAudit({ ...actor(edit), rowId: row.rowId, action, detail });
  return markRowLifecycle(state, row.rowId, action === 'archive' ? 'archived' : 'deleted', { ...audit, sourceStamp: sourceStamp(row) });
}
