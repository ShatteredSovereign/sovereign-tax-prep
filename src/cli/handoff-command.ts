/**
 * CLI command for importing & computing a sealed sovereign.tax-handoff.v1 packet.
 */
import { fail } from '../core/errors.ts';
import { computeReturnFromTaxHandoff } from '../handoff/import-tax-handoff.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import { getFlagValue } from './return-commands.ts';

/** Execute import-handoff <handoff.json> [--state LA] [--filing-status single] [--json]. */
export function executeImportHandoffCommand(args: readonly string[]): string {
  const filePath = args[1];
  if (!filePath) fail('INVALID_INPUT', 'Usage: stax import-handoff <handoff.json> [--state LA] [--filing-status single] [--json]');
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Handoff file not found: ${filePath}`);
  const stateCode = getFlagValue(args, '--state');
  const filingStatus = (getFlagValue(args, '--filing-status') ?? 'single') as FilingStatus;
  const bundle = computeReturnFromTaxHandoff(raw, {
    filingStatus,
    ...(stateCode !== undefined ? { stateCode } : {}),
  });
  return JSON.stringify(bundle, null, 2);
}
