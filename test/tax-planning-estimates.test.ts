import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assessIrmaa,
  buildBusinessExitScenarios,
  buildEntityComparisonScenarios,
  buildRothConversionScenarios,
  computeQuarterlyEstimates,
  dollars,
  renderPlanningReportHtml,
  runCli,
  splitExactCents,
  sumCents,
  type Form1040Input,
} from '../src/index.ts';

function makeBase1040(overrides: Partial<Form1040Input> = {}): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'mfj',
    filingMode: 'cpa',
    taxpayer: {
      firstName: 'Jordan',
      lastName: 'Ellis',
      ssn: '123-45-6789',
      dob: '1970-04-12',
      streetAddress: '100 Main St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    spouse: {
      firstName: 'Taylor',
      lastName: 'Ellis',
      ssn: '987-65-4321',
      dob: '1972-08-20',
      streetAddress: '100 Main St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    w2s: [
      {
        employerName: 'Gulf Coast Holdings',
        employerEin: '72-1234567',
        wagesCents: dollars(180_000),
        federalWithheldCents: dollars(24_000),
        socialSecurityWagesCents: dollars(176_100),
        medicareWagesCents: dollars(180_000),
      },
    ],
    ...overrides,
  };
}

describe('Quarterly Estimated Tax Engine (IRC § 6654 & Form 2210 Schedule AI)', () => {
  it('enforces exact $150,000 AGI boundary for 100% vs 110% safe harbor and $75,000 for MFS', () => {
    const atBoundary = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'mfj',
      priorYearAgiCents: dollars(150_000),
      priorYearTaxCents: dollars(30_000),
      currentYearProjectedTaxCents: dollars(45_000),
      projectedWithholdingCents: dollars(10_000),
    });
    assert.equal(atBoundary.safeHarborRateBps, 10_000);
    assert.equal(atBoundary.safeHarborAnnualCents, dollars(30_000));
    assert.equal(atBoundary.selectedMethod, 'prior-year-safe-harbor');
    assert.equal(atBoundary.netEstimatedTaxRequiredCents, dollars(20_000));

    const oneCentOver = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'mfj',
      priorYearAgiCents: dollars(150_000) + 1,
      priorYearTaxCents: dollars(30_000),
      currentYearProjectedTaxCents: dollars(45_000),
      projectedWithholdingCents: dollars(10_000),
    });
    assert.equal(oneCentOver.safeHarborRateBps, 11_000);
    assert.equal(oneCentOver.safeHarborAnnualCents, dollars(33_000));
    assert.equal(oneCentOver.netEstimatedTaxRequiredCents, dollars(23_000));

    const mfsAt = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'mfs',
      priorYearAgiCents: dollars(75_000),
      priorYearTaxCents: dollars(12_000),
      currentYearProjectedTaxCents: dollars(20_000),
    });
    assert.equal(mfsAt.safeHarborRateBps, 10_000);

    const mfsOver = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'mfs',
      priorYearAgiCents: dollars(75_000) + 1,
      priorYearTaxCents: dollars(12_000),
      currentYearProjectedTaxCents: dollars(20_000),
    });
    assert.equal(mfsOver.safeHarborRateBps, 11_000);
  });

  it('selects 90% current-year when lower, applies $1,000 exception, and reconciles exact cents', () => {
    const cur90 = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'single',
      priorYearAgiCents: dollars(200_000),
      priorYearTaxCents: dollars(50_000),
      currentYearProjectedTaxCents: dollars(20_000) + 3,
      projectedWithholdingCents: dollars(8_000),
      priorYearOverpaymentAppliedCents: dollars(1_000),
    });
    assert.equal(cur90.selectedMethod, 'current-year-90');
    const sumScheduled = sumCents(cur90.installments.map((q) => q.scheduledAmountCents));
    assert.equal(sumScheduled, cur90.netEstimatedTaxRequiredCents);
    assert.equal(cur90.installments[0]?.dueDate, '2025-04-15');
    assert.equal(cur90.installments[3]?.dueDate, '2026-01-15');

    const exempt = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'single',
      priorYearAgiCents: dollars(100_000),
      priorYearTaxCents: dollars(15_000),
      currentYearProjectedTaxCents: dollars(10_999) + 99,
      projectedWithholdingCents: dollars(10_000),
    });
    assert.equal(exempt.underpaymentExceptionApplies, true);
    assert.equal(exempt.selectedMethod, 'underpayment-exception');
    assert.equal(exempt.requiredAnnualPaymentCents, 0);
    assert.equal(exempt.netEstimatedTaxRequiredCents, 0);
  });

  it('computes Form 2210 Schedule AI annualized installments for a lumpy Q3 business sale', () => {
    const res = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'mfj',
      priorYearAgiCents: dollars(400_000),
      priorYearTaxCents: dollars(120_000),
      currentYearProjectedTaxCents: dollars(150_000),
      projectedWithholdingCents: dollars(20_000),
      priorYearOverpaymentAppliedCents: dollars(5_000),
      annualizedPeriods: [
        { quarter: 1, cumulativeIncomeCents: dollars(25_000), cumulativeDeductionsCents: dollars(8_000) },
        { quarter: 2, cumulativeIncomeCents: dollars(45_000), cumulativeOtherTaxesCents: dollars(500) },
        { quarter: 3, cumulativeIncomeCents: dollars(545_000) },
        { quarter: 4, cumulativeIncomeCents: dollars(575_000) },
      ],
    });
    assert.equal(res.selectedMethod, 'annualized-income');
    assert.equal(res.annualizedDetails?.length, 4);
    const q1 = res.annualizedDetails?.[0]?.netInstallmentDueCents ?? -1;
    const q3 = res.annualizedDetails?.[2]?.netInstallmentDueCents ?? -1;
    assert.ok(q1 < q3, 'Q1 installment should be far lower than Q3 lumpy-sale installment');
    assert.equal(sumCents(res.installments.map((q) => q.scheduledAmountCents)), res.netEstimatedTaxRequiredCents);
  });

  it('performs mid-year Q1/Q2 true-up and generates LA + TX state schedules', () => {
    const trueUp = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'mfj',
      priorYearAgiCents: dollars(200_000),
      priorYearTaxCents: dollars(40_000),
      currentYearProjectedTaxCents: dollars(60_000),
      projectedWithholdingCents: dollars(10_000),
      actualPaymentsMade: { q1Cents: dollars(7_000), q2Cents: dollars(5_000) },
      stateCode: 'LA',
      statePriorYearTaxCents: dollars(8_000),
      stateCurrentYearProjectedTaxCents: dollars(10_000),
      stateProjectedWithholdingCents: dollars(2_000),
    });
    assert.equal(trueUp.totalActualPaidCents, dollars(12_000));
    assert.equal(trueUp.installments[0]?.status, 'paid');
    assert.equal(trueUp.installments[1]?.status, 'paid');
    assert.equal(trueUp.installments[2]?.status, 'due');
    const remSum = sumCents(trueUp.installments.map((q) => q.remainingDueCents));
    assert.equal(remSum, trueUp.remainingRequiredCents);
    assert.equal(trueUp.totalActualPaidCents + remSum, trueUp.netEstimatedTaxRequiredCents);
    assert.equal(trueUp.stateSchedule?.formLabel, 'LA IT-540ES');
    assert.equal(trueUp.stateSchedule?.netEstimatedTaxRequiredCents, dollars(6_000));

    const overpaid = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'single',
      priorYearAgiCents: dollars(100_000),
      priorYearTaxCents: dollars(10_000),
      currentYearProjectedTaxCents: dollars(12_000),
      actualPaymentsMade: { q1Cents: dollars(12_000) },
      stateCode: 'TX',
    });
    assert.equal(overpaid.overpaymentSoFarCents, dollars(2_000));
    assert.equal(overpaid.remainingRequiredCents, 0);
    assert.equal(overpaid.installments[1]?.status, 'covered');
    assert.equal(overpaid.stateSchedule?.hasIndividualIncomeTax, false);
    assert.equal(overpaid.stateSchedule?.netEstimatedTaxRequiredCents, 0);

    const q3Done = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'single',
      priorYearAgiCents: dollars(100_000),
      priorYearTaxCents: dollars(12_000),
      currentYearProjectedTaxCents: dollars(15_000),
      actualPaymentsMade: { q1Cents: dollars(2_000), q2Cents: dollars(2_000), q3Cents: dollars(2_000) },
    });
    assert.equal(q3Done.installments[2]?.status, 'paid');
    assert.equal(q3Done.installments[3]?.remainingDueCents, dollars(6_000));
  });
});

