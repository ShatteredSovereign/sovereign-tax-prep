/**
 * Atomic persistence for the live working return (FM-006, FM-014).
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
import { RETURN_WORKSPACE_SCHEMA, type ReturnWorkspace } from './types.ts';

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
  return raw as ReturnWorkspace;
}

/** Persist the live working return atomically. */
export function saveReturnWorkspace(dataDir: string, workspace: ReturnWorkspace): void {
  writeJsonAtomic(workspacePath(dataDir), workspace);
}

function snapshotPath(dataDir: string, id: string): string {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) fail('INVALID_INPUT', 'Invalid saved return reference.');
  return join(dataDir, 'return-year-' + id + '.json');
}

/** Save the departing year first. A failed write must leave the current workspace intact. */
export function changeReturnYear(dataDir: string, current: ReturnWorkspace, next: ReturnWorkspace): ReturnWorkspace {
  const savedYears = [...(current.savedYears ?? [])];
  let copy = savedYears.find((record) => record.taxYear === current.taxYear);
  if (!copy) {
    copy = { taxYear: current.taxYear, snapshotId: randomUUID() };
    savedYears.push(copy);
  }
  writeJsonAtomic(snapshotPath(dataDir, copy.snapshotId), { ...current, savedYears: undefined });
  return { ...next, savedYears };
}

/** Only open years linked to the current return. Filenames never come from the browser. */
export function openSavedYear(dataDir: string, current: ReturnWorkspace, year: number): ReturnWorkspace {
  if (year === current.taxYear) return current;
  const copy = current.savedYears?.find((record) => record.taxYear === year);
  if (!copy) fail('INVALID_INPUT', 'This return has no saved copy for that year.');
  const next = loadFile(snapshotPath(dataDir, copy.snapshotId));
  if (!next || next.taxYear !== year || next.form !== current.form) fail('INVALID_INPUT', 'Cannot verify the saved tax year.');
  return changeReturnYear(dataDir, current, next);
}

