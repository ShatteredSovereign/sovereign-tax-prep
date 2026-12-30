/**
 * Dismissible first-launch What's New banner for the local Web UI.
 * Reads local CHANGELOG.md and a data-dir state file. Zero network calls.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changelogDeltaHasNotes, computeChangelogDelta, formatChangelogDelta } from '../support/changelog-delta.ts';
import { findPackageFacts } from '../support/package-facts.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import {
  isVaultPath,
  markVersionSeen,
  readLastSeenVersion,
  shouldShowWhatsNew,
} from '../support/whats-new-state.ts';
import { escapeHtml } from './brand.ts';

const MAX_CHANGELOG_BYTES = 1_048_576;

/** Server-rendered What's New view for the local Web UI. */
export interface WhatsNewView {
  readonly show: boolean;
  readonly version: string;
  readonly text: string;
}

/** Local What's New state path inside the UI data directory. */
export function uiWhatsNewStatePath(dataDir: string): string {
  return join(dataDir, 'whats-new.json');
}

/** Build the first-launch What's New view from local files only. */
export function buildWhatsNewView(dataDir: string): WhatsNewView {
  const facts = findPackageFacts(dirname(fileURLToPath(import.meta.url)));
  const version = facts.version === 'unknown' ? '0.1.0' : facts.version;
  const statePath = uiWhatsNewStatePath(dataDir);
  if (isVaultPath(dataDir) || isVaultPath(statePath) || !shouldShowWhatsNew(statePath, version)) {
    return { show: false, version, text: '' };
  }
  const from = readLastSeenVersion(statePath) ?? '0.0.0';
  const markdown = loadChangelog(facts.root);
  const delta = computeChangelogDelta(markdown, from, version);
  const text = changelogDeltaHasNotes(delta)
    ? formatChangelogDelta(delta, 'text').trimEnd()
    : `What's New (v${version})\n\nNo documented changes in this range.`;
  return { show: true, version, text };
}

/** Persist dismissal of the current What's New version. */
export function dismissWhatsNew(dataDir: string, version: string): boolean {
  const statePath = uiWhatsNewStatePath(dataDir);
  if (isVaultPath(dataDir) || isVaultPath(statePath)) return false;
  return markVersionSeen(statePath, version);
}

/** Render the dismissible What's New banner, or an empty string when hidden. */
export function renderWhatsNewBanner(view: WhatsNewView): string {
  if (!view.show) return '';
  return [
    '<div id="whats-new-banner" class="banner" role="dialog" aria-label="What\'s New" data-cpa-preserve>',
    `<div><strong>What's New (v${escapeHtml(view.version)})</strong>`,
    `<pre class="out" style="margin:8px 0 0;white-space:pre-wrap;">${escapeHtml(view.text)}</pre></div>`,
    '<button id="whats-new-dismiss" class="btn-accent btn-sm" type="button">Dismiss</button>',
    '</div>',
  ].join('');
}

function loadChangelog(root: string | null): string {
  if (root === null) return '';
  return readSafeTextOrNull(join(root, 'CHANGELOG.md'), MAX_CHANGELOG_BYTES) ?? '';
}
