import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dollars } from '../src/core/money.ts';
import { computeForm1040 } from '../src/federal/form1040.ts';
import { investmentWorksheet } from '../src/federal/form-8960.ts';
import { investmentEntries } from '../src/federal/investment-adjustments.ts';
import type { Form1040Input } from '../src/federal/types.ts';
import { runEntityFlowThroughPlanning } from '../src/planning/flow-through.ts';
import { mergeK1IntoOwner1040 } from '../src/planning/flow-through-merge.ts';
import type { LinkedEntityProfile, LinkedOwnerProfile } from '../src/planning/flow-through-types.ts';
import { renderInvestmentAdjustments } from '../src/ui/irs-8960.ts';
import { sampleWorkstation1040 } from '../src/workpapers/sample.ts';
import { buildScheduleBWorksheet } from '../src/worksheets/builders-1040-schedules.ts';

const base: Form1040Input = {
  taxYear: 2025, filingStatus: 'single', filingMode: 'cpa', taxpayer: sampleWorkstation1040().taxpayer,
  otherIncomeCents: dollars(290_000),
};
const k1 = { entityName: 'Sample LLC', entityEin: '12-3456789', entityType: '1065' as const, ordinaryBusinessIncomeCents: 0 };
const owner: LinkedOwnerProfile = {
  ownerId: 'demo', ownerName: 'Demo', ownershipBps: 10_000, isActiveMaterialParticipant: false,
  estimateProfile: { priorYearAgiCents: dollars(240_000), priorYearTaxCents: dollars(50_000) },
  individualBaseline: {
    ...base,
    scheduleEProperties: [{ propertyAddress: 'Unit A', rentsReceivedCents: 0, expensesCents: dollars(10_000), passiveActivity: true }],
    priorYearSaly: { passiveActivityLossCarryforwardCents: dollars(5_000) },
  },
};

function project(ordinary: number, profile = owner, entityType: '1065' | '1120-S' = '1120-S') {
  const entity: LinkedEntityProfile = {
    entityId: 'example', entityName: 'Studio', entityType, taxYear: 2025,
    baseline: { ordinaryBusinessIncomeCents: dollars(ordinary) },
  };
  const { baseline } = runEntityFlowThroughPlanning({ entity, owners: [profile], scenarios: [] });
  const result = baseline.owners[0]!;
  const merged = mergeK1IntoOwner1040(entity, profile, result.k1);
  const lines = investmentWorksheet(merged, result.federal);
  assert.equal(result.effectiveFederalTaxCents, result.federal.totalTaxCents);
  assert.equal(result.effectiveNiitCents, result.federal.niitCents);
  assert.equal(baseline.groupTotals.totalNiitCents, result.federal.niitCents);
  assert.equal(lines['17'], result.federal.niitCents);
  return { result, lines, merged };
}

