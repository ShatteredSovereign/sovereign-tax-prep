/**
 * Cross-platform, shell-free local browser launch for the loopback Web UI.
 */
import { spawn } from 'node:child_process';
import { fail } from '../core/errors.ts';

const LOOPBACK_UI_URL = /^http:\/\/(127\.0\.0\.1|\[::1\]):([0-9]{1,5})\/?$/;
const OPEN_TIMEOUT_MS = 15_000;

/** Planned executable + argv for opening a loopback UI URL. */
export interface BrowserOpenPlan {
  readonly file: string;
  readonly args: readonly string[];
}

/** Injectable spawn used by tests so no real browser is launched. */
export type BrowserSpawn = (
  file: string,
  args: readonly string[],
  options: { readonly detached: boolean; readonly stdio: 'ignore'; readonly shell: false; readonly timeout: number },
) => { unref: () => void };

/** Fail closed unless the URL is a loopback http origin produced by the local UI server. */
export function assertSafeUiOpenUrl(url: string): string {
  if (!LOOPBACK_UI_URL.test(url)) {
    fail('INVALID_INPUT', 'Refusing to open a non-loopback Web UI URL');
  }
  return url;
}

/** Build a platform-specific open command that never goes through a shell. */
export function planBrowserOpen(url: string, platform: NodeJS.Platform): BrowserOpenPlan {
  const safe = assertSafeUiOpenUrl(url);
  if (platform === 'darwin') return { file: 'open', args: [safe] };
  if (platform === 'win32') return { file: 'cmd.exe', args: ['/d', '/s', '/c', 'start', '', safe] };
  return { file: 'xdg-open', args: [safe] };
}

function defaultSpawn(
  file: string,
  args: readonly string[],
  options: { readonly detached: boolean; readonly stdio: 'ignore'; readonly shell: false; readonly timeout: number },
): { unref: () => void } {
  return spawn(file, [...args], {
    detached: options.detached,
    stdio: options.stdio,
    shell: false,
    timeout: options.timeout,
  });
}

/** Open the loopback UI in the default browser using spawn semantics (shell: false). */
export function openLocalUiBrowser(
  url: string,
  options: { readonly platform?: NodeJS.Platform; readonly spawnFn?: BrowserSpawn } = {},
): void {
  const plan = planBrowserOpen(url, options.platform ?? process.platform);
  const spawnFn = options.spawnFn ?? defaultSpawn;
  const child = spawnFn(plan.file, plan.args, {
    detached: true,
    stdio: 'ignore',
    shell: false,
    timeout: OPEN_TIMEOUT_MS,
  });
  child.unref();
}
