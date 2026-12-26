/**
 * CLI Return Pipeline Commands (compute, mef, client-copy, accountant-copy).
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { computeReturnFromTaxHandoff } from '../handoff/import-tax-handoff.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { Form1040Input } from '../federal/types.ts';
import { generateMef1040Xml } from '../mef/generator.ts';
import { generateAccountantCopy, generateClientCopy } from '../reports/copies.ts';
import { getStatePlugin } from '../states/catalog.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getCrossHintForInputPath } from './help-links.ts';
import { PACKAGE_VERSION } from './update-notice.ts';

/** Extract a CLI flag value (e.g. --state LA). */
export function getFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function loadInputJson(filePath: string): Form1040Input {
  const hint = getCrossHintForInputPath(filePath);
  if (hint) fail('INVALID_INPUT', hint);
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  const parsed: unknown = JSON.parse(raw);
  assertSafeJsonObject(parsed);
  return parsed as Form1040Input;
}

function buildMefOutput(input: Form1040Input, federal: ReturnType<typeof computeForm1040>, args: readonly string[]): string {
  return JSON.stringify(
    generateMef1040Xml(input, federal, {
      softwareId: getFlagValue(args, '--software-id') ?? '00000000',
      softwareVersion: PACKAGE_VERSION,
      etin: getFlagValue(args, '--etin') ?? '00000',
      efin: getFlagValue(args, '--efin') ?? input.paidPreparer?.efin ?? '000000',
      mode: 'ATS',
    }),
    null,
    2,
  );
}

/** Execute compute / mef / client-copy / accountant-copy and return JSON output. */
export function executeReturnCommand(cmd: string, args: readonly string[]): string {
  const filePath = args[1];
  if (!filePath) fail('INVALID_INPUT', `Usage: stax ${cmd} <input.json> [--state LA] [--json]`);
  const input = loadInputJson(filePath);
  const federal = computeForm1040(input);
  const stateCode = getFlagValue(args, '--state');
  const state = stateCode
    ? getStatePlugin(stateCode).computeIndividual({ taxYear: input.taxYear, filingStatus: input.filingStatus, federal })
    : undefined;
  if (cmd === 'client-copy') return JSON.stringify(generateClientCopy(federal, state), null, 2);
  if (cmd === 'accountant-copy') return JSON.stringify(generateAccountantCopy(federal, state), null, 2);
  if (cmd === 'mef') return buildMefOutput(input, federal, args);
  return JSON.stringify({ federal, state: state ?? null }, null, 2);
}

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
