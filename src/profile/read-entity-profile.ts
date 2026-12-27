/**
 * Symlink-safe, size-bounded filesystem loader for entity-profile.json.
 */
import { join } from 'node:path';
import { fail, TaxPrepError } from '../core/errors.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { MAX_ENTITY_PROFILE_BYTES, type EntityProfile } from './entity-profile-types.ts';
import { parseEntityProfileText, redactTinText } from './entity-profile.ts';

function failSafe(err: unknown): never {
  if (err instanceof TaxPrepError) fail(err.code, redactTinText(err.message));
  fail('INVALID_INPUT', 'entity-profile.json could not be read');
}

/** Read and validate entity-profile.json. Missing, symlink, oversized, and invalid files fail closed. */
export function readEntityProfileFile(filePath: string): EntityProfile {
  if (filePath.trim() === '') fail('INVALID_INPUT', 'entity-profile.json path is required');
  let raw: string | null;
  try {
    raw = readSafeTextOrNull(filePath, MAX_ENTITY_PROFILE_BYTES);
  } catch (err: unknown) {
    failSafe(err);
  }
  if (raw === null) fail('INVALID_INPUT', 'entity-profile.json was not found');
  try {
    return parseEntityProfileText(raw);
  } catch (err: unknown) {
    failSafe(err);
  }
}

/** Prefer an explicit --entity-profile path, otherwise `<dataDir>/entity-profile.json`. */
export function resolveEntityProfilePath(explicitPath: string | undefined, dataDir: string): string {
  if (explicitPath !== undefined && explicitPath.trim() !== '') return explicitPath;
  return join(dataDir, 'entity-profile.json');
}

/** Load a profile when the resolved path exists; return null when the default file is absent. */
export function readEntityProfileIfPresent(explicitPath: string | undefined, dataDir: string): EntityProfile | null {
  const path = resolveEntityProfilePath(explicitPath, dataDir);
  try {
    const raw = readSafeTextOrNull(path, MAX_ENTITY_PROFILE_BYTES);
    if (raw === null) {
      if (explicitPath !== undefined && explicitPath.trim() !== '') {
        fail('INVALID_INPUT', 'entity-profile.json was not found');
      }
      return null;
    }
    return parseEntityProfileText(raw);
  } catch (err: unknown) {
    failSafe(err);
  }
}
