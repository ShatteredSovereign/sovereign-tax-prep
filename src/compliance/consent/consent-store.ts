/**
 * Local append-only consent ledger (JSONL + SHA-256 hash chain) under <dataDir>/compliance/.
 * Entries are never edited: revocations are appended. Writes are symlink-safe and path-contained.
 */
import { appendFileSync, closeSync, constants as fsConstants, fstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fail } from '../../core/errors.ts';
import { assertSafeJsonObject } from '../../core/sanitizer.ts';
import { assertContainedPath, assertNotSymlink, ensureSafeDir, readSafeTextOrNull, writeTextAtomic } from '../../storage/fs-atomic.ts';
import {
  LEDGER_GENESIS, canonicalJson, computeEntryHash,
  type Consent7216Record, type ConsentRevocation, type EngagementAcceptance, type LedgerEntry,
} from './consent-record.ts';

function isMissing(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'ENOENT';
}

const LEDGER_FILE = 'consent-ledger.jsonl';
const MAX_LEDGER_BYTES = 67_108_864;
const MAX_LEDGER_ENTRIES = 200_000;

/** Result of loading and verifying the ledger. */
export interface LoadedLedger {
  readonly entries: readonly LedgerEntry[];
  readonly integrityOk: boolean;
  readonly integrityError?: string;
}

/** Resolve the ledger path inside the data directory. */
export function ledgerPath(dataDir: string): string {
  const dir = ensureSafeDir(join(dataDir, 'compliance'));
  return assertContainedPath(dir, join(dir, LEDGER_FILE));
}

function parseLine(line: string): LedgerEntry | undefined {
  try {
    const parsed: unknown = JSON.parse(line);
    assertSafeJsonObject(parsed);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    return parsed as LedgerEntry;
  } catch {
    // intentional-fallback: a malformed or hostile ledger line is reported as an integrity failure by the caller
    return undefined;
  }
}

function verifyChain(entries: readonly LedgerEntry[]): string | undefined {
  let prev = LEDGER_GENESIS;
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i] as LedgerEntry;
    if (e.seq !== i + 1) return `sequence gap at entry ${String(i + 1)}`;
    if (e.prevRecordSha256 !== prev) return `broken chain link at entry ${String(i + 1)}`;
    const expected = computeEntryHash({ seq: e.seq, payload: e.payload, displayedText: e.displayedText, prevRecordSha256: e.prevRecordSha256 });
    if (e.recordSha256 !== expected) return `record hash mismatch at entry ${String(i + 1)}`;
    prev = e.recordSha256;
  }
  return undefined;
}

/** Load the ledger and verify its hash chain. A missing ledger is an empty, valid ledger. */
export function loadLedger(dataDir: string): LoadedLedger {
  const path = ledgerPath(dataDir);
  const raw = readSafeTextOrNull(path, MAX_LEDGER_BYTES);
  return parseLedger(raw ?? '');
}

function parseLedger(raw: string): LoadedLedger {
  const lines = raw.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length > MAX_LEDGER_ENTRIES) return { entries: [], integrityOk: false, integrityError: 'ledger exceeds maximum entry count' };
  const entries: LedgerEntry[] = [];
  for (const line of lines) {
    const e = parseLine(line);
    if (e === undefined) return { entries: [], integrityOk: false, integrityError: 'malformed ledger line' };
    entries.push(e);
  }
  const err = verifyChain(entries);
  return err === undefined ? { entries, integrityOk: true } : { entries, integrityOk: false, integrityError: err };
}

/** Bind a reviewed action to the saved ledger without exposing any other client records. */
export function reviewedHead(ledger: LoadedLedger): string {
  if (!ledger.integrityOk) fail('INVALID_INPUT', 'Consent ledger integrity failure. Review the saved records before continuing.');
  return ledger.entries.at(-1)?.recordSha256 ?? LEDGER_GENESIS;
}

function priorLedger(path: string, entry: LedgerEntry, head: string) {
  const raw = readSafeTextOrNull(path, MAX_LEDGER_BYTES) ?? '';
  const saved = parseLedger(raw);
  if (reviewedHead(saved) !== head || head !== entry.prevRecordSha256 || saved.entries.length + 1 !== entry.seq) {
    fail('INVALID_INPUT', 'The consent ledger changed. Review the saved records again.');
  }
  return raw && !raw.endsWith('\n') ? raw + '\n' : raw;
}

