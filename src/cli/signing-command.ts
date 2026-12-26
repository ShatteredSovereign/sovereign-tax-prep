/**
 * CLI commands for Preparer Cryptographic Sign-Off, LA IT-540B, and IRS MeF Envelope scaffolding.
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { buildMefEnvelopeXml, type MefEnvelopeInput } from '../mef/envelope.ts';
import {
  appendSignOffRecord,
  generatePreparerKeyfile,
  loadPreparerKeyfile,
  loadSignOffLedger,
  registerPreparerKey,
  rotateLedgerPreparerKey,
  rotatePreparerKey,
  savePreparerKeyfile,
  saveSignOffLedger,
  verifyMilestoneSignOff,
  verifySignOffChain,
  type MilestoneType,
} from '../signing/index.ts';
import { computeLaIt540B, type LaIt540BInput } from '../states/la-it540b.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getFlagValue } from './return-commands.ts';

/** CLI output sink for signing commands. */
export interface SigningCliIo {
  readonly stdout: (text: string) => void;
}

const SIGN_USAGE = [
  'Usage: stax sign <subcommand> [options]',
  '  keygen --out <key.json> --preparer-id <id> --name <name> --passphrase <pass> [--ptin <P...|last4>] [--ledger <ledger.json>]',
  '  rotate --previous-key-id <id> --out <key.json> --preparer-id <id> --name <name> --passphrase <pass> [--ledger <ledger.json>]',
  '  record --keyfile <key.json> --ledger <ledger.json> --milestone <type> --target-sha256 <hex> --passphrase <pass>',
  '  verify --ledger <ledger.json> [--milestone <type> --target-sha256 <hex>]',
].join('\n');

function requireFlag(args: readonly string[], flag: string): string {
  const val = getFlagValue(args, flag);
  if (val === undefined || val.length === 0) fail('INVALID_INPUT', `Missing required flag: ${flag}`);
  return val;
}

function loadJsonFile(filePath: string): unknown {
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  const parsed: unknown = JSON.parse(raw);
  assertSafeJsonObject(parsed);
  return parsed;
}

function runKeygen(args: readonly string[], io: SigningCliIo): number {
  const out = requireFlag(args, '--out');
  const preparerId = requireFlag(args, '--preparer-id');
  const preparerName = requireFlag(args, '--name');
  const passphrase = requireFlag(args, '--passphrase');
  const ptinOrLast4 = getFlagValue(args, '--ptin');
  const { keyfile, summary } = generatePreparerKeyfile({
    preparerId,
    preparerName,
    passphrase,
    ...(ptinOrLast4 !== undefined ? { ptinOrLast4 } : {}),
  });
  savePreparerKeyfile(out, keyfile);
  const ledgerPath = getFlagValue(args, '--ledger');
  if (ledgerPath !== undefined) {
    const updated = registerPreparerKey(loadSignOffLedger(ledgerPath), summary);
    saveSignOffLedger(ledgerPath, updated);
  }
  io.stdout(JSON.stringify({ out, summary }, null, 2));
  return 0;
}

function runRotate(args: readonly string[], io: SigningCliIo): number {
  const out = requireFlag(args, '--out');
  const previousKeyId = requireFlag(args, '--previous-key-id');
  const preparerId = requireFlag(args, '--preparer-id');
  const preparerName = requireFlag(args, '--name');
  const newPassphrase = requireFlag(args, '--passphrase');
  const prevPath = getFlagValue(args, '--previous-keyfile');
  const prevPass = getFlagValue(args, '--previous-passphrase');
  const ptinOrLast4 = getFlagValue(args, '--ptin');
  const { keyfile, summary } = rotatePreparerKey({
    previousKeyId,
    preparerId,
    preparerName,
    newPassphrase,
    ...(ptinOrLast4 !== undefined ? { ptinOrLast4 } : {}),
    ...(prevPath !== undefined ? { previousKeyfile: loadPreparerKeyfile(prevPath) } : {}),
    ...(prevPass !== undefined ? { previousPassphrase: prevPass } : {}),
  });
  savePreparerKeyfile(out, keyfile);
  const ledgerPath = getFlagValue(args, '--ledger');
  if (ledgerPath !== undefined) {
    const updated = rotateLedgerPreparerKey(loadSignOffLedger(ledgerPath), { newKey: summary });
    saveSignOffLedger(ledgerPath, updated);
  }
  io.stdout(JSON.stringify({ out, summary }, null, 2));
  return 0;
}

