/**
 * Semver helpers for changelog deltas and What's New state.
 * Comparison uses major.minor.patch only; a leading `v` is ignored.
 */

const SEMVER_CORE = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

/** Normalize a version or tag to `major.minor.patch` with an optional pre-release. */
export function normalizeVersion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  return SEMVER_CORE.exec(raw.trim())?.[1] ?? null;
}

/** Compare two semver strings. Returns 1 if a > b, -1 if a < b, otherwise 0. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function parseSemverParts(raw: string): number[] {
  const core = raw.replace(/^v/, '').split('-')[0] ?? '';
  return core.split('.').map((n) => Number.parseInt(n, 10) || 0);
}
