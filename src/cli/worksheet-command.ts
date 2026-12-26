/**
 * CLI commands for Glass-Box Calculation Worksheets, Governed Overrides,
 * ProSystem-style Override Reports, Zero-PII Override Support Packages, and .xlsx Export.
 */
import { fail } from '../core/errors.ts';
import { formatUsd } from '../core/money.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import type { Form1040Input } from '../federal/types.ts';
import { readJsonFileOrNull, writeBytesAtomic, writeTextAtomic } from '../storage/fs-atomic.ts';
import {
  buildForm1040Worksheets,
  buildOverrideSupportPackage,
  exportWorksheetsToXlsx,
  formatOverrideReportCsv,
  type CalculationWorksheet,
  type GovernedOverride,
  type WorksheetBundle,
} from '../worksheets/index.ts';
interface StdoutIo { readonly stdout: (text: string) => void; }
import { getFlagValue } from './return-commands.ts';

function readForm1040File(filePath: string | undefined): Form1040Input {
  if (!filePath) fail('INVALID_INPUT', 'Missing <input.json> path.');
  const raw = readJsonFileOrNull(filePath);
  if (!raw || typeof raw !== 'object') fail('INVALID_INPUT', `Unable to read JSON file: ${filePath}`);
  assertSafeJsonObject(raw);
  return raw as Form1040Input;
}

