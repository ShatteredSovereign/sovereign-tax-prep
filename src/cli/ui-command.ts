/**
 * Hardened `stax ui` launcher: loopback bind, port, optional browser open.
 */
import { fail } from '../core/errors.ts';
import { resolveLicensePublicKey } from '../support/license-public-key.ts';
import { startLocalUiServer, type StartedUiServer } from '../ui/server.ts';
import { getFlagValue } from './return-commands.ts';
import { openLocalUiBrowser } from './browser-open.ts';

export { executeLicenseCommand, LICENSE_HELP } from './license-command.ts';

const DEFAULT_UI_PORT = 4173;

/** CLI I/O used by the UI launcher. */
export interface UiCommandIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_UI_PORT;
  if (!/^[0-9]+$/.test(raw)) fail('INVALID_INPUT', `Port must be an integer; received ${raw}`);
  return Number(raw);
}

function wantsOpen(args: readonly string[]): boolean {
  if (args.includes('--open') && args.includes('--no-open')) {
    fail('INVALID_INPUT', 'Use either --open or --no-open, not both');
  }
  return args.includes('--open');
}

function flagOrDefault(args: readonly string[], flag: string, fallback: string): string {
  const value = getFlagValue(args, flag);
  if (value === undefined) return fallback;
  if (value.startsWith('-')) fail('INVALID_INPUT', `${flag} requires a value`);
  return value;
}

function readEntityProfileFlag(args: readonly string[]): string | undefined {
  const entityProfilePath = getFlagValue(args, '--entity-profile');
  if (entityProfilePath !== undefined && entityProfilePath.startsWith('-')) {
    fail('INVALID_INPUT', '--entity-profile requires a path');
  }
  return entityProfilePath;
}

function attachUiShutdown(started: StartedUiServer): void {
  const onStop = (): void => { void started.close(); };
  process.once('SIGINT', onStop);
  process.once('SIGTERM', onStop);
  started.server.once('close', () => {
    process.off('SIGINT', onStop);
    process.off('SIGTERM', onStop);
  });
}

function maybeOpenBrowser(started: StartedUiServer, openBrowser: boolean, io: UiCommandIo): void {
  if (!openBrowser) return;
  try {
    openLocalUiBrowser(started.url);
  } catch (err: unknown) {
    io.stderr(err instanceof Error ? err.message : 'Unable to open the local Web UI');
  }
}

/** Start the local Web UI from CLI flags and return the running server handle. */
export async function launchUiFromCli(args: readonly string[], io: UiCommandIo): Promise<StartedUiServer> {
  const dir = flagOrDefault(args, '--data-dir', './sovereign-tax-data');
  const port = parsePort(getFlagValue(args, '--port'));
  const host = flagOrDefault(args, '--host', '127.0.0.1');
  const entityProfilePath = readEntityProfileFlag(args);
  const openBrowser = wantsOpen(args);
  const publicKeyFile = getFlagValue(args, '--public-key-file');
  const started = await startLocalUiServer({
    dataDir: dir,
    port,
    host,
    licensePublicKey: resolveLicensePublicKey(publicKeyFile, io.env?.['SOVEREIGN_LICENSE_PUBLIC_KEY']),
    ...(entityProfilePath !== undefined ? { entityProfilePath } : {}),
  });
  attachUiShutdown(started);
  io.stdout(`Sovereign Tax Prep Web UI listening at ${started.url}`);
  maybeOpenBrowser(started, openBrowser, io);
  return started;
}

/** Start the local Web UI from CLI flags. Loopback-only bind; browser open is opt-in via --open. */
export async function executeUiCommand(args: readonly string[], io: UiCommandIo): Promise<number> {
  await launchUiFromCli(args, io);
  return 0;
}