function checkedAppend(path: string, entry: LedgerEntry, head: string) {
  const text = priorLedger(path, entry, head) + canonicalJson(entry) + '\n';
  if (entry.seq > MAX_LEDGER_ENTRIES || Buffer.byteLength(text) > MAX_LEDGER_BYTES) {
    fail('INVALID_INPUT', 'The consent ledger has reached its size limit. The saved records are unchanged.');
  }
  writeTextAtomic(path, text);
}

/** Append a payload to the ledger, refusing to extend a ledger whose chain is already broken. */
export function appendLedgerEntry(
  dataDir: string,
  payload: Consent7216Record | ConsentRevocation | EngagementAcceptance,
  displayedText?: string,
  reviewedVersion?: string,
): LedgerEntry {
  // Verify the tail entry only (O(1) per append, avoiding quadratic ledger rewrites); the gate and
  // status readers verify the full chain on every read and deny on any integrity failure.
  const loaded = loadLedgerTail(dataDir);
  if (!loaded.integrityOk) fail('INVALID_INPUT', `Consent ledger integrity failure: ${loaded.integrityError ?? 'unknown'}`);
  const last = loaded.last;
  const base = {
    seq: loaded.count + 1,
    payload,
    ...(displayedText !== undefined ? { displayedText } : {}),
    prevRecordSha256: last?.recordSha256 ?? LEDGER_GENESIS,
  };
  const entry: LedgerEntry = { ...base, recordSha256: computeEntryHash(base) };
  const path = ledgerPath(dataDir);
  assertNotSymlink(path);
  if (reviewedVersion !== undefined) checkedAppend(path, entry, reviewedVersion);
  else appendFileSync(path, canonicalJson(entry) + '\n', { encoding: 'utf8', mode: 0o600 });
  return entry;
}

const TAIL_READ_BYTES = 4_194_304;

/** Read only the tail of the ledger (bounded) so appends stay O(1) regardless of ledger size. */
function readTail(path: string): { text: string; size: number } | null {
  assertNotSymlink(path);
  let fd: number;
  try {
    fd = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0));
  } catch (err: unknown) {
    if (isMissing(err)) return null;
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) fail('UNSAFE_PATH', `Expected regular file: ${path}`);
    const len = Math.min(st.size, TAIL_READ_BYTES);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, st.size - len);
    const text = buf.toString('utf8');
    // Drop a possibly partial first line when the read started mid-file.
    return { text: len < st.size ? text.slice(text.indexOf('\n') + 1) : text, size: st.size };
  } finally {
    closeSync(fd);
  }
}

interface TailState { readonly count: number; readonly last?: LedgerEntry; readonly integrityOk: boolean; readonly integrityError?: string }

function validTailEntry(last: LedgerEntry | undefined): last is LedgerEntry {
  if (last === undefined || !Number.isInteger(last.seq)) return false;
  return last.seq >= 1 && last.seq <= MAX_LEDGER_ENTRIES;
}

/** Read the ledger and verify only its last entry and sequence count (append path). */
function loadLedgerTail(dataDir: string): TailState {
  const path = ledgerPath(dataDir);
  const tail = readTail(path);
  if (tail === null) return { count: 0, integrityOk: true };
  if (tail.size > MAX_LEDGER_BYTES) return { count: 0, integrityOk: false, integrityError: 'ledger exceeds maximum size' };
  const lines = tail.text.split('\n').filter((l) => l.trim().length > 0);
  const lastLine = lines[lines.length - 1];
  if (lastLine === undefined) return { count: 0, integrityOk: true };
  const last = parseLine(lastLine);
  if (!validTailEntry(last)) return { count: 0, integrityOk: false, integrityError: 'sequence gap at last entry' };
  const expected = computeEntryHash({ seq: last.seq, payload: last.payload, displayedText: last.displayedText, prevRecordSha256: last.prevRecordSha256 });
  if (last.recordSha256 !== expected) return { count: 0, integrityOk: false, integrityError: 'record hash mismatch at last entry' };
  return { count: last.seq, last, integrityOk: true };
}