describe('Multi-Scenario What-If Engine & Business Exit Modeler ($1M / $5M / $10M)', () => {
  it('models $1M / $5M / $10M stock sales + Asset Sale (§1245) + §453 Installment + §1202 QSBS', () => {
    const base = makeBase1040();
    const exit = buildBusinessExitScenarios({
      baseline: base,
      stateCode: 'LA',
      businessName: 'Bayou Precision Mfg',
      salePricesCents: [dollars(1_000_000), dollars(5_000_000), dollars(10_000_000)],
      stockBasisCents: dollars(500_000),
      assetBasisCents: dollars(500_000),
      depreciationRecaptureCents: dollars(1_500_000),
      includeAssetSale: true,
      includeInstallmentSale: true,
      installmentYears: 5,
      installmentDownPaymentBps: 2_000,
      includeQsbsCheck: true,
      qsbsEligible: true,
    });
    assert.equal(exit.matrix.scenarios.length, 6);
    const stock1m = exit.matrix.scenarios.find((r) => r.id === 'stock-1')!;
    const stock5m = exit.matrix.scenarios.find((r) => r.id === 'stock-2')!;
    const stock10m = exit.matrix.scenarios.find((r) => r.id === 'stock-3')!;
    const asset10m = exit.matrix.scenarios.find((r) => r.id === 'asset-sale')!;
    const qsbs10m = exit.matrix.scenarios.find((r) => r.id === 'qsbs-1202')!;

    // Tie-out invariant: regular + preferential === regularAndLtcgTaxCents
    for (const row of exit.matrix.allRows) {
      assert.equal(
        row.regularFederalTaxCents + row.preferentialLtcgTaxCents,
        row.federalResult.regularAndLtcgTaxCents,
      );
    }
    assert.ok(stock10m.totalCombinedTaxCents > stock5m.totalCombinedTaxCents);
    assert.ok(stock5m.totalCombinedTaxCents > stock1m.totalCombinedTaxCents);
    assert.ok(stock10m.niitCents > 0, '3.8% NIIT must trigger on $10M exit');
    assert.ok(asset10m.totalCombinedTaxCents > stock10m.totalCombinedTaxCents, '§1245 ordinary recapture must increase tax vs stock sale');
    assert.ok(qsbs10m.totalCombinedTaxCents < stock10m.totalCombinedTaxCents, '§1202 QSBS exclusion must cut tax dramatically');
    assert.equal(exit.qsbsExclusionCapCents, dollars(10_000_000));
    assert.ok(exit.installmentSummary !== undefined);
    assert.ok((exit.installmentSummary?.cumulativeTaxSavingsCents ?? -1) >= 0);
    assert.ok(stock10m.netAfterTaxCashInPocketCents > dollars(6_000_000));
  });
});

