/**
 * Atomic persistence for the live working return (FM-006, FM-014).
 */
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
  const raw = readJsonFileOrNull(workspacePath(dataDir));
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

/** True when a live working return is on disk. */
export function hasLiveReturnWorkspace(dataDir: string): boolean {
  const loaded = loadReturnWorkspace(dataDir);
  return loaded !== null && loaded.live;
}
