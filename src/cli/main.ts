/**
 * Standalone CLI (stax / sovereign-tax-prep).
 */
import { checkTermsStatus, recordTermsAcceptance } from '../compliance/terms.ts';
import { TaxPrepError } from '../core/errors.ts';
import { TAX_PREP_MODULE_MANIFEST } from '../module/contract.ts';
import { listAllStates, listImplementedStateCodes } from '../states/catalog.ts';
import { listFederalTaxPacks } from '../tax-packs/registry.ts';
import { formatInteractiveHelpFooter } from './help-links.ts';
import {
  executeComplianceCommand,
  executeDeadlinesCommand,
  executeEfileCommand,
  executeEstimatesCommand,
  executePlanCommand,
  executeEsignCommand,
  executeImportHandoffCommand,
  executeIt540BCommand,
  executeMefEnvelopeCommand,
  executePackageCommand,
  executeReturnCommand,
  isCliHelpRequest,
  mefCommandExitCode,
  returnCommandUsage,
  executeExportWorksheetsCommand,
  executeOverrideReportCommand,
  executeOverrideSupportPackageCommand,
  executeOverridesCommand,
  executeSignCommand,
  executeWorksheetCommand,
  executeProfileCommand,
  executeCompareCommand,
  getFlagValue,
} from './subcommands.ts';
import { executeLicenseCommand, executeUiCommand, LICENSE_HELP } from './ui-command.ts';
import {
  PACKAGE_NAME,
  PACKAGE_VERSION,
  REPO_URL,
  executeCheckUpdateCommand,
  executeWhatsNewCommand,
  getBuildAgeHint,
} from './update-commands.ts';
import { BILLING_HELP, renderBillingCommand, renderSupportInfoCommand, SUPPORT_INFO_HELP } from './support-info-cli.ts';

/** Standard CLI I/O streams and TTY interactivity flag. */
export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly interactive?: boolean;
  readonly argv1?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd?: string;
}

function defaultIo(): CliIo {
  return {
    stdout: (t) => { process.stdout.write(`${t}\n`); },
    stderr: (t) => { process.stderr.write(`${t}\n`); },
    interactive: false,
    argv1: '',
  };
}

function renderHelp(interactive: boolean): string {
  return [
    `${PACKAGE_NAME} (stax) v${PACKAGE_VERSION}`,
    'Standalone & bolted-in US federal (1040/1120-S/1065/1120) & 50-state tax prep CLI.',
    '',
    'Commands:',
    '  compute <input.json> [--form 1040|1120-S|1065] [--state LA] [--entity-profile <path>] [--json]  Compute Form 1040 (+ optional state), Form 1120-S, or Form 1065',
    '  1120-s <input.json> [--json]                 Compute Form 1120-S + Shareholder Schedule K-1s',
    '  1065 <input.json> [--json]                   Compute Form 1065 + Partner Schedule K-1s',
    '  compare <prior.json> <current.json> [--json] Compare two computed returns line-by-line',
    '  worksheet <input.json> <form> <line>         Inspect Glass-Box Calculation Worksheet',
    '  overrides <input.json> [--overrides <f>]     List governed overrides & partner review status',
    '  override-report <input.json> [--format csv]  Generate ProSystem-style Override Report',
    '  override-support-package <input.json>        Build zero-PII override support package + mailto',
    '  export-worksheets <input.json> --out <xlsx>  Export live-formula .xlsx Calculation Workbook',
    '  it540b <input.json> [--json]                 Compute Louisiana Form IT-540B (Nonresident/Part-Year)',
    '  import-handoff <file> [--file <handoff.json>] [--state LA] [--form 1040|1120-S|1065|1120] [--entity-profile <path>] [--out <return.json>] [--data-dir <dir>] [--json]  Verify & compute from sovereign.tax-handoff.v1',
    '  profile import <entity-profile.json>         Validate sovereign.entity-profile.v1 (EIN masked)',
    '  mef <input.json> --software-id <8d> [--json] Generate & validate IRS MeF XML',
    '  mef-envelope <input.json> [--office-ip <ip>] Build deterministic IRS MeF XML envelope (ty2026)',
    '  efile <generate|validate|ats> [options]      TY 2026 IRS MeF (1040/4868) + LA IT-540/IT-540B XML & ATS',
    '  sign <sub> ...                               Portable Ed25519 preparer keygen/rotate/record/verify',
    '  client-copy <input.json> [--state LA] [--format json|html]      Generate Client Delivery Package',
    '  accountant-copy <input.json> [--state LA] [--format json|html]  Generate Accountant Permanent File Copy',
    '  government-copy <input.json> [--state LA] [--format json|html]  Generate clean Government Paper-Filing Copy',
    '  delivery-package <input.json> --type client|accountant|government [--state LA] [--format json|html]',
    '  states [--json]                              List all 50 states + DC (Waves 1-3)',
    '  packs [--json]                               List federal tax packs (2024/2025/2026)',
    '  manifest [--json]                            Print sovereign.module.v1 manifest',
    '  terms --data-dir <dir> [--accept Name]       Check or record Terms clickwrap',
    '  deadlines <sub> ...                           Busy-season deadline board, review queue, risk buckets, extensions',
    '  estimates <input.json>                        Quarterly estimated tax safe-harbor, 2210 AI & mid-year true-up',
    '  plan <scenarios|exit|roth|entity|flow-through> <in.json>  Multi-scenario What-If, K-1 flow-through & advisory (+ HTML)',
    '  esign <sub> ...                                Zero-SaaS client e-signature packets (8879, engagement letters)',
    '  compliance <sub> ...                         Engagement letters, 7216 consents, GLBA, consent gate',
    '  ui --data-dir <dir> [--port 4173] [--host 127.0.0.1] [--entity-profile <path>] [--open|--no-open]  Start loopback-only Flagship Web UI',
    LICENSE_HELP,
    '  check-update [--from <version>]              Show zero-telemetry update guide + local changelog delta',
    '  whats-new [--all] [--peek] [--json]          Show dismissible local What\'s New notes',
    '  feedback                                     Print feedback & bug report link',
    SUPPORT_INFO_HELP,
    BILLING_HELP,
    formatInteractiveHelpFooter(interactive),
  ].join('\n');
}

