/**
 * Resolves the Ed25519 license verification public key. The public key is not
 * a secret. Resolution never contacts a server.
 */
import { readSmallFile } from './safe-files.ts';

/**
 * Production Ed25519 public key (raw 32-byte base64url) for Infinite Systems LLC
 * SOV1 licenses. Tests and operators override it with `--public-key-file` or
 * `SOVEREIGN_LICENSE_PUBLIC_KEY`.
 */
export const EMBEDDED_LICENSE_PUBLIC_KEY = '_iYZmfKxGXABBr_iJ0CnDiTjaQaJOW7SZn9J50yg6LQ';

const MAX_PUBLIC_KEY_BYTES = 8 * 1024;

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function fromFile(path: string | undefined): string | undefined {
  if (path === undefined) return undefined;
  return nonEmpty(readSmallFile(path, MAX_PUBLIC_KEY_BYTES) ?? undefined);
}

/**
 * Loads the verification public key. `--public-key-file` wins, then the
 * caller-supplied environment value, then the embedded production key.
 */
export function resolveLicensePublicKey(publicKeyFile?: string, envValue?: string): string | null {
  return fromFile(publicKeyFile) ?? nonEmpty(envValue) ?? nonEmpty(EMBEDDED_LICENSE_PUBLIC_KEY) ?? null;
}