describe('Investment income after activity limits', () => {
  it('shows signed Schedule C, E and F income and excludes active businesses once', () => {
    const input = {
      ...base,
      scheduleC: [{ businessName: 'Studio', principalBusinessCode: '541611', grossReceiptsCents: dollars(10_000), operatingExpensesCents: 0 }],
      scheduleF: { farmName: 'Farm', principalProduct: 'Hay', grossFarmIncomeCents: 0, totalFarmExpensesCents: dollars(3_000) },
      scheduleK1s: [{ ...k1, ordinaryBusinessIncomeCents: dollars(-2_000), netRentalIncomeCents: dollars(1_000) }],
      forms1099Int: [{ payerName: 'Bank', taxableInterestCents: dollars(10_000) }],
      investmentAdjustments: { '4b': dollars(-500) },
    };
    const result = computeForm1040(input);
    const lines = investmentWorksheet(input, result);
    assert.equal(lines['4a'], dollars(6_000));
    assert.equal(lines['4b'], dollars(-5_500));
    assert.equal(lines['4c'], dollars(500));
    assert.equal(lines['17'], dollars(399));
    assert.equal(result.niitCents, lines['17']);
    assert.match(renderInvestmentAdjustments(), /already excludes Schedule C and F/);
  });

  it('includes qualified K-1 dividends in the ordinary total exactly once on the return and worksheet', () => {
    const input = { ...base, scheduleK1s: [
      { ...k1, qualifiedDividendsCents: dollars(1_000) },
      { ...k1, ordinaryDividendsCents: dollars(4_000), qualifiedDividendsCents: dollars(3_000) },
      { ...k1, ordinaryDividendsCents: dollars(2_000) },
    ], forms1099Div: [{ payerName: 'Fund', ordinaryDividendsCents: dollars(3_000), qualifiedDividendsCents: dollars(1_000) }] };
    const result = computeForm1040(input);
    assert.equal(result.qualifiedDividendsCents, dollars(5_000));
    assert.equal(result.ordinaryDividendsCents, dollars(10_000));
    assert.equal(result.agiCents, dollars(300_000));
    assert.equal(buildScheduleBWorksheet(input, new Map()).computedTotalCents, dollars(10_000));
    assert.equal(investmentWorksheet(input, result)['2'], dollars(10_000));
    assert.equal(result.niitCents, dollars(380));
  });

  it('rejects inconsistent dividends and malformed adjustment maps', () => {
    for (const [ordinary, qualified] of [[1, 2], [0, -1], [-1, 0], [1.5, 1], [1, Number.NaN]] as const) {
      assert.throws(() => computeForm1040({ ...base, scheduleK1s: [
        { ...k1, ordinaryDividendsCents: ordinary, qualifiedDividendsCents: qualified },
      ] }), /dividends/);
    }
    for (const bad of [null, [], '0', { unknown: 0 }, { '9c': -10 }]) {
      assert.throws(() => investmentEntries(bad), /Form 8960/);
    }
  });

  it('applies both current and suspended losses before the additional investment tax', () => {
    const { result, lines } = project(20_000);
    assert.equal(result.federal.agiCents, dollars(295_000));
    assert.equal(result.federal.form8582DisallowedLossCents, 0);
    assert.equal(lines['4c'], dollars(5_000));
    assert.equal(result.effectiveNiitCents, dollars(190));
    assert.equal(result.passiveK1NiitDeltaCents, dollars(190));
  });

  it('keeps unabsorbed losses suspended even for negative K-1 inputs', () => {
    for (const ordinary of [10_000, -10_000]) {
      const { result } = project(ordinary);
      assert.equal(result.federal.agiCents, base.otherIncomeCents);
      assert.equal(result.federal.form8582DisallowedLossCents, dollars(15_000 - ordinary));
      assert.equal(result.passiveK1NiitDeltaCents, 0);
      assert.equal(result.effectiveNiitCents, 0);
    }
  });

  it('keeps service payments out of the passive pool and leaves active ordinary amounts excluded', () => {
    const partner = { ...owner, guaranteedPaymentCents: dollars(5_000) };
    const passive = project(15_000, partner, '1065');
    assert.equal(passive.result.federal.form8582DisallowedLossCents, dollars(5_000));
    assert.equal(passive.lines['4a'], dollars(5_000));
    assert.equal(passive.lines['4b'], dollars(-5_000));
    assert.equal(passive.lines['4c'], 0);
    assert.ok(passive.result.federal.selfEmploymentTaxCents > 0);
    const active = project(15_000, { ...partner, isActiveMaterialParticipant: true }, '1065');
    assert.equal(active.result.federal.form8582DisallowedLossCents, dollars(15_000));
    assert.equal(active.lines['4a'], dollars(15_000));
    assert.equal(active.lines['4b'], dollars(-15_000));
    assert.equal(active.lines['4c'], 0);
    assert.equal(project(10_000, owner, '1065').result.effectiveNiitCents, 0);
  });

  it('limits the additional tax to the change in actual NIIT with other investment income', () => {
    const profile = { ...owner, individualBaseline: {
      ...base, otherIncomeCents: dollars(199_000),
      forms1099Int: [{ payerName: 'Bank', taxableInterestCents: dollars(2_000) }],
    } };
    const { result, lines } = project(3_000, profile);
    assert.equal(lines['16'], dollars(4_000));
    assert.equal(result.effectiveNiitCents, dollars(152));
    assert.equal(result.passiveK1NiitDeltaCents, dollars(114));
  });
});
