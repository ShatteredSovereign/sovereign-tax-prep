/**
 * Regression tests for P0-1 (stax estimates fail-closed validation),
 * P0-2 (stax plan exit|roth|entity|scenarios|flow-through schema validation),
 * and P1-4 (stax --help documents flow-through).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runCli } from '../src/cli/main.ts';
import { TaxPrepError } from '../src/core/errors.ts';
import { computeQuarterlyEstimates } from '../src/planning/estimates.ts';
import type { QuarterlyEstimatesInput } from '../src/planning/types.ts';

async function run(argv: readonly string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, {
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    interactive: false,
  });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('stax estimates & plan fail-closed validation (P0-1, P0-2, P1-4)', () => {
  it('P0-1: computeQuarterlyEstimates rejects missing/invalid taxYear, filingStatus, and required tax fields', () => {
    // Exact playtest repro: taxYear nested under currentYearInput instead of top-level
    const badNested = {
      priorYearAgiCents: 18_000_000,
      priorYearTotalTaxCents: 3_200_000,
      currentYearInput: { taxYear: 2026, filingStatus: 'mfj' },
    } as unknown as QuarterlyEstimatesInput;

    assert.throws(
      () => computeQuarterlyEstimates(badNested),
      (err: unknown) => err instanceof TaxPrepError && err.code === 'INVALID_INPUT' && err.message.includes('taxYear'),
    );

    const badYear = {
      taxYear: 2019,
      filingStatus: 'single',
      priorYearAgiCents: 10_000_000,
      priorYearTaxCents: 1_500_000,
      currentYearProjectedTaxCents: 2_000_000,
    } as unknown as QuarterlyEstimatesInput;
    assert.throws(
      () => computeQuarterlyEstimates(badYear),
      (err: unknown) => err instanceof TaxPrepError && err.code === 'INVALID_INPUT' && err.message.includes('taxYear'),
    );

    const badStatus = {
      taxYear: 2026,
      filingStatus: 'invalid_status',
      priorYearAgiCents: 10_000_000,
      priorYearTaxCents: 1_500_000,
      currentYearProjectedTaxCents: 2_000_000,
    } as unknown as QuarterlyEstimatesInput;
    assert.throws(
      () => computeQuarterlyEstimates(badStatus),
      (err: unknown) => err instanceof TaxPrepError && err.code === 'INVALID_INPUT' && err.message.includes('filingStatus'),
    );

    const missingTax = {
      taxYear: 2026,
      filingStatus: 'mfj',
      priorYearAgiCents: 10_000_000,
    } as unknown as QuarterlyEstimatesInput;
    assert.throws(
      () => computeQuarterlyEstimates(missingTax),
      (err: unknown) => err instanceof TaxPrepError && err.code === 'INVALID_INPUT' && err.message.includes('priorYearTaxCents'),
    );
  });

  it('P0-1 CLI: stax estimates fails closed with INVALID_INPUT and non-zero exit (never undefined-04-15)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stax-p01-'));
    try {
      const badFile = path.join(tmp, 'bad-estimates.json');
      fs.writeFileSync(badFile, JSON.stringify({
        priorYearAgiCents: 18_000_000,
        priorYearTotalTaxCents: 3_200_000,
        currentYearInput: { taxYear: 2026, filingStatus: 'mfj' },
      }));
      const res = await run(['estimates', badFile]);
      assert.equal(res.code, 1);
      assert.equal(res.stdout, '');
      assert.ok(res.stderr.includes('INVALID_INPUT'));
      assert.ok(res.stderr.includes('taxYear'));
      assert.ok(!res.stdout.includes('undefined-04-15'));

      const malformed = path.join(tmp, 'malformed.json');
      fs.writeFileSync(malformed, '{ not valid json');
      const resBadJson = await run(['estimates', malformed]);
      assert.equal(resBadJson.code, 1);
      assert.ok(resBadJson.stderr.includes('INVALID_INPUT'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('P0-2 CLI: stax plan exit|roth|entity|scenarios|flow-through return INVALID_INPUT on mismatched JSON (never TypeError)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stax-p02-'));
    try {
      const bare1040 = path.join(tmp, 'return-1040.json');
      fs.writeFileSync(bare1040, JSON.stringify({ taxYear: 2026, filingStatus: 'mfj', wagesCents: 15_000_000 }));

      for (const sub of ['scenarios', 'exit', 'roth', 'entity', 'flow-through']) {
        const res = await run(['plan', sub, bare1040]);
        assert.equal(res.code, 1, `expected exit 1 for stax plan ${sub}`);
        assert.equal(res.stdout, '');
        assert.ok(res.stderr.includes('INVALID_INPUT'), `expected INVALID_INPUT for ${sub}, got: ${res.stderr}`);
        assert.ok(!res.stderr.includes('TypeError'), `unexpected TypeError for ${sub}`);
        assert.ok(!res.stderr.includes('Cannot read properties of undefined'), `unexpected crash for ${sub}`);
      }

      // Test deeper nested validation branches for each subcommand
      const base1040 = { taxYear: 2026, filingStatus: 'mfj' };
      const badCases: readonly [string, unknown, string][] = [
        ['scenarios', { baseline: base1040, scenarios: [] }, 'scenarios'],
        ['scenarios', { baseline: base1040, scenarios: [{ id: '', name: 'A', input: base1040 }] }, 'id'],
        ['exit', { baseline: base1040, salePricesCents: [], stockBasisCents: 0 }, 'salePricesCents'],
        ['exit', { baseline: base1040, salePricesCents: [-1], stockBasisCents: 0 }, 'salePricesCents'],
        ['roth', { baseline: base1040, customAmountsCents: [-5] }, 'customAmountsCents'],
        ['entity', { baseline: base1040, netBusinessProfitCents: 'bad', candidateSalariesCents: [100] }, 'netBusinessProfitCents'],
        ['flow-through', { entity: { entityId: 'e1', entityName: 'Co', entityType: '1120', taxYear: 2026, baseline: { ordinaryBusinessIncomeCents: 100 } }, owners: [], scenarios: [] }, 'entityType'],
        ['flow-through', { entity: { entityId: 'e1', entityName: 'Co', entityType: '1120-S', taxYear: 2026, baseline: { ordinaryBusinessIncomeCents: 100 } }, owners: [], scenarios: [] }, 'owners'],
        ['flow-through', {
          entity: { entityId: 'e1', entityName: 'Co', entityType: '1120-S', taxYear: 2026, baseline: { ordinaryBusinessIncomeCents: 100 } },
          owners: [{ ownerId: 'o1', ownerName: 'Pat', ownershipBps: 10000, isActiveMaterialParticipant: 'yes', individualBaseline: base1040, estimateProfile: { priorYearAgiCents: 0, priorYearTaxCents: 0 } }],
          scenarios: [],
        }, 'isActiveMaterialParticipant'],
        ['flow-through', {
          entity: { entityId: 'e1', entityName: 'Co', entityType: '1120-S', taxYear: 2026, baseline: { ordinaryBusinessIncomeCents: 100 } },
          owners: [{ ownerId: 'o1', ownerName: 'Pat', ownershipBps: 10000, isActiveMaterialParticipant: true, individualBaseline: base1040, estimateProfile: { priorYearAgiCents: 0, priorYearTaxCents: 0 } }],
          scenarios: 'not-array',
        }, 'scenarios'],
      ];

      for (let i = 0; i < badCases.length; i++) {
        const entry = badCases[i];
        if (!entry) continue;
        const [sub, payload, expectedFragment] = entry;
        const f = path.join(tmp, `bad-${String(i)}.json`);
        fs.writeFileSync(f, JSON.stringify(payload));
        const res = await run(['plan', sub, f]);
        assert.equal(res.code, 1, `case ${String(i)} (${sub}) should fail`);
        assert.ok(res.stderr.includes('INVALID_INPUT'), `case ${String(i)} should emit INVALID_INPUT`);
        assert.ok(res.stderr.includes(expectedFragment), `case ${String(i)} should mention ${expectedFragment}, got: ${res.stderr}`);
      }

      // Non-object root JSON (e.g. array)
      const arrFile = path.join(tmp, 'arr.json');
      fs.writeFileSync(arrFile, '[]');
      const arrRes = await run(['estimates', arrFile]);
      assert.equal(arrRes.code, 1);
      assert.ok(arrRes.stderr.includes('INVALID_INPUT'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('P1-4: stax --help accurately documents plan flow-through and all plan subcommands', async () => {
    const res = await run(['--help']);
    assert.equal(res.code, 0);
    assert.ok(res.stdout.includes('plan <scenarios|exit|roth|entity|flow-through>'));
    assert.ok(res.stdout.includes('estimates <input.json>'));
  });
});