describe('Roth IRA Conversion Ladder & IRMAA Cliff Boundary Tests', () => {
  it('enforces exact 1-cent IRMAA cliff boundaries across 2025 & 2026 Single, MFJ, and MFS', () => {
    const singleBelow = assessIrmaa({ magiCents: dollars(106_000), filingStatus: 'single', taxYear: 2025 });
    const singleAbove = assessIrmaa({ magiCents: dollars(106_000) + 1, filingStatus: 'single', taxYear: 2025 });
    assert.equal(singleBelow.tier, 0);
    assert.equal(singleBelow.cliffTriggered, false);
    assert.equal(singleBelow.householdAnnualCents, 0);
    assert.equal(singleBelow.centsToNextCliff, 0);
    assert.equal(singleAbove.tier, 1);
    assert.equal(singleAbove.cliffTriggered, true);
    assert.ok(singleAbove.householdAnnualCents > 0);

    const mfjBelow = assessIrmaa({ magiCents: dollars(212_000), filingStatus: 'mfj', taxYear: 2025, bothSpousesOnMedicare: true });
    const mfjAbove = assessIrmaa({ magiCents: dollars(212_000) + 1, filingStatus: 'mfj', taxYear: 2025, bothSpousesOnMedicare: true });
    const mfjOne = assessIrmaa({ magiCents: dollars(212_000) + 1, filingStatus: 'mfj', taxYear: 2025, bothSpousesOnMedicare: false });
    assert.equal(mfjBelow.tier, 0);
    assert.equal(mfjAbove.tier, 1);
    assert.equal(mfjAbove.householdAnnualCents, mfjOne.householdAnnualCents * 2);

    const mfs2026 = assessIrmaa({ magiCents: dollars(400_000), filingStatus: 'mfs', taxYear: 2026 });
    assert.equal(mfs2026.tier, 5);
    assert.equal(mfs2026.nextCliffThresholdCents, null);
    assert.equal(mfs2026.centsToNextCliff, null);

    const single2026 = assessIrmaa({ magiCents: dollars(109_000) + 1, filingStatus: 'single', taxYear: 2026 });
    assert.equal(single2026.tier, 1);
    const mfj2026 = assessIrmaa({ magiCents: dollars(218_000) + 1, filingStatus: 'mfj', taxYear: 2026 });
    assert.equal(mfj2026.tier, 1);
  });

  it('auto-computes 22%/24%/32% bracket-fill headroom, IRMAA cliff impact, and breakeven', () => {
    const base = makeBase1040({
      w2s: [{
        employerName: 'Corp', employerEin: '72-1111111',
        wagesCents: dollars(190_000), federalWithheldCents: dollars(20_000),
        socialSecurityWagesCents: dollars(176_100), medicareWagesCents: dollars(190_000),
      }],
    });
    const res = buildRothConversionScenarios({
      baseline: base,
      stateCode: 'LA',
      traditionalIraBalanceCents: dollars(500_000),
      assumedGrowthRateBps: 700,
      assumedFutureTaxRateBps: 2_800,
    });
    assert.equal(res.details.length, 3);
    assert.ok(res.details[0]!.conversionAmountCents < res.details[1]!.conversionAmountCents);
    assert.ok(res.details[1]!.conversionAmountCents < res.details[2]!.conversionAmountCents);
    assert.ok(res.details[2]!.irmaaAfter.cliffTriggered, '32% fill should cross IRMAA cliff');

    const custom = buildRothConversionScenarios({
      baseline: base,
      customAmountsCents: [dollars(50_000)],
      assumedGrowthRateBps: 0,
      assumedFutureTaxRateBps: 1_000,
    });
    assert.equal(custom.details[0]?.breakevenYears, null);
  });
});

