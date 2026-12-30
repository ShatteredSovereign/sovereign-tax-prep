/**
 * High-priority CPA entity schedules: Schedule L, M-2 AAA, Form 7203,
 * §705/§752 partner basis, K-1 distributions, and tax-exempt interest.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeForm1065, computeForm1120S, dollars } from '../src/index.ts';

describe('Form 1120-S / 1065 Schedule L, M-2, basis, and K-1 Phase 2 fixes', () => {
  it('ties Schedule L beginning and ending Assets to Liabilities + Equity and flags imbalance', () => {
    const balanced = computeForm1120S({
      taxYear: 2025,
      entityName: 'Bayou Fab LLC',
      ein: '88-1234567',
      grossReceiptsCents: dollars(100_000),
      scheduleLBeginning: {
        cashCents: dollars(20_000),
        otherAssetsCents: dollars(80_000),
        accountsPayableCents: dollars(10_000),
        capitalStockCents: dollars(10_000),
        retainedEarningsCents: dollars(80_000),
      },
      scheduleLEnding: {
        cashCents: dollars(30_000),
        otherAssetsCents: dollars(90_000),
        accountsPayableCents: dollars(15_000),
        capitalStockCents: dollars(10_000),
        retainedEarningsCents: dollars(95_000),
      },
    });
    assert.equal(balanced.scheduleL?.beginning?.totalAssetsCents, dollars(100_000));
    assert.equal(balanced.scheduleL?.beginning?.totalLiabilitiesAndEquityCents, dollars(100_000));
    assert.equal(balanced.scheduleL?.beginning?.balanced, true);
    assert.equal(balanced.scheduleL?.ending?.balanced, true);
    assert.equal(balanced.scheduleL?.balanced, true);

    const unbalanced = computeForm1065({
      taxYear: 2025,
      entityName: 'Out of Balance LP',
      ein: '88-7654321',
      grossReceiptsCents: dollars(50_000),
      scheduleLEnding: {
        totalAssetsCents: dollars(100_000),
        totalLiabilitiesCents: dollars(40_000),
        totalEquityCents: dollars(50_000),
      },
    });
    assert.equal(unbalanced.scheduleL?.ending?.balanced, false);
    assert.equal(unbalanced.scheduleL?.ending?.imbalanceCents, dollars(10_000));
    assert.equal(unbalanced.scheduleL?.balanced, false);
    assert.ok(unbalanced.diagnostics.some((d) => d.code === 'SCHEDULE_L_OUT_OF_BALANCE'));
  });

  it('rolls AAA / OAA / PTI forward under IRC §1368 ordering', () => {
    const res = computeForm1120S({
      taxYear: 2025,
      entityName: 'AAA S-Corp',
      ein: '88-1111111',
      grossReceiptsCents: dollars(80_000),
      otherDeductionsCents: dollars(20_000),
      separatelyStatedInterestCents: dollars(5_000),
      separatelyStatedTaxExemptInterestCents: dollars(2_000),
      nondeductibleExpensesCents: dollars(1_000),
      distributionsCents: dollars(50_000),
      scheduleM2: {
        beginningAaaCents: dollars(10_000),
        beginningOaaCents: dollars(3_000),
        beginningPtiCents: dollars(4_000),
        accumulatedEarningsAndProfitsCents: dollars(8_000),
      },
    });
    // Ordinary income 60,000 + separately stated interest 5,000 - nondeductible 1,000 + beginning 10,000 = 74,000
    assert.equal(res.ordinaryBusinessIncomeCents, dollars(60_000));
    assert.equal(res.scheduleM2?.aaaBeforeDistributionsCents, dollars(74_000));
    assert.equal(res.scheduleM2?.distributionsFromAaaCents, dollars(50_000));
    assert.equal(res.scheduleM2?.endingAaaCents, dollars(24_000));
    assert.equal(res.scheduleM2?.taxExemptIncomeCents, dollars(2_000));
    assert.equal(res.scheduleM2?.endingOaaCents, dollars(5_000));
    assert.equal(res.scheduleM2?.dividendDistributionsCents, 0);
    assert.equal(res.scheduleM2?.endingPtiCents, dollars(4_000));
  });

  it('applies §1368 when distributions exceed AAA and reach AE&P then PTI', () => {
    const res = computeForm1120S({
      taxYear: 2025,
      entityName: 'AEP S-Corp',
      ein: '88-2222222',
      grossReceiptsCents: dollars(10_000),
      distributionsCents: dollars(25_000),
      scheduleM2: {
        beginningAaaCents: dollars(6_000),
        beginningPtiCents: dollars(5_000),
        accumulatedEarningsAndProfitsCents: dollars(8_000),
      },
    });
    // AAA before dist = 6,000 + 10,000 = 16,000; dist 25,000 -> AAA 16,000, AE&P 8,000, PTI 1,000
    assert.equal(res.scheduleM2?.distributionsFromAaaCents, dollars(16_000));
    assert.equal(res.scheduleM2?.dividendDistributionsCents, dollars(8_000));
    assert.equal(res.scheduleM2?.distributionsFromPtiCents, dollars(1_000));
    assert.equal(res.scheduleM2?.endingAaaCents, 0);
    assert.equal(res.scheduleM2?.endingPtiCents, dollars(4_000));
  });

  it('computes Form 7203 stock/debt basis, excess distribution gain, loss limits, and restoration', () => {
    const res = computeForm1120S({
      taxYear: 2025,
      entityName: 'Basis S-Corp',
      ein: '88-3333333',
      grossReceiptsCents: dollars(10_000),
      otherDeductionsCents: dollars(30_000),
      distributionsCents: dollars(12_000),
      owners: [
        {
          name: 'Sole Owner',
          tin: '123-45-6789',
          ownershipBps: 10_000,
          beginningStockBasisCents: dollars(5_000),
          beginningDebtBasisCents: dollars(4_000),
          debtBasisReductionCarryforwardCents: dollars(2_000),
          priorYearSuspendedLossCents: dollars(1_000),
        },
      ],
    });
    const row = res.form7203[0];
    assert.ok(row);
    assert.equal(res.ordinaryBusinessIncomeCents, dollars(-20_000));
    assert.equal(row.excessDistributionGainCents, dollars(7_000)); // dist 12,000 vs basis 5,000
    assert.ok(row.suspendedLossCarryforwardCents > 0);
    assert.equal(row.endingStockBasisCents, 0);

    const restored = computeForm1120S({
      taxYear: 2025,
      entityName: 'Restore S-Corp',
      ein: '88-4444444',
      grossReceiptsCents: dollars(20_000),
      owners: [
        {
          name: 'Sole Owner',
          tin: '123-45-6789',
          ownershipBps: 10_000,
          beginningStockBasisCents: dollars(1_000),
          beginningDebtBasisCents: dollars(3_000),
          debtBasisReductionCarryforwardCents: dollars(2_000),
        },
      ],
    });
    assert.equal(restored.form7203[0]?.debtBasisRestorationCents, dollars(2_000));
    assert.equal(restored.form7203[0]?.endingDebtBasisCents, dollars(5_000));
  });

  it('reduces Form 7203 debt basis for nondeductible expenses after distributions exhaust stock basis (§1367(b)(2)(A))', () => {
    const res = computeForm1120S({
      taxYear: 2026,
      entityName: 'Cascade AI Labs Inc.',
      ein: '87-2201491',
      grossReceiptsCents: 50518599,
      returnsAndAllowancesCents: 373584,
      officerCompensationCents: 10468040,
      salariesAndWagesCents: 12739060,
      rentExpenseCents: 2560000,
      otherDeductionsCents: 17033486,
      nondeductibleExpensesCents: 107060,
      distributionsCents: 12974250,
      owners: [
        {
          name: 'Founder Shareholder',
          tin: '123-45-6789',
          ownershipBps: 10_000,
          beginningStockBasisCents: 2306590,
          beginningDebtBasisCents: 0,
          shareholderLoanAdvancesCents: 1200000,
        },
      ],
      scheduleM2: { beginningAaaCents: 456590 },
    });
    const row = res.form7203[0];
    assert.ok(row);
    assert.equal(row.endingStockBasisCents, 0);
    assert.equal(row.excessDistributionGainCents, 3323231);
    assert.equal(row.nondeductibleExpensesCents, 107060);
    assert.equal(row.endingDebtBasisCents, 1092940);
  });

  it('tracks §705/§752 partner basis, §731 gain, and §704(d) suspended losses', () => {
    const res = computeForm1065({
      taxYear: 2025,
      entityName: 'Basis LP',
      ein: '88-5555555',
      grossReceiptsCents: dollars(10_000),
      otherDeductionsCents: dollars(40_000),
      owners: [
        {
          name: 'GP',
          tin: '111-11-1111',
          ownershipBps: 6000,
          generalPartner: true,
          beginningOutsideBasisCents: dollars(8_000),
          capitalContributionsCents: dollars(2_000),
          beginningRecourseLiabilitiesShareCents: dollars(1_000),
          recourseLiabilitiesShareCents: dollars(3_000),
          nonrecourseLiabilitiesShareCents: dollars(4_000),
          qualifiedNonrecourseLiabilitiesShareCents: dollars(5_000),
          distributionsCents: dollars(25_000),
        },
        {
          name: 'LP',
          tin: '222-22-2222',
          ownershipBps: 4000,
          generalPartner: false,
          beginningOutsideBasisCents: dollars(6_000),
          distributionsCents: dollars(1_000),
        },
      ],
    });
    const gp = res.partnerBasis[0];
    assert.ok(gp);
    assert.equal(gp.liabilityShareIncreaseCents, dollars(11_000)); // 3+4+5 - 1
    assert.equal(gp.recourseLiabilitiesShareCents, dollars(3_000));
    assert.equal(gp.qualifiedNonrecourseLiabilitiesShareCents, dollars(5_000));
    assert.ok(gp.excessDistributionGainCents > 0);
    assert.equal(gp.endingOutsideBasisCents, 0);
    const lp = res.partnerBasis[1];
    assert.ok(lp);
    assert.ok(lp.suspendedLossCarryforwardCents > 0);
    assert.equal(lp.endingOutsideBasisCents, 0);
  });

  it('keeps 1120-S K-1 Box 16D distributions and never mixes tax-exempt interest into Box 4', () => {
    const res = computeForm1120S({
      taxYear: 2025,
      entityName: 'Dist S-Corp',
      ein: '88-6666666',
      grossReceiptsCents: dollars(50_000),
      separatelyStatedInterestCents: dollars(1_000),
      separatelyStatedTaxExemptInterestCents: dollars(800),
      distributionsCents: dollars(32_000),
      owners: [
        { name: 'A', tin: '123-45-6789', ownershipBps: 6000, distributionsCents: dollars(12_000) },
        { name: 'B', tin: '234-56-7890', ownershipBps: 4000, distributionsCents: dollars(20_000) },
      ],
    });
    assert.equal(res.k1s[0]?.distributionsCents, dollars(12_000));
    assert.equal(res.k1s[1]?.distributionsCents, dollars(20_000));
    assert.equal(res.k1s[0]?.interestIncomeCents, dollars(600));
    assert.equal(res.k1s[0]?.taxExemptInterestCents, dollars(480));
    assert.equal(res.k1s[1]?.taxExemptInterestCents, dollars(320));
  });

  it('reports 1065 actual per-partner Box 19A distributions and falls back to pro-rata only for aggregates', () => {
    const actual = computeForm1065({
      taxYear: 2025,
      entityName: 'Actual Dist LP',
      ein: '88-7777777',
      grossReceiptsCents: dollars(40_000),
      separatelyStatedInterestCents: dollars(500),
      separatelyStatedTaxExemptInterestCents: dollars(1_000),
      distributionsCents: dollars(16_000),
      owners: [
        { name: 'P60', tin: '111-11-1111', ownershipBps: 6000, distributionsCents: dollars(10_000) },
        { name: 'P40', tin: '222-22-2222', ownershipBps: 4000, distributionsCents: dollars(6_000) },
      ],
    });
    assert.equal(actual.k1s[0]?.distributionsCents, dollars(10_000));
    assert.equal(actual.k1s[1]?.distributionsCents, dollars(6_000));
    assert.equal(actual.k1s[0]?.interestIncomeCents, dollars(300));
    assert.equal(actual.k1s[0]?.taxExemptInterestCents, dollars(600));
    assert.equal(actual.k1s[1]?.taxExemptInterestCents, dollars(400));

    const prorata = computeForm1065({
      taxYear: 2025,
      entityName: 'Pro Rata LP',
      ein: '88-8888888',
      grossReceiptsCents: dollars(40_000),
      distributionsCents: dollars(16_000),
      owners: [
        { name: 'P60', tin: '111-11-1111', ownershipBps: 6000 },
        { name: 'P40', tin: '222-22-2222', ownershipBps: 4000 },
      ],
    });
    assert.equal(prorata.k1s[0]?.distributionsCents, dollars(9_600));
    assert.equal(prorata.k1s[1]?.distributionsCents, dollars(6_400));
  });
});
