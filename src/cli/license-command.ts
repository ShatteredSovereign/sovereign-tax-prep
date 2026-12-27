/**
 * `stax license status` and `stax license activate <key>`: offline Ed25519, zero phone-home.
 * Status output reports the key fingerprint only and never prints email or the raw key.
 */
import { fail } from '../core/errors.ts';
import { resolveLicensePublicKey } from '../support/license-public-key.ts';
import { readLicenseKeyFile } from '../support/support-info.ts';
import {
  activateLicenseKey,
  getActiveLicenseStatus,
  type ActiveLicenseStatus,
} from '../support/license-store.ts';

const EXIT_TAMPERED = 1;
const DEFAULT_DATA_DIR = './sovereign-tax-data';

/** I/O streams and environment used by the license command. */
export interface LicenseCliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function flagValue(argv: readonly string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  const value = idx >= 0 ? argv[idx + 1] : undefined;
  return value === undefined || value.startsWith('--') ? undefined : value;
}

function licenseDir(argv: readonly string[]): string {
  return flagValue(argv, '--data-dir') ?? DEFAULT_DATA_DIR;
}

function publicKeyOf(argv: readonly string[], env: LicenseCliIo['env']): string | null {
  return resolveLicensePublicKey(flagValue(argv, '--public-key-file'), env?.['SOVEREIGN_LICENSE_PUBLIC_KEY']);
}

function statusText(status: ActiveLicenseStatus): string {
  return [
    `status: ${status.status}`,
    `tier: ${status.tier}`,
    `licenseType: ${status.licenseType}`,
    `entitledThrough: ${status.entitledThrough ?? 'null'}`,
    `snapshotBranch: ${status.snapshotBranch ?? 'null'}`,
    `productSku: ${status.productSku ?? 'null'}`,
    `keyFingerprint: ${status.keyFingerprint ?? 'null'}`,
    `perpetualFallbackGuaranteed: ${String(status.perpetualFallbackGuaranteed)}`,
    `notice: ${status.notice}`,
  ].join('\n');
}

function printStatus(argv: readonly string[], io: LicenseCliIo, status: ActiveLicenseStatus): number {
  io.stdout(argv.includes('--json') ? JSON.stringify(status, null, 2) : statusText(status));
  return status.status === 'tampered' ? EXIT_TAMPERED : 0;
}

function requirePublicKey(argv: readonly string[], env: LicenseCliIo['env']): string {
  const key = publicKeyOf(argv, env);
  if (key === null) fail('INVALID_INPUT', 'Ed25519 license public key is required.');
  return key;
}

function positionalKey(argv: readonly string[]): string | undefined {
  const activateAt = argv.indexOf('activate');
  const candidate = activateAt >= 0 ? argv[activateAt + 1] : undefined;
  if (candidate === undefined || candidate.startsWith('--')) return undefined;
  return candidate;
}

function licenseKeyFromArgs(argv: readonly string[]): string | undefined {
  const positional = positionalKey(argv);
  if (positional !== undefined) return positional;
  const file = flagValue(argv, '--license-file');
  return file === undefined ? undefined : readLicenseKeyFile(file);
}

/** Dispatches `stax license status` and `stax license activate <key>`. */
export function executeLicenseCommand(argv: readonly string[], io: LicenseCliIo): number {
  const action = argv[1] ?? 'status';
  if (action === 'status') {
    return printStatus(argv, io, getActiveLicenseStatus(licenseDir(argv), publicKeyOf(argv, io.env), flagValue(argv, '--as-of')));
  }
  if (action === 'activate') {
    const licenseKey = licenseKeyFromArgs(argv);
    if (licenseKey === undefined || licenseKey.trim() === '') {
      fail('INVALID_INPUT', 'Usage: stax license activate <key> [--license-file <file>]');
    }
    return printStatus(argv, io, activateLicenseKey(licenseDir(argv), licenseKey, requirePublicKey(argv, io.env)));
  }
  fail('INVALID_INPUT', 'Usage: stax license status | stax license activate <key>');
}

export const LICENSE_HELP =
  '  license status [--data-dir <dir>] [--public-key-file <file>] [--json]   Show offline Ed25519 license status (fingerprint only)\n' +
  '  license activate <key> [--data-dir <dir>] [--public-key-file <file>] [--license-file <file>] [--json]  Activate a SOV1 key offline';
