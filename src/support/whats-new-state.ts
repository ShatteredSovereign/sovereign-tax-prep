/**
 * Local first-launch What's New state. Reads and writes a caller-supplied
 * state file only. Never phones home and refuses sensitive vault directories.
 */
import { readSafeTextOrNull, writeTextAtomic } from '../storage/fs-atomic.ts';
import { compareSemver, normalizeVersion } from './semver.ts';

/** On-disk What's New state. */
export interface WhatsNewStateFile {
  readonly lastSeenVersion: string;
}

const MAX_STATE_BYTES = 4096;
const VAULT_SEGMENTS = new Set(['vault', 'vaults', '.vault', 'sovereign-vault', '.sovereign-vault']);

/** Return true when any path segment is a refused vault directory name. */
export function isVaultPath(candidatePath: unknown): boolean {
  if (typeof candidatePath !== 'string' || candidatePath.trim() === '') return false;
  return candidatePath.split(/[\\/]/).some((segment) => VAULT_SEGMENTS.has(segment.toLowerCase()));
}

/**
 * Read the last seen version from a local state file.
 * Missing, unreadable, malformed, or vault paths return `null`.
 */
export function readLastSeenVersion(statePath: unknown): string | null {
  const resolved = safeStatePath(statePath);
  if (resolved === null) return null;
  const raw = readStateFile(resolved);
  if (raw === null) return null;
  return parseLastSeenVersion(raw);
}

/** Persist `version` as seen. Returns false when the path is unsafe or the write fails. */
export function markVersionSeen(statePath: unknown, version: unknown): boolean {
  const resolved = safeStatePath(statePath);
  const normalized = normalizeVersion(version);
  if (resolved === null || normalized === null) return false;
  return writeStateFile(resolved, normalized);
}

/**
 * Return true when a dismissible What's New report should be shown for
 * `currentVersion`. First launch (no last-seen version) returns true.
 */
export function shouldShowWhatsNew(statePath: unknown, currentVersion: unknown): boolean {
  const current = normalizeVersion(currentVersion);
  if (current === null) return false;
  if (safeStatePath(statePath) === null) return false;
  const lastSeen = readLastSeenVersion(statePath);
  if (lastSeen === null) return true;
  return compareSemver(current, lastSeen) > 0;
}

function safeStatePath(statePath: unknown): string | null {
  if (typeof statePath !== 'string' || statePath.trim() === '' || statePath.includes('\0')) return null;
  return isVaultPath(statePath) ? null : statePath;
}

function readStateFile(resolved: string): string | null {
  try {
    return readSafeTextOrNull(resolved, MAX_STATE_BYTES);
  } catch {
    // intentional-fallback: missing, oversized, or unreadable state is treated as unseen.
    return null;
  }
}

function parseLastSeenVersion(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as { lastSeenVersion?: unknown };
    return normalizeVersion(parsed.lastSeenVersion);
  } catch {
    // intentional-fallback: malformed state is treated as unseen.
    return null;
  }
}

function writeStateFile(resolved: string, version: string): boolean {
  try {
    writeTextAtomic(resolved, `${JSON.stringify({ lastSeenVersion: version }, null, 2)}\n`);
    return true;
  } catch {
    // intentional-fallback: a failed local write leaves the previous state intact.
    return false;
  }
}
