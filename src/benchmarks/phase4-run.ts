/**
 * Phase 4 benchmark runner: wall-clock, RSS, throughput, JSON + Markdown artifacts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { computePhase4MasterReturn, phase4DeterministicPayload } from './phase4-master-return.ts';
import { phase4TieOutsPass } from './phase4-tieout.ts';

/** Machine-readable Phase 4 benchmark artifact. */
export interface Phase4BenchmarkArtifact {
  readonly schema: 'sovereign.phase4.benchmark.v1';
  readonly deterministic: unknown;
  readonly metrics: {
    readonly elapsedMs: number;
    readonly peakRssMb: number;
    readonly docsPerSec: number;
    readonly linesPerSec: number;
    readonly documentCount: number;
    readonly traceLineCount: number;
    readonly tieOutPass: boolean;
    readonly repeatable: boolean;
  };
}

const BYTES_PER_KIB = 1024;
const KIB_PER_MIB = 1024;
const MS_PER_SEC = 1000;
const RSS_DECIMALS = 1;
const TIME_DECIMALS = 2;

function rssMb(): number {
  return Number((process.memoryUsage().rss / (BYTES_PER_KIB * KIB_PER_MIB)).toFixed(RSS_DECIMALS));
}

/** Render the Phase 4 Markdown benchmark summary. */
export function formatPhase4BenchmarkMarkdown(artifact: Phase4BenchmarkArtifact, computation: ReturnType<typeof computePhase4MasterReturn>): string {
  const d = artifact.metrics;
  const c = computation.counts;
  return [
    '# Phase 4 Obscene Master Return Benchmark',
    '',
    'Reproducible command:',
    '',
    '```bash',
    'npm run benchmark:phase4',
    '```',
    '',
    '## Recorded Results',
    '',
    `- **Elapsed time**: \`${String(d.elapsedMs)} ms\``,
    `- **Peak RSS**: \`${String(d.peakRssMb)} MB\``,
    `- **Throughput**: \`${String(d.docsPerSec)} docs/sec\`, \`${String(d.linesPerSec)} lines/sec\``,
    `- **Tie-out**: ${d.tieOutPass ? 'PASS — $0.00 internal rounding error' : 'FAIL'}`,
    `- **Repeatability**: ${d.repeatable ? 'two consecutive runs produced byte-identical deterministic JSON' : 'FAIL'}`,
    '',
    '## Document Counts',
    '',
    `- Schedule K-1s: ${String(c.k1Count)} (1065: ${String(c.k1PartnershipCount)}, 1120-S: ${String(c.k1SCorpCount)}, 1041: ${String(c.k1TrustCount)})`,
    `- Consolidated 1099s: ${String(c.form1099Count)} (B ${String(c.form1099BCount)}, DIV ${String(c.form1099DivCount)}, INT ${String(c.form1099IntCount)}, MISC ${String(c.form1099MiscCount)}, NEC ${String(c.form1099NecCount)}, R ${String(c.form1099RCount)}, DA ${String(c.form1099DaCount)})`,
    `- Oil & Gas LOS: ${String(c.oilGasLosCount)}`,
    `- Non-standard statements: ${String(c.statementCount)}`,
    `- Form 1116 source lines: ${String(c.form1116LineCount)}`,
    `- Total documents: ${String(c.documentCount)}`,
    '',
    '## Current-Year Form 1040',
    '',
    `- AGI: ${String(computation.current.agiCents)} cents`,
    `- Taxable income: ${String(computation.current.taxableIncomeCents)} cents`,
    `- Total tax: ${String(computation.current.totalTaxCents)} cents`,
    `- AMT: ${String(computation.current.amtCents)} cents`,
    `- NIIT: ${String(computation.current.niitCents)} cents`,
    `- Additional Medicare: ${String(computation.current.additionalMedicareTaxCents)} cents`,
    `- Form 1116 credit: ${String(computation.form1116.creditAllowedCents)} cents`,
    `- Form 8995-A deduction: ${String(computation.form8995A.deductionCents)} cents`,
    `- Louisiana IT-540 tax: ${String(computation.louisiana.stateTaxCents)} cents`,
    '',
    '## Tie-Out Assertions',
    '',
    ...computation.tieOuts.map((row) => `- ${row.ok ? 'PASS' : 'FAIL'} ${row.name}: delta ${String(row.deltaCents)} cents`),
    '',
  ].join('\n');
}

function writeArtifacts(artifact: Phase4BenchmarkArtifact, md: string): void {
  const jsonPath = resolve('benchmarks/phase4-results.json');
  const mdPath = resolve('benchmarks/PHASE4_BENCHMARK.md');
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(artifact, null, 2)}\n`);
  writeFileSync(mdPath, md);
}

/** Run the Phase 4 master return twice, measure, and write artifacts. */
export function runPhase4Benchmark(): Phase4BenchmarkArtifact {
  const rssBefore = rssMb();
  const t0 = performance.now();
  const first = computePhase4MasterReturn();
  const elapsedMs = Number((performance.now() - t0).toFixed(TIME_DECIMALS));
  const second = computePhase4MasterReturn();
  const firstJson = JSON.stringify(phase4DeterministicPayload(first));
  const secondJson = JSON.stringify(phase4DeterministicPayload(second));
  const peakRssMb = Math.max(rssBefore, rssMb());
  const docsPerSec = Number(((first.counts.documentCount / elapsedMs) * MS_PER_SEC).toFixed(TIME_DECIMALS));
  const linesPerSec = Number(((first.counts.traceLineCount / elapsedMs) * MS_PER_SEC).toFixed(TIME_DECIMALS));
  const artifact: Phase4BenchmarkArtifact = {
    schema: 'sovereign.phase4.benchmark.v1',
    deterministic: phase4DeterministicPayload(first),
    metrics: {
      elapsedMs,
      peakRssMb,
      docsPerSec,
      linesPerSec,
      documentCount: first.counts.documentCount,
      traceLineCount: first.counts.traceLineCount,
      tieOutPass: phase4TieOutsPass(first.tieOuts),
      repeatable: firstJson === secondJson,
    },
  };
  writeArtifacts(artifact, formatPhase4BenchmarkMarkdown(artifact, first));
  assertPhase4BenchmarkSuccess(artifact);
  return artifact;
}

/** Fail closed when the Phase 4 benchmark misses tie-out or repeatability. */
export function assertPhase4BenchmarkSuccess(artifact: Phase4BenchmarkArtifact): void {
  if (!artifact.metrics.tieOutPass || !artifact.metrics.repeatable) {
    throw new Error('Phase 4 benchmark failed tie-out or repeatability');
  }
}
