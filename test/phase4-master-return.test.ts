/**
 * Phase 4 Obscene Master Return: counts, tie-outs, PAL/QBI/AMT/NIIT/1116, and repeatability.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeForm6251 } from '../src/federal/form-6251.ts';
import { computeForm8995A } from '../src/federal/form-8995-a.ts';
import { computeScheduleF } from '../src/federal/schedule-f.ts';
import { getFederalTaxPack } from '../src/tax-packs/registry.ts';
import { generatePhase4K1s } from '../src/benchmarks/phase4-k1s.ts';
import { generatePhase4Forms1099 } from '../src/benchmarks/phase4-1099s.ts';
import { generatePhase4OilGasLos } from '../src/benchmarks/phase4-oil-gas.ts';
import { generatePhase4Statements } from '../src/benchmarks/phase4-statements.ts';
import { assertPhase4TieOuts, computePhase4MasterReturn, phase4DeterministicPayload } from '../src/benchmarks/phase4-master-return.ts';
import { assertPhase4BenchmarkSuccess, formatPhase4BenchmarkMarkdown, runPhase4Benchmark } from '../src/benchmarks/phase4-run.ts';
import { computePhase4Amt, computePhase4Form1040 } from '../src/benchmarks/phase4-engine.ts';
import { mapPhase4Return } from '../src/benchmarks/phase4-map.ts';
import { dollars } from '../src/core/money.ts';

describe('Phase 4 master return generator counts', () => {
  it('emits 100 K-1s across 1065 / 1120-S / 1041 with K-3 and Box 20 footnotes', () => {
    const k1s = generatePhase4K1s(false);
    assert.equal(k1s.length, 100);
    assert.equal(k1s.filter((k) => k.entityType === '1065').length, 40);
    assert.equal(k1s.filter((k) => k.entityType === '1120-S').length, 35);
    assert.equal(k1s.filter((k) => k.entityType === '1041').length, 25);
    assert.ok(k1s.some((k) => k.k3.length > 0));
    assert.ok(k1s.some((k) => k.footnotes.isSstb));
    assert.ok(k1s.some((k) => k.footnotes.idc263cCents > 0));
    assert.ok(k1s.some((k) => k.suspendedBasisAtRiskCents > 0));
  });

  it('emits 100 consolidated 1099s covering every major type', () => {
    const forms = generatePhase4Forms1099(false);
    assert.equal(forms.length, 100);
    for (const kind of ['1099-B', '1099-DIV', '1099-INT', '1099-MISC', '1099-NEC', '1099-R', '1099-DA'] as const) {
      assert.ok(forms.some((form) => form.kind === kind), kind);
    }
    assert.ok(forms.some((form) => form.washSaleDisallowedCents > 0 && form.adjustmentCode === 'W'));
    assert.ok(forms.some((form) => form.marketDiscountCents > 0 && form.adjustmentCode === 'D'));
    assert.ok(forms.some((form) => form.section1256GainLossCents !== 0));
    assert.ok(forms.some((form) => form.oidCents > 0));
    assert.ok(forms.some((form) => form.ric));
  });

  it('emits royalty/ORRI and working-interest LOS plus talent/NIL/IP statements', () => {
    const los = generatePhase4OilGasLos(false);
    assert.equal(los.length, 14);
    assert.ok(los.some((row) => row.interestKind === 'royalty' && row.destination === 'schedule-e'));
    assert.ok(los.some((row) => row.interestKind === 'orri'));
    assert.ok(los.some((row) => row.interestKind === 'working' && row.destination === 'schedule-c'));
    const statements = generatePhase4Statements(false);
    assert.equal(statements.length, 3);
    assert.deepEqual(statements.map((row) => row.statementKind), ['talent', 'nil', 'ip_royalty']);
  });
});

describe('Phase 4 engine tie-outs and supplemental forms', () => {
  it('computes the master return with zero-cent tie-outs and required form coverage', () => {
    const result = computePhase4MasterReturn();
    assert.equal(result.counts.k1Count, 100);
    assert.equal(result.counts.form1099Count, 100);
    assert.ok(result.tieOuts.every((row) => row.ok && row.deltaCents === 0));
    assert.ok(result.current.niitCents > 0);
    assert.ok(result.current.additionalMedicareTaxCents > 0);
    assert.ok(result.current.scheduleFNetProfitCents > 0);
    assert.ok(result.form6251.amtiCents > 0);
    assert.equal(result.current.amtCents, result.form6251.amtCents);
    assert.ok(result.form8995A.activities.length > 0);
    assert.ok(result.form1116.limitationByBasket.passive >= 0);
    assert.ok(result.form1116.limitationByBasket.general >= 0);
    assert.ok(result.form1116.limitationByBasket.branch >= 0);
    assert.ok(result.form1116.limitationByBasket['951A'] >= 0);
    assert.ok(result.louisiana.stateTaxCents > 0);
    assert.equal(result.texas.stateTaxCents, 0);
    assert.equal(result.apportionment.length, 4);
    assert.ok(result.workstationFormCount >= 20);
    assert.ok(result.yoy.dropToZeroCount >= 1);
    assert.ok(result.yoy.ftcCarryforwardInCents >= 0);
    if (result.form8582 !== null) {
      assert.ok(result.form8582.allowedPassiveLossCents >= 0);
    }
  });

  it('produces byte-identical deterministic JSON on two consecutive runs', () => {
    const a = JSON.stringify(phase4DeterministicPayload(computePhase4MasterReturn()));
    const b = JSON.stringify(phase4DeterministicPayload(computePhase4MasterReturn()));
    assert.equal(a, b);
  });

  it('writes the Phase 4 JSON and Markdown benchmark artifacts', () => {
    const artifact = runPhase4Benchmark();
    assert.equal(artifact.metrics.tieOutPass, true);
    assert.equal(artifact.metrics.repeatable, true);
    assert.ok(artifact.metrics.documentCount >= 300);
    const failed = formatPhase4BenchmarkMarkdown({
      ...artifact,
      metrics: { ...artifact.metrics, tieOutPass: false, repeatable: false },
    }, computePhase4MasterReturn());
    assert.match(failed, /Tie-out\*\*: FAIL/);
    assert.match(failed, /Repeatability\*\*: FAIL/);
    assert.throws(() => assertPhase4BenchmarkSuccess({
      ...artifact,
      metrics: { ...artifact.metrics, tieOutPass: false, repeatable: true },
    }));
    assert.throws(() => assertPhase4TieOuts([{ name: 'forced', leftCents: 1, rightCents: 0, deltaCents: 1, ok: false }]));
  });

  it('covers Form 6251 standard-deduction and missing-SALT AMT branches', () => {
    const mapped = mapPhase4Return(false);
    const result = computePhase4Form1040(mapped);
    const standard = computePhase4Amt(mapped, { ...result, deductionUsed: 'standard' });
    const missingSalt = computePhase4Amt(
      { ...mapped, form1040: { ...mapped.form1040, scheduleA: undefined } },
      { ...result, deductionUsed: 'itemized' },
    );
    assert.ok(standard.amtiCents > 0);
    assert.ok(missingSalt.amtiCents > 0);
  });
});

describe('Phase 4 supplemental form engines', () => {
  it('computes Schedule F, Form 6251, and Form 8995-A with integer cents', () => {
    const farm = computeScheduleF({
      farmName: 'Test Farm',
      principalProduct: 'Rice',
      grossFarmIncomeCents: dollars(10_000),
      totalFarmExpensesCents: dollars(4_000),
    });
    assert.equal(farm.netFarmProfitCents, dollars(6_000));
    const amt = computeForm6251({
      taxYear: 2025,
      filingStatus: 'mfj',
      taxableIncomeCents: dollars(1_400_000),
      regularTaxCents: dollars(300_000),
      deductionAddbackCents: dollars(31_500),
      preferenceCents: dollars(25_000),
    });
    assert.ok(amt.amtiCents > dollars(1_400_000));
    const qbi = computeForm8995A({
      activities: [{
        activityId: 'sstb',
        qbiCents: dollars(100_000),
        w2WagesCents: dollars(10_000),
        ubiaCents: dollars(50_000),
        isSstb: true,
      }, {
        activityId: 'trade',
        qbiCents: dollars(80_000),
        w2WagesCents: dollars(40_000),
        ubiaCents: dollars(200_000),
        isSstb: false,
      }],
      taxableBeforeQbiCents: dollars(500_000),
      netCapitalGainCents: dollars(20_000),
      filingStatus: 'mfj',
      pack: getFederalTaxPack(2025),
    });
    assert.ok(qbi.deductionCents >= 0);
    assert.equal(qbi.activities.length, 2);
    assert.equal(computeScheduleF(undefined).netFarmProfitCents, 0);
    const low = computeForm8995A({
      activities: [{ activityId: 'low', qbiCents: dollars(10_000), w2WagesCents: 0, ubiaCents: 0, isSstb: false }],
      taxableBeforeQbiCents: dollars(50_000),
      netCapitalGainCents: 0,
      filingStatus: 'single',
      pack: getFederalTaxPack(2025),
    });
    assert.equal(low.deductionCents, dollars(2_000));
    const amt2024 = computeForm6251({
      taxYear: 2024, filingStatus: 'single', taxableIncomeCents: dollars(40_000),
      regularTaxCents: dollars(4_000), deductionAddbackCents: dollars(14_600), preferenceCents: 0,
    });
    const amt2026 = computeForm6251({
      taxYear: 2026, filingStatus: 'mfs', taxableIncomeCents: dollars(700_000),
      regularTaxCents: dollars(200_000), deductionAddbackCents: 0, preferenceCents: dollars(10_000),
    });
    assert.equal(amt2024.amtCents >= 0, true);
    assert.equal(amt2026.exemptionCents, 0);
  });
});
