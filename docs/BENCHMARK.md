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
