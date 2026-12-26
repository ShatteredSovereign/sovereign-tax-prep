/**
 * CLI: stax deadlines <due|board|review|risk|extension> ...
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import {
  buildDeadlineBoard,
  generateExtensionDraft,
  missingDocumentSummary,
  partnerReviewQueue,
  riskBuckets,
  statutoryDeadline,
  type DeadlineEngagement,
  type DeadlineReturnType,
  type ExtensionDraftInput,
} from '../deadlines/index.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getFlagValue } from './return-commands.ts';

/** CLI output sink. */
export interface DeadlinesCliIo {
  readonly stdout: (text: string) => void;
}

const USAGE = [
  'Usage: stax deadlines <subcommand> [options]',
  '  due --tax-year <yyyy> --return-type <1040|1041|1065|1120|1120S|IT-540|IT-540B>',
  '  board <board.json> --as-of <YYYY-MM-DD>',
  '  review <board.json> --as-of <YYYY-MM-DD> [--partner <id>] [--reviewer <id>]',
  '  risk <board.json> --as-of <YYYY-MM-DD> [--within-days 7]',
  '  extension <input.json>',
].join('\n');

function loadJson(filePath: string | undefined): unknown {
  if (filePath === undefined) fail('INVALID_INPUT', `Missing input file.\n${USAGE}`);
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  const parsed: unknown = JSON.parse(raw);
  assertSafeJsonObject(parsed);
  return parsed;
}

function loadBoard(filePath: string | undefined): readonly DeadlineEngagement[] {
  const parsed = loadJson(filePath);
  const list = Array.isArray(parsed) ? parsed : (parsed as { engagements?: unknown }).engagements;
  if (!Array.isArray(list)) fail('INVALID_INPUT', 'Board JSON must be an array or { "engagements": [...] }');
  return list as DeadlineEngagement[];
}

function requireFlag(args: readonly string[], flag: string): string {
  const v = getFlagValue(args, flag);
  if (v === undefined || v.length === 0) fail('INVALID_INPUT', `Missing required flag: ${flag}`);
  return v;
}

function runDue(args: readonly string[], io: DeadlinesCliIo): number {
  const taxYear = Number(requireFlag(args, '--tax-year'));
  const returnType = requireFlag(args, '--return-type') as DeadlineReturnType;
  io.stdout(JSON.stringify(statutoryDeadline(returnType, taxYear), null, 2));
  return 0;
}

function runReview(args: readonly string[], io: DeadlinesCliIo): number {
  const partner = getFlagValue(args, '--partner');
  const reviewer = getFlagValue(args, '--reviewer');
  const queue = partnerReviewQueue(loadBoard(args[2]), requireFlag(args, '--as-of'), {
    ...(partner !== undefined ? { signingPartnerId: partner } : {}),
    ...(reviewer !== undefined ? { reviewerId: reviewer } : {}),
  });
  io.stdout(JSON.stringify(queue, null, 2));
  return 0;
}

const HANDLERS: ReadonlyMap<string, (args: readonly string[], io: DeadlinesCliIo) => number> = new Map([
  ['due', runDue],
  ['board', (args: readonly string[], io: DeadlinesCliIo) => {
    const asOf = requireFlag(args, '--as-of');
    const board = loadBoard(args[2]);
    io.stdout(JSON.stringify({ rows: buildDeadlineBoard(board, asOf), missingDocuments: missingDocumentSummary(board, asOf) }, null, 2));
    return 0;
  }],
  ['review', runReview],
  ['risk', (args: readonly string[], io: DeadlinesCliIo) => {
    const within = Number(getFlagValue(args, '--within-days') ?? '7');
    io.stdout(JSON.stringify(riskBuckets(loadBoard(args[2]), requireFlag(args, '--as-of'), within), null, 2));
    return 0;
  }],
  ['extension', (args: readonly string[], io: DeadlinesCliIo) => {
    io.stdout(JSON.stringify(generateExtensionDraft(loadJson(args[2]) as ExtensionDraftInput), null, 2));
    return 0;
  }],
]);

/** Execute `stax deadlines`. */
export function executeDeadlinesCommand(args: readonly string[], io: DeadlinesCliIo): number {
  const sub = args[1] ?? '';
  const handler = HANDLERS.get(sub);
  if (!handler) fail('INVALID_INPUT', `Unknown deadlines subcommand: ${sub}\n${USAGE}`);
  return handler(args, io);
}
