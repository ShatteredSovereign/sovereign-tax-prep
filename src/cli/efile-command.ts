/**
 * CLI handler for `stax efile generate|validate|ats` (TY 2026 IRS MeF + Louisiana LDR IT-540 / IT-540B).
 * Local XML & ATS package generation/validation only — zero live filing, zero automatic network calls.
 * Manual office-IP default; strictly opt-in detect via --detect-office-ip.
 */
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import { parseMefAcknowledgementXml } from '../mef/acknowledgement.ts';
import { runTy2026AtsHarness, type AtsSuiteFilter } from '../mef/ats-harness.ts';
import { resolveOfficeIp } from '../mef/filing-security.ts';
import {
  generateLouisianaIt540BMef,
  generateLouisianaIt540Mef,
  type LouisianaIt540BEfileInput,
  type LouisianaIt540EfileInput,
} from '../mef/louisiana-efile.ts';
import { inspectMefSubmissionZip } from '../mef/package-zip.ts';
import { IRS_1040_SCHEMA_VERSIONS, type Irs1040SchemaVersion } from '../mef/schema-version.ts';
import {
  generateTy2026Form1040Mef,
  generateTy2026Form4868Mef,
  validateTy2026MefXmlString,
} from '../mef/ty2026-generator.ts';
import type { Ty2026Form1040MefInput, Ty2026Form4868MefInput } from '../mef/ty2026-types.ts';
import {
  assertContainedPath,
  ensureSafeDir,
  readSafeBytesOrNull,
  readSafeTextOrNull,
  writeBytesAtomic,
  writeTextAtomic,
} from '../storage/fs-atomic.ts';
/** Minimal CLI I/O stream interface (avoids circular import with main.ts). */
export interface EfileCliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}
import { getFlagValue } from './return-commands.ts';

const ALLOWED_1040_VERSIONS: ReadonlySet<string> = new Set(IRS_1040_SCHEMA_VERSIONS);
const ALLOWED_SUITES: ReadonlySet<string> = new Set(['all', 'irs', 'la']);

function formatEfileHelp(): string {
  return [
    'Usage: stax efile <generate|validate|ats> [options]',
    '',
    'Subcommands (local XML & ATS packaging/validation only; zero live filing):',
    '  stax efile generate --input <spec.json> [--form 1040|4868|IT-540|IT-540B]',
    '                      [--schema-version 2026v5.0|2026v5.1] [--office-ip <ip>]',
    '                      [--detect-office-ip] [--out <dir>] [--json]',
    '  stax efile validate --input <file.xml|file.zip> [--type submission|zip|ack]',
    '                      [--expected-refund-cents <n>] [--json]',
    '  stax efile ats      [--suite all|irs|la] [--scenario <id>]',
    '                      [--schema-version 2026v5.0|2026v5.1] [--json]',
  ].join('\n');
}

function parseSchemaVersionFlag(argv: readonly string[]): Irs1040SchemaVersion {
  const raw = getFlagValue(argv, '--schema-version') ?? '2026v5.0';
  if (!ALLOWED_1040_VERSIONS.has(raw)) {
    fail('INVALID_INPUT', `Unsupported --schema-version "${raw}". Allowed: 2026v5.0, 2026v5.1.`);
  }
  return raw as Irs1040SchemaVersion;
}

