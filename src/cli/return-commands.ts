/**
 * CLI Return Pipeline Commands (compute, mef, client-copy, accountant-copy).
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { generateMef1040Xml } from '../mef/generator.ts';
import { generateAccountantCopy, generateClientCopy } from '../reports/copies.ts';
import { getStatePlugin } from '../states/catalog.ts';
import { resolveStatePayments } from '../states/payments.ts';
import type { StateIndividualResult } from '../states/types.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getCrossHintForInputPath } from './help-links.ts';
import { PACKAGE_VERSION } from './update-notice.ts';

const VALUE_FLAGS: ReadonlySet<string> = new Set(['--state', '--software-id', '--etin', '--efin', '--type', '--format']);

/** Extract a CLI flag value (e.g. --state LA). */
export function getFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

/** True when the argument vector requests command help. */
export function isCliHelpRequest(args: readonly string[]): boolean {
  return args.slice(1).some((a) => a === '--help' || a === '-h');
}

/** Usage string for compute / mef / copy commands. */
export function returnCommandUsage(cmd: string): string {
  if (cmd === 'mef') return 'Usage: stax mef <input.json> --software-id <8d> [--etin <5d>] [--efin <6d>] [--json]';
  return `Usage: stax ${cmd} <input.json> [--state LA] [--json]`;
}

/** Fail closed on unknown CLI flags. */
export function assertKnownCliFlags(args: readonly string[], allowed: ReadonlySet<string>): void {
  for (let i = 1; i < args.length; i += 1) {
    const token = args[i] ?? '';
    if (!token.startsWith('-')) continue;
    if (token === '--help' || token === '-h') continue;
    if (!allowed.has(token)) fail('INVALID_INPUT', `Unknown flag: ${token}. Run "stax --help" for usage.`);
    if (VALUE_FLAGS.has(token)) i += 1;
  }
}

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

/** Compute an optional state return, crediting W-2 Box 17 withholding and estimated payments. */
export function computeOptionalStateReturn(
  input: Form1040Input,
  federal: Form1040Result,
  args: readonly string[],
): StateIndividualResult | undefined {
  const stateCode = getFlagValue(args, '--state');
  if (!stateCode) return undefined;
  const payments = resolveStatePayments(input);
  return getStatePlugin(stateCode).computeIndividual({
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    federal,
    stateWithheldCents: payments.stateWithheldCents,
    stateEstimatedPaymentsCents: payments.stateEstimatedPaymentsCents,
  });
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

const RETURN_FLAGS: ReadonlySet<string> = new Set(['--state', '--json']);
const MEF_FLAGS: ReadonlySet<string> = new Set(['--software-id', '--etin', '--efin', '--json']);

/** Execute compute / mef / client-copy / accountant-copy and return JSON output. */
export function executeReturnCommand(cmd: string, args: readonly string[]): string {
  const filePath = args[1];
  if (!filePath || filePath.startsWith('-')) fail('INVALID_INPUT', returnCommandUsage(cmd));
  assertKnownCliFlags(args, cmd === 'mef' ? MEF_FLAGS : RETURN_FLAGS);
  const input = loadInputJson(filePath);
  const federal = computeForm1040(input);
  const state = computeOptionalStateReturn(input, federal, args);
  if (cmd === 'client-copy') return JSON.stringify(generateClientCopy(federal, state), null, 2);
  if (cmd === 'accountant-copy') return JSON.stringify(generateAccountantCopy(federal, state), null, 2);
  if (cmd === 'mef') return buildMefOutput(input, federal, args);
  return JSON.stringify({ federal, state: state ?? null }, null, 2);
}

/** Exit 1 when MeF generation reports valid: false. */
export function mefCommandExitCode(outputJson: string): number {
  const parsed: unknown = JSON.parse(outputJson);
  if (parsed !== null && typeof parsed === 'object' && 'valid' in parsed && parsed.valid === false) return 1;
  return 0;
}
