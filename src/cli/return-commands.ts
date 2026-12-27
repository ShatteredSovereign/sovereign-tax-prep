/**
 * CLI Return Pipeline Commands (compute, mef, client-copy, accountant-copy).
 */
import { fail } from '../core/errors.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input } from '../federal/types.ts';
import { generateMef1040Xml } from '../mef/generator.ts';
import { generateAccountantCopy, generateClientCopy } from '../reports/copies.ts';
import { computeOptionalStateReturn } from '../states/payments.ts';
import { executeProfileCommand, loadReturnInput } from './return-input.ts';

export { executeProfileCommand };
import { execute1065Command, execute1120SCommand, isForm1065Request, isForm1120SRequest } from './business-command.ts';
import { PACKAGE_VERSION } from './update-notice.ts';

export { executeCompareCommand } from './compare-command.ts';

const VALUE_FLAGS: ReadonlySet<string> = new Set(['--state', '--software-id', '--etin', '--efin', '--type', '--format', '--entity-profile', '--form']);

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
  if (cmd === 'compute') {
    return 'Usage: stax compute <input.json> [--form 1040|1120-S|1065] [--state LA] [--entity-profile <path>] [--json]';
  }
  if (cmd === '1120-s' || cmd === '1120-S') {
    return 'Usage: stax 1120-s <input.json> [--json]';
  }
  if (cmd === '1065') {
    return 'Usage: stax 1065 <input.json> [--json]';
  }
  return `Usage: stax ${cmd} <input.json> [--state LA] [--entity-profile <path>] [--json]`;
}

function isHelpToken(token: string): boolean {
  return token === '--help' || token === '-h';
}

/** Fail closed on unknown CLI flags. */
export function assertKnownCliFlags(args: readonly string[], allowed: ReadonlySet<string>): void {
  for (let i = 1; i < args.length; i += 1) {
    const token = args[i];
    if (token === undefined || !token.startsWith('-') || isHelpToken(token)) continue;
    if (!allowed.has(token)) fail('INVALID_INPUT', `Unknown flag: ${token}. Run "stax --help" for usage.`);
    if (VALUE_FLAGS.has(token)) i += 1;
  }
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

const RETURN_FLAGS: ReadonlySet<string> = new Set(['--state', '--json', '--entity-profile', '--form']);
const MEF_FLAGS: ReadonlySet<string> = new Set(['--software-id', '--etin', '--efin', '--json']);

function formatReturnOutput(view: {
  readonly cmd: string;
  readonly input: Form1040Input;
  readonly federal: ReturnType<typeof computeForm1040>;
  readonly state: ReturnType<typeof computeOptionalStateReturn>;
  readonly args: readonly string[];
}): string {
  if (view.cmd === 'client-copy') return JSON.stringify(generateClientCopy(view.federal, view.state), null, 2);
  if (view.cmd === 'accountant-copy') return JSON.stringify(generateAccountantCopy(view.federal, view.state), null, 2);
  if (view.cmd === 'mef') return buildMefOutput(view.input, view.federal, view.args);
  return JSON.stringify({ federal: view.federal, state: view.state ?? null }, null, 2);
}

function is1120SCommand(cmd: string, args: readonly string[]): boolean {
  if (cmd === '1120-s' || cmd === '1120-S') return true;
  return cmd === 'compute' && isForm1120SRequest(args);
}

function is1065Command(cmd: string, args: readonly string[]): boolean {
  if (cmd === '1065') return true;
  return cmd === 'compute' && isForm1065Request(args);
}

/** Execute compute / mef / client-copy / accountant-copy and return JSON output. */
export function executeReturnCommand(cmd: string, args: readonly string[]): string {
  if (is1120SCommand(cmd, args)) return execute1120SCommand(args);
  if (is1065Command(cmd, args)) return execute1065Command(args);
  const filePath = args[1];
  if (!filePath || filePath.startsWith('-')) fail('INVALID_INPUT', returnCommandUsage(cmd));
  assertKnownCliFlags(args, cmd === 'mef' ? MEF_FLAGS : RETURN_FLAGS);
  const input = loadReturnInput(filePath, getFlagValue(args, '--entity-profile'));
  const federal = computeForm1040(input);
  const state = computeOptionalStateReturn(input, federal, getFlagValue(args, '--state'));
  return formatReturnOutput({ cmd, input, federal, state, args });
}

/** Exit 1 when MeF generation reports valid: false. */
export function mefCommandExitCode(outputJson: string): number {
  const parsed: unknown = JSON.parse(outputJson);
  if (parsed !== null && typeof parsed === 'object' && 'valid' in parsed && parsed.valid === false) return 1;
  return 0;
}