function readRequiredJsonInput(inputPath: string): Record<string, unknown> {
  const raw = readSafeTextOrNull(inputPath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${inputPath}`);
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    fail('INVALID_INPUT', 'E-file JSON input must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

function writeSubmissionArtifacts(
  outDir: string,
  result: {
    readonly submissionId: string;
    readonly manifestXml: string;
    readonly submissionXml: string;
    readonly zipPackage?: { readonly fileName: string; readonly bytes: Uint8Array };
  },
): { readonly manifestPath: string; readonly xmlPath: string; readonly zipPath?: string } {
  const safeRoot = ensureSafeDir(outDir);
  const manifestPath = assertContainedPath(safeRoot, join(safeRoot, `${result.submissionId}-manifest.xml`));
  const xmlPath = assertContainedPath(safeRoot, join(safeRoot, `${result.submissionId}.xml`));
  writeTextAtomic(manifestPath, result.manifestXml);
  writeTextAtomic(xmlPath, result.submissionXml);
  if (!result.zipPackage) return { manifestPath, xmlPath };
  const zipPath = assertContainedPath(safeRoot, join(safeRoot, result.zipPackage.fileName));
  writeBytesAtomic(zipPath, result.zipPackage.bytes);
  return { manifestPath, xmlPath, zipPath };
}

function applyOfficeIpOverride(payload: Record<string, unknown>, officeIp: string): void {
  const sec = payload.filingSecurity as { atSubmissionCreation?: { ipAddress?: string }; atSubmissionFiling?: { ipAddress?: string } } | undefined;
  if (!sec?.atSubmissionCreation) return;
  sec.atSubmissionCreation.ipAddress = officeIp;
  if (sec.atSubmissionFiling) sec.atSubmissionFiling.ipAddress = officeIp;
}

function dispatchGenerate(
  form: string,
  payload: unknown,
  schemaVersion: Irs1040SchemaVersion,
): {
  readonly valid: boolean;
  readonly submissionId: string;
  readonly formType: string;
  readonly version: string;
  readonly manifestXml: string;
  readonly submissionXml: string;
  readonly submissionSha256: string;
  readonly zipPackage?: { readonly fileName: string; readonly entries: readonly string[]; readonly bytes: Uint8Array; readonly sha256: string };
  readonly issues: readonly { readonly severity: string; readonly ruleCode: string; readonly field: string; readonly message: string }[];
} {
  if (form === '1040') {
    const res = generateTy2026Form1040Mef({ ...(payload as Ty2026Form1040MefInput), schemaVersion });
    return { ...res, formType: '1040', version: res.returnVersion };
  }
  if (form === '4868') {
    const res = generateTy2026Form4868Mef(payload as Ty2026Form4868MefInput);
    return { ...res, formType: '4868', version: res.returnVersion };
  }
  if (form === 'IT-540') {
    const res = generateLouisianaIt540Mef(payload as LouisianaIt540EfileInput);
    return { ...res, formType: 'IT-540', version: res.stateSchemaVersionNum };
  }
  if (form === 'IT-540B') {
    const res = generateLouisianaIt540BMef(payload as LouisianaIt540BEfileInput);
    return { ...res, formType: 'IT-540B', version: res.stateSchemaVersionNum };
  }
  fail('INVALID_INPUT', `Unsupported --form "${form}". Expected 1040, 4868, IT-540, or IT-540B.`);
}

function emitGenerateOutput(
  argv: readonly string[],
  io: EfileCliIo,
  result: ReturnType<typeof dispatchGenerate>,
  written?: { readonly manifestPath: string; readonly xmlPath: string; readonly zipPath?: string },
): void {
  const summary = {
    valid: result.valid,
    submissionId: result.submissionId,
    formType: result.formType,
    schemaVersion: result.version,
    submissionSha256: result.submissionSha256,
    zipFileName: result.zipPackage?.fileName,
    zipEntries: result.zipPackage?.entries,
    ...(written ? { files: written } : {}),
    issues: result.issues,
  };
  if (argv.includes('--json')) {
    io.stdout(JSON.stringify(summary, null, 2));
    return;
  }
  const tag = result.valid ? 'VALID' : 'INVALID';
  io.stdout(`[${tag}] ${result.formType} (${result.version}) SubmissionId=${result.submissionId} sha256=${result.submissionSha256.slice(0, 12)}`);
}

async function handleGenerate(argv: readonly string[], io: EfileCliIo): Promise<number> {
  const inputPath = getFlagValue(argv, '--input');
  if (!inputPath) {
    io.stderr('Missing required flag --input <spec.json>.');
    return 1;
  }
  if (argv.includes('--detect-office-ip')) {
    io.stderr('Opt-in --detect-office-ip requires a configured local/external IP detector callback; supply --office-ip <public-ip> for zero-network offline generation.');
    return 1;
  }
  const payload = readRequiredJsonInput(inputPath);
  const manualIpFlag = getFlagValue(argv, '--office-ip');
  if (manualIpFlag) {
    const resolved = await resolveOfficeIp({ mode: 'manual', manualOfficeIp: manualIpFlag });
    applyOfficeIpOverride(payload, resolved.ip);
  }
  const result = dispatchGenerate(getFlagValue(argv, '--form') ?? '1040', payload, parseSchemaVersionFlag(argv));
  const outDir = getFlagValue(argv, '--out');
  const written = result.valid && outDir ? writeSubmissionArtifacts(outDir, result) : undefined;
  emitGenerateOutput(argv, io, result, written);
  return result.valid ? 0 : 1;
}

function handleValidateZip(inputPath: string, asJson: boolean, io: EfileCliIo): number {
  const bytes = readSafeBytesOrNull(inputPath);
  if (bytes === null) fail('INVALID_INPUT', `ZIP file not found: ${inputPath}`);
  const report = inspectMefSubmissionZip(bytes);
  const output = { valid: report.valid, entries: report.entries.map((e) => ({ name: e.name, size: e.size, crcValid: e.crcValid })), errors: report.errors };
  io.stdout(asJson ? JSON.stringify(output, null, 2) : `ZIP ${report.valid ? 'VALID' : 'INVALID'} (${report.entries.length} entries)`);
  return report.valid ? 0 : 1;
}

function handleValidateAck(inputPath: string, argv: readonly string[], asJson: boolean, io: EfileCliIo): number {
  const xml = readSafeTextOrNull(inputPath);
  if (xml === null) fail('INVALID_INPUT', `Acknowledgement XML not found: ${inputPath}`);
  const expectedRefundRaw = getFlagValue(argv, '--expected-refund-cents');
  const expectedRefundCents: Cents | undefined = expectedRefundRaw !== undefined ? Number(expectedRefundRaw) : undefined;
  const acks = parseMefAcknowledgementXml(xml, expectedRefundCents !== undefined ? { expectedRefundCents } : {});
  io.stdout(asJson ? JSON.stringify({ valid: true, acknowledgements: acks }, null, 2) : `Parsed ${acks.length} acknowledgement(s): ${acks.map((a) => `${a.submissionId}=${a.acceptanceStatus}`).join(', ')}`);
  return 0;
}

function handleValidateSubmission(inputPath: string, asJson: boolean, io: EfileCliIo): number {
  const xml = readSafeTextOrNull(inputPath);
  if (xml === null) fail('INVALID_INPUT', `XML file not found: ${inputPath}`);
  const report = validateTy2026MefXmlString(xml);
  io.stdout(asJson ? JSON.stringify(report, null, 2) : `XML ${report.valid ? 'VALID' : 'INVALID'} (${report.issues.length} issue(s))`);
  return report.valid ? 0 : 1;
}

function handleValidate(argv: readonly string[], io: EfileCliIo): number {
  const inputPath = getFlagValue(argv, '--input');
  if (!inputPath) {
    io.stderr('Missing required flag --input <file.xml|file.zip>.');
    return 1;
  }
  const asJson = argv.includes('--json');
  const kind = getFlagValue(argv, '--type') ?? (inputPath.toLowerCase().endsWith('.zip') ? 'zip' : 'submission');
  if (kind === 'zip') return handleValidateZip(inputPath, asJson, io);
  if (kind === 'ack') return handleValidateAck(inputPath, argv, asJson, io);
  if (kind === 'submission') return handleValidateSubmission(inputPath, asJson, io);
  fail('INVALID_INPUT', `Unsupported --type "${kind}". Expected submission, zip, or ack.`);
}

function handleAts(argv: readonly string[], io: EfileCliIo): number {
  const suiteRaw = getFlagValue(argv, '--suite') ?? 'all';
  if (!ALLOWED_SUITES.has(suiteRaw)) {
    fail('INVALID_INPUT', `Unsupported --suite "${suiteRaw}". Allowed: all, irs, la.`);
  }
  const schemaVersion = parseSchemaVersionFlag(argv);
  const scenarioId = getFlagValue(argv, '--scenario');
  const report = runTy2026AtsHarness({
    suite: suiteRaw as AtsSuiteFilter,
    schemaVersion,
    ...(scenarioId ? { scenarioId } : {}),
  });
  if (argv.includes('--json')) {
    io.stdout(JSON.stringify(report, null, 2));
  } else {
    io.stdout(`TY 2026 ATS Harness (${report.suite}, ${report.schemaVersion}): ${report.passed}/${report.total} passed`);
    for (const r of report.results) {
      io.stdout(`  [${r.passed ? 'PASS' : 'FAIL'}] ${r.id} (${r.formType} ${r.schemaVersion}) -> ${r.zipFileName}`);
    }
  }
  return report.allPassed ? 0 : 1;
}

/** Execute `stax efile <generate|validate|ats>` subcommands. */
export async function executeEfileCommand(argv: readonly string[], io: EfileCliIo): Promise<number> {
  const action = argv[1];
  if (!action || action === '--help' || action === '-h' || action === 'help') {
    io.stdout(formatEfileHelp());
    return 0;
  }
  if (action === 'generate') return handleGenerate(argv, io);
  if (action === 'validate') return handleValidate(argv, io);
  if (action === 'ats') return handleAts(argv, io);
  io.stderr(`Unknown efile subcommand: ${action}. Run "stax efile --help" for usage.`);
  return 1;
}
