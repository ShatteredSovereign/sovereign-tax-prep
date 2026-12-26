/**
 * CLI: stax esign <create|sign|verify|revoke|preflight> ...
 * Document bytes are read from disk exactly as stored and hashed as-is.
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import {
  createClientEsignPacket,
  evaluateEfileSignaturePreflight,
  recordClientSignature,
  revokeClientEsignPacket,
  verifyEsignPacket,
  type ClientEsignPacket,
  type CreateClientEsignPacketInput,
  type EfileSignaturePreflightInput,
  type RecordClientSignatureInput,
} from '../esign/packet-api.ts';
import { readSafeBytesOrNull } from '../storage/fs-atomic.ts';
import { getFlagValue } from './return-commands.ts';

/** CLI output sink. */
export interface EsignCliIo {
  readonly stdout: (text: string) => void;
}

const USAGE = [
  'Usage: stax esign <subcommand> [options]',
  '  create <input.json> --document <file>      Create an unsigned client e-signature packet',
  '  sign <packet.json> <signature.json>        Record one client signature',
  '  verify <packet.json> --document <file> [--now <iso>]',
  '  revoke <packet.json> --at <iso> --by <id> --reason <text>',
  '  preflight <input.json> --document <file> [--now <iso>]',
].join('\n');

function readBytes(filePath: string): Uint8Array {
  const bytes = readSafeBytesOrNull(filePath);
  if (bytes === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  return bytes;
}

function loadJson(filePath: string | undefined): unknown {
  if (filePath === undefined) fail('INVALID_INPUT', `Missing input file.\n${USAGE}`);
  const parsed: unknown = JSON.parse(Buffer.from(readBytes(filePath)).toString('utf8'));
  assertSafeJsonObject(parsed);
  return parsed;
}

function requireFlag(args: readonly string[], flag: string): string {
  const v = getFlagValue(args, flag);
  if (v === undefined || v.length === 0) fail('INVALID_INPUT', `Missing required flag: ${flag}`);
  return v;
}

function nowOption(args: readonly string[]): { now?: string } {
  const now = getFlagValue(args, '--now');
  return now !== undefined ? { now } : {};
}

function runCreate(args: readonly string[], io: EsignCliIo): number {
  const input = loadJson(args[2]) as Omit<CreateClientEsignPacketInput, 'documentBytes'>;
  const packet = createClientEsignPacket({ ...input, documentBytes: readBytes(requireFlag(args, '--document')) });
  io.stdout(JSON.stringify(packet, null, 2));
  return 0;
}

function runVerify(args: readonly string[], io: EsignCliIo): number {
  const packet = loadJson(args[2]) as ClientEsignPacket;
  const result = verifyEsignPacket(packet, readBytes(requireFlag(args, '--document')), nowOption(args));
  io.stdout(JSON.stringify(result, null, 2));
  return result.valid ? 0 : 2;
}

function runPreflight(args: readonly string[], io: EsignCliIo): number {
  const input = loadJson(args[2]) as Omit<EfileSignaturePreflightInput, 'currentDocumentBytes'>;
  const result = evaluateEfileSignaturePreflight({
    ...input,
    currentDocumentBytes: readBytes(requireFlag(args, '--document')),
    ...nowOption(args),
  });
  io.stdout(JSON.stringify(result, null, 2));
  return result.ready ? 0 : 2;
}

const HANDLERS: ReadonlyMap<string, (args: readonly string[], io: EsignCliIo) => number> = new Map([
  ['create', runCreate],
  ['sign', (args: readonly string[], io: EsignCliIo) => {
    const packet = loadJson(args[2]) as ClientEsignPacket;
    const sig = loadJson(args[3]) as RecordClientSignatureInput;
    io.stdout(JSON.stringify(recordClientSignature(packet, sig), null, 2));
    return 0;
  }],
  ['verify', runVerify],
  ['revoke', (args: readonly string[], io: EsignCliIo) => {
    const packet = loadJson(args[2]) as ClientEsignPacket;
    const revoked = revokeClientEsignPacket(packet, {
      revokedAt: requireFlag(args, '--at'),
      revokedBy: requireFlag(args, '--by'),
      reason: requireFlag(args, '--reason'),
    });
    io.stdout(JSON.stringify(revoked, null, 2));
    return 0;
  }],
  ['preflight', runPreflight],
]);

/** Execute `stax esign`. */
export function executeEsignCommand(args: readonly string[], io: EsignCliIo): number {
  const handler = HANDLERS.get(args[1] ?? '');
  if (!handler) fail('INVALID_INPUT', `Unknown esign subcommand: ${args[1] ?? ''}\n${USAGE}`);
  return handler(args, io);
}