function readOverridesFile(filePath: string | undefined): readonly GovernedOverride[] {
  if (!filePath) return [];
  const raw = readJsonFileOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Unable to read overrides JSON file: ${filePath}`);
  assertSafeJsonObject(raw);
  if (!Array.isArray(raw)) fail('INVALID_INPUT', 'Overrides JSON must be an array of GovernedOverride records.');
  return raw as readonly GovernedOverride[];
}

function loadBundle(args: readonly string[]): { readonly input: Form1040Input; readonly bundle: WorksheetBundle } {
  const input = readForm1040File(args[1]);
  const overrides = readOverridesFile(getFlagValue(args, '--overrides'));
  const stateCode = getFlagValue(args, '--state');
  const bundle = buildForm1040Worksheets(input, {
    overrides,
    ...(stateCode ? { stateCode } : {}),
  });
  return { input, bundle };
}

function findWorksheetByFormAndLine(
  bundle: WorksheetBundle,
  formQuery: string,
  lineQuery: string,
): CalculationWorksheet {
  const fq = formQuery.toLowerCase();
  const lq = lineQuery.toLowerCase().replace(/^l/i, '');
  const exact = bundle.worksheetMap.get(`${formQuery}:${lineQuery}`);
  if (exact) return exact;
  const match = bundle.worksheets.find(
    (w) => (w.formName.toLowerCase().includes(fq) || w.worksheetId.toLowerCase().startsWith(`${fq}:`))
      && w.lineNumber.toLowerCase() === lq,
  );
  if (!match) {
    fail('INVALID_INPUT', `No Calculation Worksheet found for form "${formQuery}" line "${lineQuery}".`);
  }
  return match;
}

function formatWorksheetText(ws: CalculationWorksheet): string {
  const lines = [
    `=== ${ws.formName} Line ${ws.lineNumber} — ${ws.lineLabel} ===`,
    `Worksheet ID: ${ws.worksheetId} | Citation: ${ws.ircCitation}`,
    '',
    'Rows:',
    ...ws.rows.map((r) => `  [${r.cellRef}] ${r.label} | Source: ${r.sourceRef.label} | Formula: ${r.formula} | Computed: ${formatUsd(r.computedCents)}`),
    '',
    `Computed Total:     ${formatUsd(ws.computedTotalCents)}`,
    `Governed Override:  ${ws.override ? `${formatUsd(ws.override.valueCents)} (${ws.override.reviewStatus} by ${ws.override.preparer}: ${ws.override.reason})` : 'None'}`,
    `Final Return Total: ${formatUsd(ws.finalReturnTotalCents)}`,
  ];
  return lines.join('\n');
}

/** Execute `stax worksheet <input.json> <form> <line> [--overrides <file>] [--state LA] [--json]`. */
export function executeWorksheetCommand(args: readonly string[], io: StdoutIo): Promise<number> {
  const formQuery = args[2];
  const lineQuery = args[3];
  if (!formQuery || !lineQuery) {
    fail('INVALID_INPUT', 'Usage: stax worksheet <input.json> <form> <line> [--overrides <file.json>] [--state LA] [--json]');
  }
  const { bundle } = loadBundle(args);
  const ws = findWorksheetByFormAndLine(bundle, formQuery, lineQuery);
  io.stdout(args.includes('--json') ? JSON.stringify(ws, null, 2) : formatWorksheetText(ws));
  return Promise.resolve(0);
}

/** Execute `stax overrides <input.json> [--overrides <file>] [--state LA] [--json]`. */
export function executeOverridesCommand(args: readonly string[], io: StdoutIo): Promise<number> {
  const { bundle } = loadBundle(args);
  const report = bundle.overrideReport;
  if (args.includes('--json')) {
    io.stdout(JSON.stringify(report, null, 2));
    return Promise.resolve(0);
  }
  const lines = [
    `Overrides: ${report.activeOverrides} active (${report.pendingPartnerReviewCount} pending partner review, ${report.approvedCount} approved, ${report.revertedCount} reverted)`,
    ...report.entries.map((e) =>
      `  - ${e.formName} L${e.lineNumber}: Computed ${formatUsd(e.computedTotalCents)} -> Override ${formatUsd(e.overrideValueCents)} (Delta ${formatUsd(e.deltaCents)}) [${e.reviewStatus}] by ${e.preparer} (${e.preparerRole}) — ${e.reason}`,
    ),
  ];
  io.stdout(lines.join('\n'));
  return Promise.resolve(0);
}

/** Execute `stax override-report <input.json> [--overrides <file>] [--format json|csv|text] [--out <file>]`. */
export function executeOverrideReportCommand(args: readonly string[], io: StdoutIo): Promise<number> {
  const { bundle } = loadBundle(args);
  const report = bundle.overrideReport;
  const format = (getFlagValue(args, '--format') ?? (args.includes('--json') ? 'json' : 'text')).toLowerCase();
  const outPath = getFlagValue(args, '--out');
  const rendered = format === 'csv'
    ? formatOverrideReportCsv(report)
    : format === 'json'
      ? JSON.stringify(report, null, 2)
      : [
        '=== Partner Override Audit Report ===',
        `Active: ${report.activeOverrides} | Pending Partner Review: ${report.pendingPartnerReviewCount} | Pre-File Diagnostics: ${report.preFileDiagnostics.length}`,
        ...report.entries.map((e) => `  ${e.formName} L${e.lineNumber} | Comp ${formatUsd(e.computedTotalCents)} | Ovr ${formatUsd(e.overrideValueCents)} | Delta ${formatUsd(e.deltaCents)} | ${e.reviewStatus} | ${e.preparer} (${e.preparerRole}) | ${e.reason}`),
      ].join('\n');
  if (outPath) {
    writeTextAtomic(outPath, rendered);
    io.stdout(`Wrote override report (${format}) to ${outPath}`);
  } else {
    io.stdout(rendered);
  }
  return Promise.resolve(0);
}

/** Execute `stax override-support-package <input.json> --overrides <file> [--worksheet <id>] [--json]`. */
export function executeOverrideSupportPackageCommand(args: readonly string[], io: StdoutIo): Promise<number> {
  const { input, bundle } = loadBundle(args);
  const worksheetId = getFlagValue(args, '--worksheet');
  const sensitive = [
    input.taxpayer.firstName,
    input.taxpayer.lastName,
    `${input.taxpayer.firstName} ${input.taxpayer.lastName}`,
    input.taxpayer.ssn,
    ...(input.spouse ? [input.spouse.firstName, input.spouse.lastName, input.spouse.ssn] : []),
  ];
  const pkg = buildOverrideSupportPackage({
    bundle,
    ...(worksheetId ? { worksheetId } : {}),
    extraSensitiveTokens: sensitive,
  });
  io.stdout(args.includes('--json') ? JSON.stringify(pkg, null, 2) : `${pkg.text}\n\nMailto: ${pkg.mailtoUrl}`);
  return Promise.resolve(0);
}

/** Execute `stax export-worksheets <input.json> --out <file.xlsx> [--overrides <file>] [--state LA]`. */
export function executeExportWorksheetsCommand(args: readonly string[], io: StdoutIo): Promise<number> {
  const outPath = getFlagValue(args, '--out');
  if (!outPath) fail('INVALID_INPUT', 'Usage: stax export-worksheets <input.json> --out <file.xlsx> [--overrides <file.json>] [--state LA]');
  const { bundle } = loadBundle(args);
  const bytes = exportWorksheetsToXlsx(bundle);
  writeBytesAtomic(outPath, bytes);
  io.stdout(`Exported ${bundle.worksheets.length} Glass-Box Calculation Worksheets + Override Audit tab to ${outPath} (${bytes.byteLength} bytes)`);
  return Promise.resolve(0);
}
