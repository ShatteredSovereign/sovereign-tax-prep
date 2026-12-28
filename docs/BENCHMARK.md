# Benchmark & Stress Report

Reproducible command:

```bash
npm run build && npm run benchmark
```

## Recorded Results (Node.js v24.24.0, Linux)

- **Workload**: 1,000 iterations of full 2025 Federal Form 1040 (MFJ, W-2 + Schedule C + QBI + SE) + Louisiana IT-540 (Act 11 flat 3%) + IRS MeF XML envelope generation & SHA-256 hashing.
- **Elapsed time**: `32.71 ms`
- **Throughput**: `~30,569 full returns/sec`
- **Peak RSS**: `85.0 MB`
- **Linear scaling**: Zero quadratic paths, zero runtime dependencies, zero memory leaks.

## Deadline Board & Client E-Sign Stress (2026-12-26)

Same command: npm run build && npm run benchmark.

- **Deadline board**: 500 client returns across 7 return types and 8 workflow stages, building the board, partner review queue, and 14-day risk buckets.
- **Client e-sign**: 500 joint Form 8879 packets created, signed by taxpayer and spouse, verified against the original document, plus 500 verifications against a one-byte-altered document that must be rejected.
- Latest local run (Node.js v24, Linux): deadlineBoardMs 17.89, esignMs 90.26 (1,000 verifications), 500/500 valid packets accepted, 500/500 altered documents rejected, RSS 88.6 MB.

## Phase 4 Obscene Master Return

Reproducible command:

```bash
npm run benchmark:phase4
```

See [benchmarks/PHASE4_BENCHMARK.md](../benchmarks/PHASE4_BENCHMARK.md) for the latest recorded timings, document counts, and zero-cent tie-out assertions.