function runRecord(args: readonly string[], io: SigningCliIo): number {
  const keyfilePath = requireFlag(args, '--keyfile');
  const ledgerPath = requireFlag(args, '--ledger');
  const milestoneType = requireFlag(args, '--milestone') as MilestoneType;
  const targetSha256 = requireFlag(args, '--target-sha256');
  const passphrase = requireFlag(args, '--passphrase');
  const clientUuid = getFlagValue(args, '--client-uuid');
  const clientNumber = getFlagValue(args, '--client-number');
  const period = getFlagValue(args, '--period');
  const note = getFlagValue(args, '--note');
  const keyfile = loadPreparerKeyfile(keyfilePath);
  const ledger = loadSignOffLedger(ledgerPath);
  const { ledger: next, record } = appendSignOffRecord(ledger, {
    keyfile,
    passphrase,
    milestoneType,
    targetSha256,
    ...(clientUuid !== undefined ? { clientUuid } : {}),
    ...(clientNumber !== undefined ? { clientNumber } : {}),
    ...(period !== undefined ? { period } : {}),
    ...(note !== undefined ? { note } : {}),
  });
  saveSignOffLedger(ledgerPath, next);
  io.stdout(JSON.stringify(record, null, 2));
  return 0;
}

function runVerify(args: readonly string[], io: SigningCliIo): number {
  const ledgerPath = requireFlag(args, '--ledger');
  const ledger = loadSignOffLedger(ledgerPath);
  const milestone = getFlagValue(args, '--milestone') as MilestoneType | undefined;
  const targetSha256 = getFlagValue(args, '--target-sha256');
  if (milestone !== undefined && targetSha256 !== undefined) {
    const res = verifyMilestoneSignOff(ledger, { milestoneType: milestone, targetSha256 });
    io.stdout(JSON.stringify(res, null, 2));
    return res.verified ? 0 : 3;
  }
  const res = verifySignOffChain(ledger);
  io.stdout(JSON.stringify(res, null, 2));
  return res.valid ? 0 : 3;
}

const SIGN_SUBCOMMANDS: ReadonlyMap<string, (args: readonly string[], io: SigningCliIo) => number> = new Map([
  ['keygen', runKeygen],
  ['rotate', runRotate],
  ['record', runRecord],
  ['verify', runVerify],
]);

/** Execute stax sign <subcommand>. */
export function executeSignCommand(args: readonly string[], io: SigningCliIo): number {
  const sub = args[1];
  if (sub === undefined || sub === '--help' || sub === '-h') {
    io.stdout(SIGN_USAGE);
    return 0;
  }
  const handler = SIGN_SUBCOMMANDS.get(sub);
  if (handler === undefined) fail('INVALID_INPUT', `Unknown sign subcommand: ${sub}\n${SIGN_USAGE}`);
  return handler(args, io);
}

/** Execute stax it540b <input.json>. */
export function executeIt540BCommand(args: readonly string[]): string {
  const filePath = args[1];
  if (filePath === undefined) fail('INVALID_INPUT', 'Usage: stax it540b <input.json> [--json]');
  const parsed = loadJsonFile(filePath) as LaIt540BInput;
  return JSON.stringify(computeLaIt540B(parsed), null, 2);
}

/** Execute stax mef-envelope <input.json> [--ledger <ledger.json>]. */
export function executeMefEnvelopeCommand(args: readonly string[]): string {
  const filePath = args[1];
  if (filePath === undefined) fail('INVALID_INPUT', 'Usage: stax mef-envelope <input.json> [--ledger <ledger.json>] [--json]');
  const rawInput = loadJsonFile(filePath) as MefEnvelopeInput;
  const ledgerPath = getFlagValue(args, '--ledger');
  const officeIpOverride = getFlagValue(args, '--office-ip');
  const input: MefEnvelopeInput = {
    ...rawInput,
    ...(officeIpOverride !== undefined ? { manualOfficeIp: officeIpOverride } : {}),
    ...(ledgerPath !== undefined && rawInput.signOff !== undefined
      ? { signOff: { ...rawInput.signOff, ledger: loadSignOffLedger(ledgerPath) } }
      : {}),
  };
  return JSON.stringify(buildMefEnvelopeXml(input), null, 2);
}
