/**
 * CLI Delivery Package Commands (client-copy, accountant-copy, government-copy, delivery-package).
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input } from '../federal/types.ts';
import {
  buildAccountantCopyPackage,
  buildClientDeliveryPackage,
  buildGovernmentCopyPackage,
  renderPackageHtml,
  type AnyDeliveryPackage,
  type DeliveryPackageFormat,
  type DeliveryPackageType,
} from '../packages/index.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { computeOptionalStateReturn } from '../states/payments.ts';
import { getCrossHintForInputPath } from './help-links.ts';
import { getFlagValue } from './return-commands.ts';

const VALID_TYPES: ReadonlySet<string> = new Set(['client', 'accountant', 'government']);
const VALID_FORMATS: ReadonlySet<string> = new Set(['json', 'html']);

function resolvePackageType(cmd: string, args: readonly string[]): DeliveryPackageType {
  if (cmd === 'client-copy') return 'client';
  if (cmd === 'accountant-copy') return 'accountant';
  if (cmd === 'government-copy') return 'government';
  const raw = getFlagValue(args, '--type') ?? 'client';
  if (!VALID_TYPES.has(raw)) {
    fail('INVALID_INPUT', `Invalid --type "${raw}". Expected client, accountant, or government.`);
  }
  return raw as DeliveryPackageType;
}

function resolveFormat(args: readonly string[]): DeliveryPackageFormat {
  const raw = getFlagValue(args, '--format') ?? 'json';
  if (!VALID_FORMATS.has(raw)) {
    fail('INVALID_INPUT', `Invalid --format "${raw}". Expected json or html.`);
  }
  return raw as DeliveryPackageFormat;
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

function buildPackageByType(type: DeliveryPackageType, input: Form1040Input, args: readonly string[]): AnyDeliveryPackage {
  const federal = computeForm1040(input);
  const state = computeOptionalStateReturn(input, federal, getFlagValue(args, '--state'));
  const maskTin = !args.includes('--unmask-tin');
  const pkgInput = {
    federal,
    state,
    taxpayerName: `${input.taxpayer.firstName} ${input.taxpayer.lastName}`,
    taxpayerTin: input.taxpayer.ssn,
    maskTin,
  };
  if (type === 'accountant') return buildAccountantCopyPackage(pkgInput);
  if (type === 'government') return buildGovernmentCopyPackage(pkgInput);
  return buildClientDeliveryPackage(pkgInput);
}

/** Execute client-copy, accountant-copy, government-copy, or delivery-package CLI command. */
export function executePackageCommand(cmd: string, args: readonly string[]): string {
  const filePath = args[1];
  if (!filePath || filePath.startsWith('--')) {
    fail('INVALID_INPUT', `Usage: stax ${cmd} <input.json> [--type client|accountant|government] [--state LA] [--format json|html]`);
  }
  const type = resolvePackageType(cmd, args);
  const format = resolveFormat(args);
  const input = loadInputJson(filePath);
  const pkg = buildPackageByType(type, input, args);
  return format === 'html' ? renderPackageHtml(pkg) : JSON.stringify(pkg, null, 2);
}
