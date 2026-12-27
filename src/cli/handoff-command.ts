/**
 * CLI command for importing & computing a sealed sovereign.tax-handoff.v1 packet.
 */
import { fail } from '../core/errors.ts';
import {
  buildHandoffWorkspaceDocument,
  computeReturnFromTaxHandoff,
} from '../handoff/handoff-compute.ts';
import { join } from 'node:path';
import { readEntityProfileFile } from '../profile/read-entity-profile.ts';
import { readSafeTextOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import { getFlagValue } from './return-commands.ts';

const IMPORT_HANDOFF_USAGE =
  'Usage: stax import-handoff <handoff.json> [--file <handoff.json>] [--state LA] [--filing-status single] [--form 1040|1120-S|1065|1120] [--entity-profile <path>] [--out <return.json>] [--data-dir <dir>] [--json]';

function resolveHandoffPath(args: readonly string[]): string {
  const flagged = getFlagValue(args, '--file');
  if (flagged !== undefined && flagged.trim() !== '' && !flagged.startsWith('-')) return flagged;
  const positional = args[1];
  if (positional !== undefined && !positional.startsWith('-')) return positional;
  fail('INVALID_INPUT', IMPORT_HANDOFF_USAGE);
}

function optionalFlag(args: readonly string[], flag: string): string | undefined {
  const value = getFlagValue(args, flag);
  if (value === undefined) return undefined;
  if (value.startsWith('-')) fail('INVALID_INPUT', `${flag} requires a value`);
  return value;
}

function writeWorkspaceOutputs(args: readonly string[], document: Record<string, unknown>): void {
  const outPath = optionalFlag(args, '--out');
  if (outPath !== undefined) writeJsonAtomic(outPath, document);
  const dataDir = optionalFlag(args, '--data-dir');
  if (dataDir !== undefined) writeJsonAtomic(join(dataDir, 'imported-return.json'), document);
}

/** Execute import-handoff and return the computed JSON bundle. */
export function executeImportHandoffCommand(args: readonly string[]): string {
  const filePath = resolveHandoffPath(args);
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Handoff file not found: ${filePath}`);
  const stateCode = optionalFlag(args, '--state');
  const filingStatus = (optionalFlag(args, '--filing-status') ?? 'single') as FilingStatus;
  const form = optionalFlag(args, '--form');
  const profilePath = optionalFlag(args, '--entity-profile');
  const bundle = computeReturnFromTaxHandoff(raw, {
    filingStatus,
    ...(stateCode !== undefined ? { stateCode } : {}),
    ...(form !== undefined ? { form } : {}),
    ...(profilePath !== undefined ? { entityProfile: readEntityProfileFile(profilePath) } : {}),
  });
  writeWorkspaceOutputs(args, buildHandoffWorkspaceDocument(bundle));
  return JSON.stringify(bundle, null, 2);
}
