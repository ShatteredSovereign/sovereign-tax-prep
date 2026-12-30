/**
 * Symlink-safe, path-contained atomic filesystem helpers (FM-006, FM-008, FM-011, FM-031).
 */
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, resolve, sep } from 'node:path';
import { fail } from '../core/errors.ts';

const DEFAULT_MAX_FILE_BYTES = 10_485_760;
const DIR_MODE_PRIVATE = 0o700;
const FILE_MODE_PRIVATE = 0o600;
const TMP_RANDOM_BYTES = 6;

/** Reject symlinks cross-platform before opening or writing (FM-031). */
export function assertNotSymlink(targetPath: string): void {
  try {
    const st = lstatSync(targetPath);
    if (st.isSymbolicLink()) {
      fail('SYMLINK_REJECTED', `Refusing to access symbolic link: ${targetPath}`);
    }
  } catch (err: unknown) {
    if (isEnoent(err)) return;
    throw err;
  }
}

/** Ensure a resolved path stays strictly inside rootDir (FM-008). */
export function assertContainedPath(rootDir: string, candidatePath: string): string {
  const realRoot = realpathSync(rootDir);
  const resolved = isAbsolute(candidatePath) ? resolve(candidatePath) : resolve(realRoot, candidatePath);
  const prefix = realRoot.endsWith(sep) ? realRoot : `${realRoot}${sep}`;
  if (resolved !== realRoot && !resolved.startsWith(prefix)) {
    fail('UNSAFE_PATH', `Path escapes storage root: ${candidatePath}`);
  }
  assertNotSymlink(resolved);
  return resolved;
}

/** Create directory safely if absent and verify it is not a symlink. */
export function ensureSafeDir(dirPath: string): string {
  const resolved = resolve(dirPath);
  mkdirSync(resolved, { recursive: true, mode: DIR_MODE_PRIVATE });
  assertNotSymlink(resolved);
  return realpathSync(resolved);
}

/** Atomically write UTF-8 text via temp file + fsync + rename (FM-006). */
export function writeTextAtomic(filePath: string, content: string): void {
  const parent = ensureSafeDir(dirname(resolve(filePath)));
  const resolved = assertContainedPath(parent, resolve(parent, basename(filePath)));
  const tmpPath = resolve(parent, `.tmp-${process.pid}-${randomBytes(TMP_RANDOM_BYTES).toString('hex')}`);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW || 0);
  const fd = openSync(tmpPath, flags, FILE_MODE_PRIVATE);
  try {
    writeSync(fd, content, 0, 'utf8');
    fsyncSync(fd);
  } catch (err) {
    closeSync(fd);
    safeUnlink(tmpPath);
    throw err;
  }
  closeSync(fd);
  renameSync(tmpPath, resolved);
}

/** Atomically write binary bytes via temp file + fsync + rename (FM-006, FM-031). */
export function writeBytesAtomic(filePath: string, content: Uint8Array): void {
  const parent = ensureSafeDir(dirname(resolve(filePath)));
  const resolved = assertContainedPath(parent, resolve(parent, basename(filePath)));
  const tmpPath = resolve(parent, `.tmp-${process.pid}-${randomBytes(TMP_RANDOM_BYTES).toString('hex')}`);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW || 0);
  const fd = openSync(tmpPath, flags, FILE_MODE_PRIVATE);
  try {
    writeSync(fd, content, 0, content.byteLength);
    fsyncSync(fd);
  } catch (err) {
    closeSync(fd);
    safeUnlink(tmpPath);
    throw err;
  }
  closeSync(fd);
  renameSync(tmpPath, resolved);
}

/** A live return must still fit the JSON reader after replacing the previous version. */
export function writeBoundedJsonAtomic(filePath: string, data: unknown): void {
  const text = JSON.stringify(data, null, 2) + '\n';
  if (Buffer.byteLength(text) > DEFAULT_MAX_FILE_BYTES) {
    fail('INVALID_INPUT', 'This change would exceed the saved return size limit. The existing return is unchanged.');
  }
  writeTextAtomic(filePath, text);
}

/** Atomically write formatted JSON to disk. */
export function writeJsonAtomic(filePath: string, data: unknown): void {
  writeTextAtomic(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

/** Read a UTF-8 file safely rejecting symlinks and non-regular files (FM-031). */
export function readSafeTextOrNull(filePath: string, maxBytes = DEFAULT_MAX_FILE_BYTES): string | null {
  assertNotSymlink(filePath);
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
  let fd: number;
  try {
    fd = openSync(filePath, flags);
  } catch (err: unknown) {
    if (isEnoent(err)) return null;
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) {
      fail('UNSAFE_PATH', `Expected regular file: ${filePath}`);
    }
    if (st.size > maxBytes) {
      fail('INVALID_INPUT', `File exceeds maxBytes (${maxBytes}): ${filePath}`);
    }
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

/** Read raw file bytes safely, rejecting symlinks, non-regular files, and files over maxBytes (FM-031). */
export function readSafeBytesOrNull(filePath: string, maxBytes = DEFAULT_MAX_FILE_BYTES): Uint8Array | null {
  assertNotSymlink(filePath);
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
  let fd: number;
  try {
    fd = openSync(filePath, flags);
  } catch (err: unknown) {
    if (isEnoent(err)) return null;
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) fail('UNSAFE_PATH', `Expected regular file: ${filePath}`);
    if (st.size > maxBytes) fail('INVALID_INPUT', `File exceeds maxBytes (${maxBytes}): ${filePath}`);
    return new Uint8Array(readFileSync(fd));
  } finally {
    closeSync(fd);
  }
}

/** Read and parse a JSON file safely, returning null if it does not exist. */
export function readJsonFileOrNull(filePath: string): unknown {
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) return null;
  return JSON.parse(raw) as unknown;
}

function isEnoent(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'ENOENT';
}

function safeUnlink(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // intentional-fallback: best-effort cleanup of temporary file after write error
  }
}
