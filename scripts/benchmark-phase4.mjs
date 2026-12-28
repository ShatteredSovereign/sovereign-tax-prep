import { runPhase4Benchmark } from '../dist/benchmarks/phase4-run.js';

const artifact = runPhase4Benchmark();
console.log(JSON.stringify(artifact.metrics, null, 2));
