/**
 * Multi-version changelog delta aggregator and What's New formatter.
 * Fail-safe: invalid input yields an empty delta and never throws.
 */
import { parseChangelogMarkdown, parseGitHubReleases, type ChangelogRelease } from './changelog-parse.ts';
import { compareSemver, normalizeVersion } from './semver.ts';

/** Aggregated notes between two versions, plus per-release metadata. */
export interface ChangelogDelta {
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly releases: readonly ChangelogRelease[];
  readonly features: readonly string[];
  readonly bugFixes: readonly string[];
  readonly taxLawUpdates: readonly string[];
  readonly changed: readonly string[];
}

/** Output formats supported by {@link formatChangelogDelta}. */
export type ChangelogDeltaFormat = 'text' | 'markdown' | 'json';

const GROUP_TITLES = [
  ['features', 'New Features'],
  ['bugFixes', 'Bug Fixes'],
  ['taxLawUpdates', 'Tax-Law / Statutory Updates'],
  ['changed', 'Changed'],
] as const;

/**
 * Aggregate every release strictly greater than `fromVersion` and less than or
 * equal to `toVersion`. When `toVersion` is the latest released version (or the
 * changelog has no released versions), `[Unreleased]` notes are included so
 * in-progress highlights remain visible while the package version is unchanged.
 * `source` may be Keep a Changelog markdown or GitHub Releases.
 */
export function computeChangelogDelta(source: unknown, fromVersion: unknown, toVersion: unknown): ChangelogDelta {
  const from = typeof fromVersion === 'string' ? fromVersion : '';
  const to = typeof toVersion === 'string' ? toVersion : '';
  const fromNorm = normalizeVersion(from);
  const toNorm = normalizeVersion(to);
  if (fromNorm === null || toNorm === null) return emptyDelta(from, to);
  return buildDelta(from, to, selectDeltaReleases(loadReleases(source), fromNorm, toNorm));
}

/** Return true when a delta contains at least one grouped note. */
export function changelogDeltaHasNotes(delta: ChangelogDelta): boolean {
  return delta.features.length + delta.bugFixes.length + delta.taxLawUpdates.length + delta.changed.length > 0;
}

/** Render a What's New report for `delta`. Unknown formats fall back to text. */
export function formatChangelogDelta(delta: unknown, format: ChangelogDeltaFormat = 'text'): string {
  const safe = asDelta(delta);
  if (format === 'json') return `${JSON.stringify(safe, null, 2)}\n`;
  if (format === 'markdown') return renderReport(safe, true);
  return renderReport(safe, false);
}

function loadReleases(source: unknown): ChangelogRelease[] {
  if (typeof source === 'string') return parseChangelogMarkdown(source);
  if (Array.isArray(source)) return parseGitHubReleases(source);
  return [];
}

function selectDeltaReleases(
  releases: readonly ChangelogRelease[],
  fromNorm: string,
  toNorm: string,
): ChangelogRelease[] {
  const includeUnreleased = shouldIncludeUnreleased(toNorm, latestReleasedVersion(releases));
  const selected = releases.filter((release) => isReleaseInDelta(release, fromNorm, toNorm, includeUnreleased));
  selected.sort(compareDeltaReleases);
  return selected;
}

function latestReleasedVersion(releases: readonly ChangelogRelease[]): string | null {
  let latest: string | null = null;
  for (const release of releases) {
    const version = normalizeVersion(release.version);
    if (version === null) continue;
    if (latest === null || compareSemver(version, latest) > 0) latest = version;
  }
  return latest;
}

function shouldIncludeUnreleased(toNorm: string, latestReleased: string | null): boolean {
  if (latestReleased === null) return true;
  return compareSemver(toNorm, latestReleased) >= 0;
}

function isReleaseInDelta(
  release: ChangelogRelease,
  fromNorm: string,
  toNorm: string,
  includeUnreleased: boolean,
): boolean {
  if (release.version === 'unreleased') return includeUnreleased;
  const version = normalizeVersion(release.version);
  if (version === null) return false;
  return compareSemver(version, fromNorm) > 0 && compareSemver(version, toNorm) <= 0;
}

function compareDeltaReleases(a: ChangelogRelease, b: ChangelogRelease): number {
  if (a.version === 'unreleased') return -1;
  if (b.version === 'unreleased') return 1;
  return compareSemver(b.version, a.version);
}

function buildDelta(from: string, to: string, releases: readonly ChangelogRelease[]): ChangelogDelta {
  return {
    fromVersion: from,
    toVersion: to,
    releases,
    features: flattenGroup(releases, 'features'),
    bugFixes: flattenGroup(releases, 'bugFixes'),
    taxLawUpdates: flattenGroup(releases, 'taxLawUpdates'),
    changed: flattenGroup(releases, 'changed'),
  };
}

function flattenGroup(
  releases: readonly ChangelogRelease[],
  group: 'features' | 'bugFixes' | 'taxLawUpdates' | 'changed',
): string[] {
  const items: string[] = [];
  for (const release of releases) items.push(...release[group]);
  return items;
}

function emptyDelta(fromVersion: string, toVersion: string): ChangelogDelta {
  return { fromVersion, toVersion, releases: [], features: [], bugFixes: [], taxLawUpdates: [], changed: [] };
}

function asDelta(delta: unknown): ChangelogDelta {
  if (typeof delta !== 'object' || delta === null) return emptyDelta('', '');
  const record = delta as Record<string, unknown>;
  return {
    fromVersion: typeof record['fromVersion'] === 'string' ? record['fromVersion'] : '',
    toVersion: typeof record['toVersion'] === 'string' ? record['toVersion'] : '',
    releases: Array.isArray(record['releases']) ? (record['releases'] as ChangelogDelta['releases']) : [],
    features: stringList(record['features']),
    bugFixes: stringList(record['bugFixes']),
    taxLawUpdates: stringList(record['taxLawUpdates']),
    changed: stringList(record['changed']),
  };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function renderReport(delta: ChangelogDelta, markdown: boolean): string {
  const heading = markdown
    ? `## What's New (${displayVersion(delta.fromVersion)} -> ${displayVersion(delta.toVersion)})`
    : `What's New (${displayVersion(delta.fromVersion)} -> ${displayVersion(delta.toVersion)})`;
  const lines = [heading, ''];
  if (!changelogDeltaHasNotes(delta)) {
    lines.push('No documented changes in this range.');
    return `${lines.join('\n')}\n`;
  }
  appendGroups(lines, delta, markdown);
  return `${lines.join('\n')}\n`;
}

function appendGroups(lines: string[], delta: ChangelogDelta, markdown: boolean): void {
  for (const [key, title] of GROUP_TITLES) appendGroup(lines, delta[key], title, markdown);
  if (lines[lines.length - 1] === '') lines.pop();
}

function appendGroup(lines: string[], items: readonly string[], title: string, markdown: boolean): void {
  if (items.length === 0) return;
  lines.push(markdown ? `### ${title}` : title);
  if (markdown) lines.push('');
  for (const item of items) lines.push(`- ${item}`);
  lines.push('');
}

function displayVersion(raw: string): string {
  const normalized = normalizeVersion(raw);
  return normalized === null ? raw : `v${normalized}`;
}