type CmdHandler = (args: readonly string[], io: CliIo) => Promise<number>;

const COMMANDS: ReadonlyMap<string, CmdHandler> = new Map<string, CmdHandler>([
  ['--version', (_a, io) => { io.stdout(PACKAGE_VERSION); return Promise.resolve(0); }],
  ['-v', (_a, io) => { io.stdout(PACKAGE_VERSION); return Promise.resolve(0); }],
  ['--help', (_a, io) => { io.stdout(renderHelp(Boolean(io.interactive))); return Promise.resolve(0); }],
  ['-h', (_a, io) => { io.stdout(renderHelp(Boolean(io.interactive))); return Promise.resolve(0); }],
  ['help', (_a, io) => { io.stdout(renderHelp(Boolean(io.interactive))); return Promise.resolve(0); }],
  ['states', (_a, io) => {
    io.stdout(JSON.stringify({ implementedWave1: listImplementedStateCodes(), totalJurisdictions: listAllStates().length, catalog: listAllStates() }, null, 2));
    return Promise.resolve(0);
  }],
  ['packs', (_a, io) => { io.stdout(JSON.stringify(listFederalTaxPacks(), null, 2)); return Promise.resolve(0); }],
  ['manifest', (_a, io) => { io.stdout(JSON.stringify(TAX_PREP_MODULE_MANIFEST, null, 2)); return Promise.resolve(0); }],
  ['check-update', (args, io) => Promise.resolve(executeCheckUpdateCommand(args.slice(1), cliWhatsNewIo(io)))],
  ['whats-new', (args, io) => Promise.resolve(executeWhatsNewCommand(args.slice(1), cliWhatsNewIo(io)))],
  ['feedback', (_a, io) => { io.stdout(`Report bugs or share feedback: ${REPO_URL}/issues/new`); return Promise.resolve(0); }],
  ['support-info', (argv, io) => { io.stdout(renderSupportInfoCommand(argv.slice(1), { taxPackVersion: '2026.1' })); return Promise.resolve(0); }],
  ['--support-info', (argv, io) => { io.stdout(renderSupportInfoCommand(argv.slice(1), { taxPackVersion: '2026.1' })); return Promise.resolve(0); }],
  ['billing', (argv, io) => { io.stdout(renderBillingCommand(argv.slice(1), { appSlug: 'tax-prep', taxPackVersion: '2026.1' })); return Promise.resolve(0); }],
  ['--billing', (argv, io) => { io.stdout(renderBillingCommand(argv.slice(1), { appSlug: 'tax-prep', taxPackVersion: '2026.1' })); return Promise.resolve(0); }],
  ['terms', (args, io) => {
    const dir = getFlagValue(args, '--data-dir') ?? '.';
    const acceptName = getFlagValue(args, '--accept');
    const out = acceptName ? recordTermsAcceptance(dir, { acceptedBy: acceptName, accepted: true }) : checkTermsStatus(dir);
    io.stdout(JSON.stringify(out, null, 2));
    return Promise.resolve(0);
  }],
  ['deadlines', (args, io) => Promise.resolve(executeDeadlinesCommand(args, io))],
  ['estimates', (args, io) => Promise.resolve(executeEstimatesCommand(args, io))],
  ['plan', (args, io) => Promise.resolve(executePlanCommand(args, io))],
  ['esign', (args, io) => Promise.resolve(executeEsignCommand(args, io))],
  ['compliance', (args, io) => Promise.resolve(executeComplianceCommand(args, io))],
  ['sign', (args, io) => Promise.resolve(executeSignCommand(args, io))],
  ['it540b', (args, io) => { io.stdout(executeIt540BCommand(args)); return Promise.resolve(0); }],
  ['mef-envelope', (args, io) => { io.stdout(executeMefEnvelopeCommand(args)); return Promise.resolve(0); }],
  ['efile', executeEfileCommand],
  ['compute', (args, io) => {
    if (isCliHelpRequest(args)) { io.stdout(returnCommandUsage('compute')); return Promise.resolve(0); }
    io.stdout(executeReturnCommand('compute', args));
    return Promise.resolve(0);
  }],
  ['1120-s', (args, io) => {
    if (isCliHelpRequest(args)) { io.stdout(returnCommandUsage('1120-s')); return Promise.resolve(0); }
    io.stdout(executeReturnCommand('1120-s', args));
    return Promise.resolve(0);
  }],
  ['1120-S', (args, io) => {
    if (isCliHelpRequest(args)) { io.stdout(returnCommandUsage('1120-S')); return Promise.resolve(0); }
    io.stdout(executeReturnCommand('1120-S', args));
    return Promise.resolve(0);
  }],
  ['1065', (args, io) => {
    if (isCliHelpRequest(args)) { io.stdout(returnCommandUsage('1065')); return Promise.resolve(0); }
    io.stdout(executeReturnCommand('1065', args));
    return Promise.resolve(0);
  }],
  ['compare', (args, io) => {
    io.stdout(executeCompareCommand(args));
    return Promise.resolve(0);
  }],
  ['worksheet', executeWorksheetCommand],
  ['overrides', executeOverridesCommand],
  ['override-report', executeOverrideReportCommand],
  ['override-support-package', executeOverrideSupportPackageCommand],
  ['export-worksheets', executeExportWorksheetsCommand],
  ['import-handoff', (args, io) => { io.stdout(executeImportHandoffCommand(args)); return Promise.resolve(0); }],
  ['profile', (args, io) => {
    if (isCliHelpRequest(args) || args[1] === undefined) { io.stdout(executeProfileCommand(['profile', '--help'])); return Promise.resolve(0); }
    io.stdout(executeProfileCommand(args));
    return Promise.resolve(0);
  }],
  ['client-copy', (args, io) => { io.stdout(executePackageCommand('client-copy', args)); return Promise.resolve(0); }],
  ['accountant-copy', (args, io) => { io.stdout(executePackageCommand('accountant-copy', args)); return Promise.resolve(0); }],
  ['government-copy', (args, io) => { io.stdout(executePackageCommand('government-copy', args)); return Promise.resolve(0); }],
  ['delivery-package', (args, io) => { io.stdout(executePackageCommand('delivery-package', args)); return Promise.resolve(0); }],
  ['mef', (args, io) => {
    if (isCliHelpRequest(args)) { io.stdout(returnCommandUsage('mef')); return Promise.resolve(0); }
    const out = executeReturnCommand('mef', args);
    io.stdout(out);
    return Promise.resolve(mefCommandExitCode(out));
  }],
  ['ui', (args, io) => executeUiCommand(args, io)],
  ['license', (args, io) => Promise.resolve(executeLicenseCommand(args, io))],
]);

function cliWhatsNewIo(io: CliIo): CliIo & { readonly cwd: string; readonly env: Readonly<Record<string, string | undefined>> } {
  return { ...io, cwd: io.cwd ?? '', env: io.env ?? {} };
}

function maybeEmitAgeHint(argv: readonly string[], io: CliIo): void {
  if (!io.interactive || argv.includes('--json')) return;
  const hint = getBuildAgeHint();
  if (hint) io.stderr(hint);
}

/** Run the standalone stax CLI with the given argument vector and I/O streams. */
export async function runCli(argv: readonly string[], io: CliIo = defaultIo()): Promise<number> {
  maybeEmitAgeHint(argv, io);
  const cmd = argv[0] ?? '--help';
  const handler = COMMANDS.get(cmd);
  if (!handler) {
    io.stderr(`Unknown command: ${cmd}. Run "stax --help" for usage.`);
    return 1;
  }
  try {
    return await handler(argv, io);
  } catch (err: unknown) {
    const msg = err instanceof TaxPrepError ? `${err.code}: ${err.message}` : (err instanceof Error ? err.message : String(err));
    io.stderr(msg);
    return 1;
  }
}