describe('Entity Choice & S-Corp Reasonable Compensation Optimizer', () => {
  it('compares Sole Prop vs S-Corp candidates, flags <30% comp warning, and picks optimal', () => {
    const base = makeBase1040({ w2s: [] });
    const res = buildEntityComparisonScenarios({
      baseline: base,
      stateCode: 'LA',
      businessName: 'Delta Advisory LLC',
      netBusinessProfitCents: dollars(250_000),
      candidateSalariesCents: [dollars(60_000), dollars(100_000), dollars(150_000)],
    });
    assert.equal(res.details.length, 4);
    assert.ok(res.details[1]?.reasonableCompWarning !== null, '24% salary should flag IRS reasonable comp risk');
    assert.equal(res.details[2]?.reasonableCompWarning, null);
    assert.ok(res.details[2].netSavingsVsSolePropCents > 0, 'S-Corp at $100k salary should save tax vs Sole Prop');
    assert.notEqual(res.optimalScenarioId, 'baseline');
  });
});

describe('Printable HTML Advisory Report & CLI Commands', () => {
  it('renders deterministic zero-external-script HTML and runs stax estimates & stax plan CLI', async () => {
    const base = makeBase1040();
    const exit = buildBusinessExitScenarios({
      baseline: base,
      stateCode: 'LA',
      salePricesCents: [dollars(1_000_000)],
      stockBasisCents: dollars(200_000),
    });
    const estimates = computeQuarterlyEstimates({
      taxYear: 2025,
      filingStatus: 'mfj',
      priorYearAgiCents: dollars(180_000),
      priorYearTaxCents: dollars(30_000),
      currentYearProjectedTaxCents: dollars(40_000),
      stateCode: 'LA',
      statePriorYearTaxCents: dollars(5_000),
      stateCurrentYearProjectedTaxCents: dollars(6_000),
    });
    const html1 = renderPlanningReportHtml({
      title: '2025 Exit & Estimated Tax Advisory',
      clientName: 'Jordan & Taylor Ellis',
      firmName: 'Infinite Systems CPA',
      preparerName: 'Tyler Tolbert',
      preparedDate: '2025-11-01',
      matrix: exit.matrix,
      estimates,
      warnings: ['Verify state QSBS conformity before closing.'],
      takeaways: ['Lock in 110% prior-year safe harbor to defer exit tax cash outflow until April 15.'],
    });
    const html2 = renderPlanningReportHtml({
      title: '2025 Exit & Estimated Tax Advisory',
      clientName: 'Jordan & Taylor Ellis',
      firmName: 'Infinite Systems CPA',
      preparerName: 'Tyler Tolbert',
      preparedDate: '2025-11-01',
      matrix: exit.matrix,
      estimates,
      warnings: ['Verify state QSBS conformity before closing.'],
      takeaways: ['Lock in 110% prior-year safe harbor to defer exit tax cash outflow until April 15.'],
    });
    assert.equal(html1, html2);
    assert.ok(html1.includes('window.print()'));
    assert.ok(html1.includes('tabular-nums'));
    assert.ok(!html1.includes('<script'));

    // CLI end-to-end play-test
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stax-plan-'));
    try {
      const estFile = path.join(tmp, 'est.json');
      const exitFile = path.join(tmp, 'exit.json');
      const rothFile = path.join(tmp, 'roth.json');
      const entFile = path.join(tmp, 'ent.json');
      const scenFile = path.join(tmp, 'scen.json');
      const htmlOut = path.join(tmp, 'report.html');
      fs.writeFileSync(estFile, JSON.stringify({
        taxYear: 2025, filingStatus: 'mfj',
        priorYearAgiCents: dollars(160_000), priorYearTaxCents: dollars(25_000),
        currentYearProjectedTaxCents: dollars(35_000),
      }));
      fs.writeFileSync(exitFile, JSON.stringify({
        baseline: base, salePricesCents: [dollars(1_000_000)], stockBasisCents: dollars(100_000),
      }));
      fs.writeFileSync(rothFile, JSON.stringify({ baseline: base, customAmountsCents: [dollars(25_000)] }));
      fs.writeFileSync(entFile, JSON.stringify({
        baseline: makeBase1040({ w2s: [] }), netBusinessProfitCents: dollars(200_000), candidateSalariesCents: [dollars(80_000)],
      }));
      fs.writeFileSync(scenFile, JSON.stringify({
        baseline: base, scenarios: [{ id: 's1', name: 'Bonus', input: makeBase1040({ otherIncomeCents: dollars(50_000) }) }],
      }));

      const run = async (argv: string[]): Promise<{ code: number; out: string; err: string }> => {
        let out = '';
        let err = '';
        const code = await runCli(argv, { stdout: (t) => { out += t; }, stderr: (t) => { err += t; } });
        return { code, out, err };
      };

      assert.equal((await run(['estimates', estFile])).code, 0);
      assert.equal((await run(['plan', '--help'])).code, 0);
      assert.equal((await run(['plan', 'scenarios', scenFile])).code, 0);
      assert.equal((await run(['plan', 'exit', exitFile, '--html', htmlOut, '--client', 'Ellis'])).code, 0);
      assert.ok(fs.existsSync(htmlOut));
      assert.equal((await run(['plan', 'roth', rothFile])).code, 0);
      assert.equal((await run(['plan', 'entity', entFile])).code, 0);
      assert.equal((await run(['plan', 'bogus', exitFile])).code, 1);
      assert.equal((await run(['estimates'])).code, 1);
      assert.equal((await run(['estimates', path.join(tmp, 'missing.json')])).code, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('splitExactCents rejects non-positive count', () => {
    assert.throws(() => splitExactCents(100, 0), /positive integer/);
  });
});
