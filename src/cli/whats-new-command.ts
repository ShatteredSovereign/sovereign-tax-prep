/**
 * User-initiated check-update changelog delta and dismissible What's New CLI.
 * Reads local CHANGELOG.md and a local state file. Zero network calls.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { changelogDeltaHasNotes, computeChangelogDelta, formatChangelogDelta } from '../support/changelog-delta.ts';
import {
  isVaultPath,
  markVersionSeen,
  readLastSeenVersion,
  shouldShowWhatsNew,
} from '../support/whats-new-state.ts';
import { readLocalChangelogMarkdown } from './changelog-load.ts';
import { PACKAGE_VERSION, detectInstallMode, formatManualUpdateGuidance } from './update-notice.ts';

/** Process I/O subset needed by the What's New and check-update commands. */
export interface WhatsNewIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly argv1?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd?: string;
  readonly homedir?: string;
  readonly changelogMarkdown?: string;
  readonly statePath?: string;
}

const ALLOWED_WHATS_NEW_FLAGS = new Set(['--json', '--all', '--peek']);

/** Resolve the local What's New state path, honoring SOVEREIGN_WHATS_NEW_STATE. */
export function resolveWhatsNewStatePath(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  const override = env['SOVEREIGN_WHATS_NEW_STATE']?.trim();
  if (override !== undefined && override !== '') return override;
  const xdg = env['XDG_CONFIG_HOME']?.trim();
  const base = xdg !== undefined && xdg !== '' ? xdg : join(home, '.config');
  return join(base, 'sovereign-tax-prep', 'whats-new.json');
}

/** Format user-initiated check-update output, including the local changelog delta. */
export function formatCheckUpdateOutput(io: WhatsNewIo, fromVersion?: string): string {
  const statePath = resolveStatePath(io);
  const from = fromVersion ?? readLastSeenVersion(statePath) ?? '0.0.0';
  const delta = computeChangelogDelta(loadMarkdown(io), from, PACKAGE_VERSION);
  return [
    formatManualUpdateGuidance(detectInstallMode(io.argv1 ?? '')),
    '',
    formatChangelogDelta(delta, 'text').trimEnd(),
  ].join('\n');
}

/** Handle `stax check-update`. Never writes What's New state and never phones home. */
export function executeCheckUpdateCommand(args: readonly string[], io: WhatsNewIo): number {
  const fromFlag = readFromFlag(args);
  if (fromFlag === false) {
    io.stderr('Usage: stax check-update [--from <version>]');
    return 1;
  }
  io.stdout(formatCheckUpdateOutput(io, fromFlag));
  return 0;
}

/** Handle `stax whats-new [--all] [--peek] [--json]`. */
export function executeWhatsNewCommand(args: readonly string[], io: WhatsNewIo): number {
  const unknown = args.find((arg) => !ALLOWED_WHATS_NEW_FLAGS.has(arg));
  if (unknown !== undefined) {
    io.stderr(`Unknown option for whats-new: ${unknown}`);
    return 1;
  }
  const flags = { json: args.includes('--json'), all: args.includes('--all'), peek: args.includes('--peek') };
  return emitWhatsNew(flags, io);
}

function emitWhatsNew(
  flags: { readonly json: boolean; readonly all: boolean; readonly peek: boolean },
  io: WhatsNewIo,
): number {
  const statePath = resolveStatePath(io);
  if (isVaultPath(statePath)) {
    io.stderr('Refusing to read or write What\'s New state inside a vault path.');
    return 1;
  }
  const from = flags.all ? '0.0.0' : (readLastSeenVersion(statePath) ?? '0.0.0');
  const delta = computeChangelogDelta(loadMarkdown(io), from, PACKAGE_VERSION);
  const show = flags.all || shouldShowWhatsNew(statePath, PACKAGE_VERSION);
  writeWhatsNewOutput(flags, io, { delta, show });
  if (show && !flags.peek) markVersionSeen(statePath, PACKAGE_VERSION);
  return 0;
}

function writeWhatsNewOutput(
  flags: { readonly json: boolean; readonly all: boolean },
  io: WhatsNewIo,
  view: { readonly delta: ReturnType<typeof computeChangelogDelta>; readonly show: boolean },
): void {
  if (flags.json) {
    io.stdout(JSON.stringify({ show: view.show, version: PACKAGE_VERSION, delta: view.delta }, null, 2));
    return;
  }
  if (!view.show) {
    io.stdout('No unseen release notes.');
    return;
  }
  if (!changelogDeltaHasNotes(view.delta) && !flags.all) {
    io.stdout(`What's New (v${PACKAGE_VERSION})\n\nNo documented changes in this range.`);
    return;
  }
  io.stdout(formatChangelogDelta(view.delta, 'text').trimEnd());
}

function loadMarkdown(io: WhatsNewIo): string {
  return io.changelogMarkdown ?? readLocalChangelogMarkdown(io.argv1, io.cwd ?? '') ?? '';
}

function resolveStatePath(io: WhatsNewIo): string {
  if (io.statePath !== undefined && io.statePath.trim() !== '') return io.statePath;
  return resolveWhatsNewStatePath(io.env ?? {}, io.homedir ?? homedir());
}

function readFromFlag(args: readonly string[]): string | undefined | false {
  const idx = args.indexOf('--from');
  if (idx < 0) return undefined;
  const value = args[idx + 1];
  if (value === undefined || value.startsWith('-')) return false;
  return value;
}
