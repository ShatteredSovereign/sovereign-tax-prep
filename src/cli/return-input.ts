/**
 * Load a Form 1040 input JSON file and optionally overlay a shared entity profile.
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import type { Form1040Input } from '../federal/types.ts';
import { maskEntityProfile, overlayForm1040FromEntityProfile } from '../profile/entity-profile-apply.ts';
import { readEntityProfileFile } from '../profile/read-entity-profile.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getCrossHintForInputPath } from './help-links.ts';

const PROFILE_USAGE = 'Usage: stax profile import <entity-profile.json> [--json]';

function loadInputJson(filePath: string): Form1040Input {
  const hint = getCrossHintForInputPath(filePath);
  if (hint) fail('INVALID_INPUT', hint);
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    fail('INVALID_INPUT', `Input file is not valid JSON: ${filePath}`);
  }
  assertSafeJsonObject(parsed);
  return parsed as Form1040Input;
}

/** Load return JSON and fill blank identity fields from `--entity-profile` when present. */
export function loadReturnInput(filePath: string, entityProfilePath: string | undefined): Form1040Input {
  const loaded = loadInputJson(filePath);
  if (entityProfilePath === undefined) return loaded;
  return overlayForm1040FromEntityProfile(loaded, readEntityProfileFile(entityProfilePath));
}

function isProfileHelp(args: readonly string[]): boolean {
  return args.slice(1).some((arg) => arg === '--help' || arg === '-h');
}

/** Execute `stax profile ...` and return JSON with masked EIN/SSN values. */
export function executeProfileCommand(args: readonly string[]): string {
  if (isProfileHelp(args) || args[1] === undefined) {
    if (args[1] === undefined && !isProfileHelp(args)) fail('INVALID_INPUT', PROFILE_USAGE);
    return PROFILE_USAGE;
  }
  if (args[1] !== 'import') fail('INVALID_INPUT', PROFILE_USAGE);
  const filePath = args[2];
  if (filePath === undefined || filePath.startsWith('-')) fail('INVALID_INPUT', PROFILE_USAGE);
  return JSON.stringify(maskEntityProfile(readEntityProfileFile(filePath)), null, 2);
}
