/**
 * `stax compliance ...` commands: engagement letters, section 7216 consents, GLBA notices,
 * consent recording/revocation, consent status, and the fail-closed Consent7216Gate.
 */
import { writeFileSync } from 'node:fs';
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import {
  appendGateAudit, assertFormat, evaluateConsent7216Gate, generate7216Consent, generateEngagementLetter,
  generateGlbaPrivacyNotice, listConsentStatus, listProviders, recordEngagementAcceptance, recordSignedConsent,
  revokeConsent, type Consent7216Input, type EngagementLetterInput, type GateRequest, type GeneratedDocument,
  type GlbaNoticeInput, type OutputFormat, type RecordSignedConsentInput,
} from '../compliance/index.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getFlagValue } from './return-commands.ts';

/** CLI output sink. */
export interface ComplianceIo {
  readonly stdout: (text: string) => void;
}

const USAGE = [
  'Usage: stax compliance <subcommand> [options]',
  '  engagement --input <letter.json> [--format markdown|html|text|pdf] [--out <file>]',
  '  consent    --input <consent.json> [--format markdown|html|text|pdf] [--out <file>]',
  '  glba       --input <notice.json> [--format markdown|html|text|pdf] [--out <file>]',
  '  record     --data-dir <dir> --input <signed-consent.json>',
  '  revoke     --data-dir <dir> --input <revocation.json>',
  '  accept-engagement --data-dir <dir> --input <acceptance.json>',
  '  status     --data-dir <dir> --firm <firmId> [--client <clientId>] [--now <iso>]',
  '  gate       --data-dir <dir> --input <gate-request.json>   (exit 3 when denied)',
  '  providers',
].join('\n');

function loadJson(path: string | undefined): unknown {
  if (path === undefined) fail('INVALID_INPUT', 'Missing --input <file.json>');
  const raw = readSafeTextOrNull(path);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${path}`);
  const parsed: unknown = JSON.parse(raw);
  assertSafeJsonObject(parsed);
  return parsed;
}

function emitDocument(doc: GeneratedDocument, args: readonly string[], io: ComplianceIo): number {
  const out = getFlagValue(args, '--out');
  if (out !== undefined) {
    if (doc.content instanceof Uint8Array) writeFileSync(out, doc.content);
    else writeFileSync(out, doc.content, 'utf8');
    io.stdout(JSON.stringify({ documentId: doc.documentId, templateId: doc.templateId, format: doc.format, sha256: doc.canonicalTextSha256, out, warnings: doc.warnings }));
    return 0;
  }
  if (doc.content instanceof Uint8Array) fail('INVALID_INPUT', 'PDF output requires --out <file>');
  io.stdout(doc.content.replace(/\n$/, ''));
  return 0;
}

function formatOf(args: readonly string[]): OutputFormat {
  return assertFormat(getFlagValue(args, '--format') ?? 'markdown');
}

function dataDirOf(args: readonly string[]): string {
  return getFlagValue(args, '--data-dir') ?? './sovereign-tax-data';
}

function runGate(args: readonly string[], io: ComplianceIo): number {
  const dir = dataDirOf(args);
  const req = loadJson(getFlagValue(args, '--input')) as GateRequest;
  const decision = evaluateConsent7216Gate(req, dir);
  appendGateAudit(dir, req, decision);
  io.stdout(JSON.stringify(decision));
  return decision.allowed ? 0 : 3;
}

function runStatus(args: readonly string[], io: ComplianceIo): number {
  const firm = getFlagValue(args, '--firm');
  if (firm === undefined) fail('INVALID_INPUT', 'Missing --firm <firmId>');
  const now = getFlagValue(args, '--now') ?? new Date().toISOString();
  io.stdout(JSON.stringify(listConsentStatus(dataDirOf(args), firm, getFlagValue(args, '--client'), now), null, 2));
  return 0;
}

type SubHandler = (args: readonly string[], io: ComplianceIo) => number;

const SUBCOMMANDS: ReadonlyMap<string, SubHandler> = new Map<string, SubHandler>([
  ['engagement', (a, io) => emitDocument(generateEngagementLetter(loadJson(getFlagValue(a, '--input')) as EngagementLetterInput, formatOf(a)), a, io)],
  ['consent', (a, io) => emitDocument(generate7216Consent(loadJson(getFlagValue(a, '--input')) as Consent7216Input, formatOf(a)), a, io)],
  ['glba', (a, io) => emitDocument(generateGlbaPrivacyNotice(loadJson(getFlagValue(a, '--input')) as GlbaNoticeInput, formatOf(a)), a, io)],
  ['record', (a, io) => {
    const e = recordSignedConsent(dataDirOf(a), loadJson(getFlagValue(a, '--input')) as RecordSignedConsentInput);
    io.stdout(JSON.stringify({ seq: e.seq, consentId: (e.payload as { consentId: string }).consentId, recordSha256: e.recordSha256 }));
    return 0;
  }],
  ['revoke', (a, io) => {
    const e = revokeConsent(dataDirOf(a), loadJson(getFlagValue(a, '--input')) as Parameters<typeof revokeConsent>[1]);
    io.stdout(JSON.stringify({ seq: e.seq, recordSha256: e.recordSha256 }));
    return 0;
  }],
  ['accept-engagement', (a, io) => {
    const e = recordEngagementAcceptance(dataDirOf(a), loadJson(getFlagValue(a, '--input')) as Parameters<typeof recordEngagementAcceptance>[1]);
    io.stdout(JSON.stringify({ seq: e.seq, recordSha256: e.recordSha256, note: 'Engagement acceptance is not section 7216 consent.' }));
    return 0;
  }],
  ['status', runStatus],
  ['gate', runGate],
  ['providers', (_a, io) => { io.stdout(JSON.stringify(listProviders(), null, 2)); return 0; }],
  ['help', (_a, io) => { io.stdout(USAGE); return 0; }],
]);

/** Execute `stax compliance <subcommand>`. */
export function executeComplianceCommand(args: readonly string[], io: ComplianceIo): number {
  const sub = args[1] ?? 'help';
  const handler = SUBCOMMANDS.get(sub);
  if (handler === undefined) {
    io.stdout(USAGE);
    fail('INVALID_INPUT', `Unknown compliance subcommand: ${sub}`);
  }
  return handler(args, io);
}
