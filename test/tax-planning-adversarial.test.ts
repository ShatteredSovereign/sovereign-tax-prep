import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBusinessExitScenarios,
  buildEntityComparisonScenarios,
  buildRothConversionScenarios,
  compareTaxScenarios,
  computeQuarterlyEstimates,
  dollars,
  renderPlanningReportHtml,
  type Form1040Input,
} from '../src/index.ts';

function makeBase(overrides: Partial<Form1040Input> = {}): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: {
      firstName: 'Alex',
      lastName: 'Mercer',
      ssn: '111-11-1111',
      dob: '1980-01-01',
      streetAddress: '1 Oak Ave',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    w2s: [{
      employerName: 'Acme',
      employerEin: '72-0000001',
      wagesCents: dollars(120_000),
      federalWithheldCents: dollars(15_000),
      socialSecurityWagesCents: dollars(120_000),
      medicareWagesCents: dollars(120_000),
    }],
    ...overrides,
  };
}

describe('Tax Planning & Estimates Adversarial & Boundary Tests', () => {
  it('handles basis > salePrice capital loss and 0% installment down payment without NaN or crash', () => {
    const lossExit = buildBusinessExitScenarios({
      baseline: makeBase(),
      salePricesCents: [dollars(300_000)],
      stockBasisCents: dollars(800_000),
      assetBasisCents: dollars(800_000),
      depreciationRecaptureCents: dollars(200_000),
      includeAssetSale: true,
      includeInstallmentSale: true,
      installmentYears: 4,
      installmentDownPaymentBps: 0,
      includeQsbsCheck: true,
      qsbsEligible: false,
    });
    const stockRow = lossExit.matrix.scenarios.find((r) => r.id === 'stock-1')!;
    assert.ok(stockRow.advisories.some((a) => a.includes('Capital loss')));
    assert.equal(lossExit.installmentSummary?.cumulativeTaxSavingsCents, 0);

    const zeroDownGain = buildBusinessExitScenarios({
      baseline: makeBase(),
      salePricesCents: [dollars(2_000_000)],
      stockBasisCents: dollars(200_000),
      includeInstallmentSale: true,
      installmentYears: 5,
      installmentDownPaymentBps: 0,
    });
    const instRow = zeroDownGain.matrix.scenarios.find((r) => r.id === 'installment-453')!;
    assert.equal(instRow.deltaTaxVsBaselineCents, 0, '0% down payment means $0 Year-1 installment gain');
    assert.ok((zeroDownGain.installmentSummary?.cumulativeTaxCents ?? 0) > 0);
  });

  it('rejects negative sale prices, invalid installment params, >6 scenarios, duplicate IDs, and NaN/Infinity', () => {
    const base = makeBase();
    assert.throws(() => buildBusinessExitScenarios({
      baseline: base, salePricesCents: [], stockBasisCents: 0,
    }), /at least one/);
    assert.throws(() => buildBusinessExitScenarios({
      baseline: base, salePricesCents: [-dollars(1_000_000)], stockBasisCents: 0,
    }), /positive cents/);
    assert.throws(() => buildBusinessExitScenarios({
      baseline: base, salePricesCents: [dollars(1_000_000)], stockBasisCents: -1,
    }), /non-negative/);
    assert.throws(() => buildBusinessExitScenarios({
      baseline: base, salePricesCents: [dollars(1_000_000)], stockBasisCents: 0,
      includeInstallmentSale: true, installmentYears: 1,
    }), /installmentYears/);
    assert.throws(() => buildBusinessExitScenarios({
      baseline: base, salePricesCents: [dollars(1_000_000)], stockBasisCents: 0,
      includeInstallmentSale: true, installmentDownPaymentBps: 10_001,
    }), /installmentDownPaymentBps/);

    const seven = Array.from({ length: 7 }, (_, i) => ({ id: 's' + String(i), name: 'S', input: base }));
    assert.throws(() => compareTaxScenarios({ baseline: base, scenarios: seven }), /At most 6/);
    assert.throws(() => compareTaxScenarios({
      baseline: base, scenarios: [{ id: '', name: 'Empty', input: base }],
    }), /non-empty/);
    assert.throws(() => compareTaxScenarios({
      baseline: base, scenarios: [{ id: 'dup', name: 'A', input: base }, { id: 'dup', name: 'B', input: base }],
    }), /Duplicate/);

    assert.throws(() => computeQuarterlyEstimates({
      taxYear: 2025, filingStatus: 'single',
      priorYearAgiCents: Number.NaN, priorYearTaxCents: 0, currentYearProjectedTaxCents: 0,
    }), /finite safe integer/);
    assert.throws(() => computeQuarterlyEstimates({
      taxYear: 2025, filingStatus: 'single',
      priorYearAgiCents: 0, priorYearTaxCents: -100, currentYearProjectedTaxCents: 0,
    }), /non-negative/);
    assert.throws(() => computeQuarterlyEstimates({
      taxYear: 2025, filingStatus: 'single',
      priorYearAgiCents: 0, priorYearTaxCents: 0, currentYearProjectedTaxCents: 0,
      annualizedPeriods: [{ quarter: 1, cumulativeIncomeCents: 100 }],
    }), /exactly 4/);
    assert.throws(() => computeQuarterlyEstimates({
      taxYear: 2025, filingStatus: 'single',
      priorYearAgiCents: 0, priorYearTaxCents: 0, currentYearProjectedTaxCents: 0,
      annualizedPeriods: [
        { quarter: 1, cumulativeIncomeCents: 100 },
        { quarter: 1, cumulativeIncomeCents: 100 },
        { quarter: 3, cumulativeIncomeCents: 100 },
        { quarter: 4, cumulativeIncomeCents: 100 },
      ],
    }), /Missing annualized period for Q2/);

    assert.throws(() => buildRothConversionScenarios({
      baseline: base, customAmountsCents: [0],
    }), /positive cents/);
    assert.throws(() => buildRothConversionScenarios({
      baseline: base, traditionalIraBalanceCents: 0,
    }), /positive/);

    assert.throws(() => buildEntityComparisonScenarios({
      baseline: makeBase({ w2s: [] }), netBusinessProfitCents: 0, candidateSalariesCents: [100],
    }), /positive cents/);
    assert.throws(() => buildEntityComparisonScenarios({
      baseline: makeBase({ w2s: [] }), netBusinessProfitCents: dollars(100_000), candidateSalariesCents: [],
    }), /must not be empty/);
    assert.throws(() => buildEntityComparisonScenarios({
      baseline: makeBase({ w2s: [] }), netBusinessProfitCents: dollars(100_000), candidateSalariesCents: [dollars(150_000)],
    }), /<= netBusinessProfitCents/);
  });

  it('escapes HTML/XSS payloads in client name, firm name, scenario names, advisories, and takeaways', () => {
    const xss = '<script>alert("xss")</script>&"\x27';
    const base = makeBase({ w2s: [] }); // zero-income baseline also tests deltaBps === null & effectiveRateBps === 0
    const matrix = compareTaxScenarios({
      baselineName: xss,
      baseline: base,
      scenarios: [{
        id: 'xss-1',
        name: '<img src=x onerror=alert(1)>',
        input: makeBase(),
        advisories: ['Note: ' + xss],
      }],
    });
    assert.equal(matrix.scenarios[0]?.deltaTaxVsBaselineBps, null);
    assert.equal(matrix.baseline.effectiveRateBps, 0);

    const html = renderPlanningReportHtml({
      title: 'Plan ' + xss,
      clientName: xss,
      firmName: xss,
      preparerName: xss,
      matrix,
      warnings: [xss],
      takeaways: [xss],
    });
    assert.ok(!html.includes('<script>alert'));
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  });
});
