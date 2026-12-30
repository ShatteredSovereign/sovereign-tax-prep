/** Preserve the original deadlines.json array, using a local exclusive writer and atomic replacement. */
import { closeSync, constants, openSync, unlinkSync } from 'node:fs';
import { fail } from '../core/errors.ts';
import { assertContainedPath, ensureSafeDir, readSafeTextOrNull, writeBoundedJsonAtomic } from '../storage/fs-atomic.ts';
import type { DeadlineEngagement } from './board.ts';
import { changeDeadline, type DeadlineAction } from './changes.ts';
import { checkedEngagements } from './records.ts';

const BOARD_FILE = 'deadlines.json';
const LOCK_FILE = '.deadline-board.lock';
const PRIVATE_MODE = 0o600;

function loadBoard(root: string): readonly DeadlineEngagement[] {
  const text = readSafeTextOrNull(assertContainedPath(root, BOARD_FILE));
  if (text === null) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    fail('INVALID_INPUT', 'The deadline file is unreadable. Check it before editing the board.');
  }
  return checkedEngagements(raw);
}

/** A new workspace has no synthetic rows and no automatically created deadline file. */
export function loadDeadlineEngagements(dataDir: string): readonly DeadlineEngagement[] {
  return loadBoard(ensureSafeDir(dataDir));
}

function acquire(lock: string) {
  try {
    return openSync(lock, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), PRIVATE_MODE);
  } catch {
    fail('IO_FAILURE', 'Cannot reserve the board for editing. Check for another writer or a previous interrupted save.');
  }
}

/** Hold the engagement writer lock through one synchronous local change. No promises or nested board writes. */
export function withDeadlineLock<T>(dataDir: string, apply: (root: string) => T): T {
  const root = ensureSafeDir(dataDir);
  const lock = assertContainedPath(root, LOCK_FILE);
  const fd = acquire(lock);
  try {
    return apply(root);
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

function commit(root: string, rows: readonly DeadlineEngagement[]) {
  writeBoundedJsonAtomic(assertContainedPath(root, BOARD_FILE), checkedEngagements(rows));
}

/** Compatibility bulk save for existing callers. UI edits instead compare a single saved revision. */
export function saveDeadlineEngagements(dataDir: string, rows: readonly DeadlineEngagement[]): void {
  withDeadlineLock(dataDir, root => {
    loadBoard(root);
    commit(root, rows);
  });
}

/** Read, validate the revision, update and write inside the same critical section, with no intervening await. */
export function updateDeadline(dataDir: string, body: DeadlineAction, today: string) {
  return withDeadlineLock(dataDir, root => {
    const result = changeDeadline(loadBoard(root), body, today);
    commit(root, result.updated);
    return result;
  });
}
