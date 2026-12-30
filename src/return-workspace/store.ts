/**
 * Atomic persistence for the live working return (FM-006, FM-014).
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fail, TaxPrepError } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { readJsonFileOrNull, writeBoundedJsonAtomic } from '../storage/fs-atomic.ts';
import { migrateLegacyWorkpapers, reviewOwner } from '../workpapers/store.ts';
import { RETURN_WORKSPACE_SCHEMA, type ReturnWorkspace } from './types.ts';
import { refreshRegisteredSales } from './business-assets.ts';

const FILENAME = 'return-workspace.json';

function workspacePath(dataDir: string): string {
  return join(dataDir, FILENAME);
}

/** Load the live working return, or null when none has been started. */
export function loadReturnWorkspace(dataDir: string): ReturnWorkspace | null {
  return loadFile(workspacePath(dataDir));
}

function loadFile(path: string): ReturnWorkspace | null {
  const raw = readJsonFileOrNull(path);
  if (raw === null) return null;
  assertSafeJsonObject(raw);
  const rec = raw as { readonly schemaVersion?: unknown };
  if (rec.schemaVersion !== RETURN_WORKSPACE_SCHEMA) {
    fail('INVALID_INPUT', 'Saved return workspace has an unsupported schema version.');
  }
  const workspace = raw as ReturnWorkspace;
  try {
    return refreshRegisteredSales(workspace);
  } catch (error: unknown) {
    // Let the draft workstation report invalid register inputs and withhold computed amounts.
    if (error instanceof TaxPrepError && error.code === 'INVALID_INPUT') return workspace;
    throw error;
  }
}

/** Persist the live working return atomically. */
export function saveReturnWorkspace(dataDir: string, workspace: ReturnWorkspace): void {
  writeBoundedJsonAtomic(workspacePath(dataDir), workspace);
}

function snapshotPath(dataDir: string, id: string, kind: 'year' | 'client' = 'year'): string {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) fail('INVALID_INPUT', 'Invalid saved return reference.');
  return join(dataDir, 'return-' + kind + '-' + id + '.json');
}

/** Save the departing year first. A failed write must leave the current workspace intact. */
export function changeReturnYear(dataDir: string, current: ReturnWorkspace, next: ReturnWorkspace): ReturnWorkspace {
  const savedYears = [...(current.savedYears ?? [])];
  let copy = savedYears.find((record) => record.taxYear === current.taxYear);
  if (!copy) {
    copy = { taxYear: current.taxYear, snapshotId: randomUUID() };
    savedYears.push(copy);
  }
  const { returnId, returnLabel, otherReturns } = current;
  writeBoundedJsonAtomic(snapshotPath(dataDir, copy.snapshotId), { ...current, savedYears: undefined, otherReturns: undefined });
  return { ...next, savedYears, returnId, returnLabel, otherReturns };
}

function sameClient(current: ReturnWorkspace, next: ReturnWorkspace): boolean {
  // Older snapshots predate client identifiers, but still require an explicit year link.
  return next.form === current.form && (!next.returnId || next.returnId === current.returnId);
}

/** Only open years linked to the current return. Filenames never come from the browser. */
export function readSavedYear(dataDir: string, current: ReturnWorkspace, year: number): ReturnWorkspace {
  if (year === current.taxYear) return current;
  const copy = current.savedYears?.find((record) => record.taxYear === year);
  if (!copy) fail('INVALID_INPUT', 'This return has no saved copy for that year.');
  const next = loadFile(snapshotPath(dataDir, copy.snapshotId));
  if (!next || next.taxYear !== year || !sameClient(current, next)) fail('INVALID_INPUT', 'Cannot verify the saved tax year.');
  return { ...next, returnId: current.returnId };
}

/** Archive the active return only after the requested year has been verified. */
export function openSavedYear(dataDir: string, current: ReturnWorkspace, year: number): ReturnWorkspace {
  if (year === current.taxYear) return current;
  return changeReturnYear(dataDir, current, readSavedYear(dataDir, current, year));
}

function clientLabel(ws: ReturnWorkspace): string {
  const person = ws.individual.taxpayer;
  const name = ws.form === '1040' ? [person.firstName, person.lastName].join(' ').trim() : ws.business.entityName;
  return ws.returnLabel || name || 'Untitled return';
}

function archiveClient(dataDir: string, ws: ReturnWorkspace) {
  const id = ws.returnId ?? randomUUID();
  migrateLegacyWorkpapers(dataDir, ws, id);
  writeBoundedJsonAtomic(snapshotPath(dataDir, id, 'client'), { ...ws, returnId: id, otherReturns: undefined });
  return { id, label: clientLabel(ws), form: ws.form, taxYear: ws.taxYear };
}

/** New work and imported packets must never discard a previously opened return. */
export function startSavedReturn(dataDir: string, next: ReturnWorkspace, label = ''): ReturnWorkspace {
  const current = loadReturnWorkspace(dataDir);
  const otherReturns = current ? [archiveClient(dataDir, current), ...(current.otherReturns ?? [])] : [];
  return { ...next, returnId: randomUUID(), returnLabel: label.trim(), otherReturns };
}

/** Switch among the active folder's known returns, preserving each client's own saved tax years. */
export function reopenReturn(dataDir: string, current: ReturnWorkspace, id: string): ReturnWorkspace {
  const choices = current.otherReturns ?? [];
  const choice = choices.find((row) => row.id === id);
  if (!choice) fail('INVALID_INPUT', 'Choose a saved return from the list.');
  const next = loadFile(snapshotPath(dataDir, choice.id, 'client'));
  if (next?.returnId !== id || next.form !== choice.form || next.taxYear !== choice.taxYear) {
    fail('INVALID_INPUT', 'The saved return does not match the selection.');
  }
  const otherReturns = [archiveClient(dataDir, current), ...choices.filter((row) => row.id !== id)];
  return { ...next, otherReturns };
}

/** The workstation uses the same key, including the original pre-library return. */
export function returnContext(ws: ReturnWorkspace | null): string {
  if (!ws) return '';
  const parts = [ws.returnId ?? 'original', ws.form, ws.taxYear, ws.business.selectedOwner ?? 0];
  const owner = reviewOwner(ws);
  if (owner) parts.push(owner);
  return parts.join('/');
}

/** Check after reading the entire body. No asynchronous work may intervene before saving. */
export function checkedReturn(dataDir: string, context: unknown): ReturnWorkspace | null {
  const current = loadReturnWorkspace(dataDir);
  if ((context ?? '') !== returnContext(current)) {
    fail('INVALID_INPUT', 'The open return changed. Reopen the correct client and year before continuing.');
  }
  return current;
}
