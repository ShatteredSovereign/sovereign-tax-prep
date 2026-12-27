/**
 * Zero-telemetry CLI update standard:
 * - Offline >90-day build-age hint on interactive TTY stderr ONLY (never CI/pipes/JSON, zero network calls).
 * - Explicit manual check-update command with install-mode detection.
 */
export const PACKAGE_NAME = 'sovereign-tax-prep';
/** Constant `PACKAGE_VERSION`. */
export const PACKAGE_VERSION = '0.2.1';
/** Constant `BUILD_DATE_ISO`. */
export const BUILD_DATE_ISO = '2026-12-25';
/** Constant `REPO_URL`. */
export const REPO_URL = 'https://github.com/ShatteredSovereign/sovereign-tax-prep';
const MS_PER_DAY = 86_400_000;
const BUILD_AGE_HINT_DAYS = 90;

/** Determine whether stderr is an interactive human TTY outside CI. */
export function isInteractiveTty(env: Readonly<Record<string, string | undefined>>, isStderrTty: boolean): boolean {
  if (!isStderrTty) return false;
  if (env['CI'] || env['NO_UPDATE_NOTIFIER']) return false;
  return true;
}

/** Return an offline build-age hint if this build is older than 90 days, otherwise null. */
export function getBuildAgeHint(now: Date = new Date()): string | null {
  const builtAt = Date.parse(BUILD_DATE_ISO);
  if (!Number.isFinite(builtAt)) return null;
  const days = Math.floor((now.getTime() - builtAt) / MS_PER_DAY);
  if (days <= BUILD_AGE_HINT_DAYS) return null;
  return `Note: ${PACKAGE_NAME} v${PACKAGE_VERSION} build is ${days} days old. Run "stax check-update" to check for newer tax packs or releases.`;
}

/** Detect whether the CLI was invoked from a global or local node_modules install. */
export function detectInstallMode(argv1: string): 'global' | 'local' {
  const normalized = argv1.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('/lib/node_modules/') || normalized.includes('/npm/node_modules/')) {
    return 'global';
  }
  return 'local';
}

/** Format explicit opt-in update guidance with zero automatic network calls. */
export function formatManualUpdateGuidance(installMode: 'global' | 'local'): string {
  const cmd = installMode === 'global' ? `npm install -g ${PACKAGE_NAME}@latest` : `npm install ${PACKAGE_NAME}@latest`;
  return [
    `${PACKAGE_NAME} v${PACKAGE_VERSION} (built ${BUILD_DATE_ISO})`,
    `Install mode detected: ${installMode}`,
    'Zero-telemetry mode: no automatic network calls are made.',
    `To upgrade explicitly, run: ${cmd}`,
    `Releases & official signed installers: ${REPO_URL}/releases`,
  ].join('\n');
}
