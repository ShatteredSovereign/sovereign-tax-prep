/**
 * CLI: stax estimates <input.json> and stax plan <scenarios|exit|roth|entity|flow-through> <input.json> [--html <out.html>]
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import {
  buildBusinessExitScenarios,
  buildEntityComparisonScenarios,
  buildRothConversionScenarios,
  compareTaxScenarios,
  computeQuarterlyEstimates,
  renderFlowThroughReportHtml,
  renderPlanningReportHtml,
  runEntityFlowThroughPlanning,
  type BusinessExitInput,
  type CompareScenariosInput,
  type EntityComparisonInput,
  type EntityFlowThroughInput,
  type QuarterlyEstimatesInput,
  type RothConversionInput,
  type ScenarioComparisonMatrix,
} from '../planning/index.ts';
import { readSafeTextOrNull, writeTextAtomic } from '../storage/fs-atomic.ts';
import { getFlagValue } from './return-commands.ts';

/** CLI output sink for planning & estimates commands. */
export interface PlanningCliIo {
  readonly stdout: (text: string) => void;
}

const PLAN_USAGE = [
  'Usage: stax plan <scenarios|exit|roth|entity|flow-through> <input.json> [--html <out.html>] [--client <name>]',
  'Usage: stax estimates <input.json>',
].join('\n');

function loadJson(filePath: string | undefined): unknown {
  if (!filePath) fail('INVALID_INPUT', 'Missing input JSON file.\n' + PLAN_USAGE);
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', 'Input file not found: ' + filePath);
  const parsed: unknown = JSON.parse(raw);
  assertSafeJsonObject(parsed);
  return parsed;
}

function maybeWriteHtml(args: readonly string[], title: string, matrix: ScenarioComparisonMatrix): void {
  const outPath = getFlagValue(args, '--html');
  if (!outPath) return;
  const clientName = getFlagValue(args, '--client') ?? 'Advisory Client';
  writeTextAtomic(outPath, renderPlanningReportHtml({ title, clientName, matrix }));
}

function runStandardPlanSubcommand(sub: string, args: readonly string[], parsed: unknown, io: PlanningCliIo): boolean {
  if (sub === 'scenarios') {
    const matrix = compareTaxScenarios(parsed as CompareScenariosInput);
    maybeWriteHtml(args, 'Multi-Scenario Tax Projection', matrix);
    io.stdout(JSON.stringify(matrix, null, 2));
    return true;
  }
  if (sub === 'exit') {
    const result = buildBusinessExitScenarios(parsed as BusinessExitInput);
    maybeWriteHtml(args, 'Business Exit & Sale Tax Analysis', result.matrix);
    io.stdout(JSON.stringify(result, null, 2));
    return true;
  }
  if (sub === 'roth') {
    const result = buildRothConversionScenarios(parsed as RothConversionInput);
    maybeWriteHtml(args, 'Roth IRA Conversion Ladder Analysis', result.matrix);
    io.stdout(JSON.stringify(result, null, 2));
    return true;
  }
  return false;
}

/** Execute "stax estimates <input.json>". */
export function executeEstimatesCommand(args: readonly string[], io: PlanningCliIo): number {
  const input = loadJson(args[1]) as QuarterlyEstimatesInput;
  io.stdout(JSON.stringify(computeQuarterlyEstimates(input), null, 2));
  return 0;
}

/** Execute "stax plan <scenarios|exit|roth|entity|flow-through> <input.json> [--html <out.html>]". */
export function executePlanCommand(args: readonly string[], io: PlanningCliIo): number {
  const sub = args[1];
  if (!sub || sub === '--help' || sub === '-h') {
    io.stdout(PLAN_USAGE);
    return 0;
  }
  const parsed = loadJson(args[2]);
  if (runStandardPlanSubcommand(sub, args, parsed, io)) return 0;
  if (sub === 'entity') {
    const result = buildEntityComparisonScenarios(parsed as EntityComparisonInput);
    maybeWriteHtml(args, 'Entity Choice & S-Corp Compensation Analysis', result.matrix);
    io.stdout(JSON.stringify(result, null, 2));
    return 0;
  }
  if (sub === 'flow-through') {
    const result = runEntityFlowThroughPlanning(parsed as EntityFlowThroughInput);
    const outPath = getFlagValue(args, '--html');
    if (outPath) writeTextAtomic(outPath, renderFlowThroughReportHtml(result));
    io.stdout(JSON.stringify(result, null, 2));
    return 0;
  }
  fail('INVALID_INPUT', 'Unknown plan subcommand: ' + sub + '\n' + PLAN_USAGE);
}
