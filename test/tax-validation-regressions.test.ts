import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeForm1040, dollars } from '../src/index.ts';
import type { Form1040Input } from '../src/federal/types.ts';

function baseInput(overrides: Partial<Form1040Input> = {}): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: {
      firstName: 'Alex',
      lastName: 'Tester',
      ssn: '123-45-6789',
      dob: '1990-01-01',
      streetAddress: '100 Main St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70607',
    },
    ...overrides,
  };
}

describe('Tax validation regressions: Form 1099-DIV Box 5 QBI, Form 8582 prior-year PAL, Schedule D carryover', () => {
  it('computes 20% QBI deduction on Form 1099-DIV Box 5 Section 199A dividends net of prior-year QBI loss', () => {
    const res = computeForm1040(baseInput({
      taxYear: 2024,
      w2s: [{
        employerName: 'Firm LLC',
        employerEin: '12-3456789',
        wagesCents: dollars(87_261),
        federalWithheldCents: dollars(10_997),
        socialSecurityWagesCents: dollars(89_968),
        medicareWagesCents: dollars(90_000),
      }],
      forms1099Div: [{
        payerName: 'Brokerage',
        ordinaryDividendsCents: dollars(1_161),
        qualifiedDividendsCents: dollars(717),
        section199ADividendsCents: dollars(35),
      }],
      priorYearSaly: { qbiLossCarryforwardCents: dollars(23) },
    }));
    assert.equal(res.qbiDeductionCents, dollars(2));
    assert.equal(res.salyCarryforwards.qbiLossCents, 0);
  });

  it('carries forward negative Schedule C QBI loss and preserves positive 1099-DIV Box 5 REIT deduction separately', () => {
    const res = computeForm1040(baseInput({
      taxYear: 2026,
      w2s: [{
        employerName: 'Firm LLC',
        employerEin: '12-3456789',
        wagesCents: dollars(80_000),
        federalWithheldCents: dollars(8_000),
        socialSecurityWagesCents: dollars(80_000),
        medicareWagesCents: dollars(80_000),
      }],
      forms1099Div: [{
        payerName: 'Brokerage',
        ordinaryDividendsCents: dollars(500),
        qualifiedDividendsCents: 0,
        section199ADividendsCents: dollars(500),
      }],
      scheduleC: [{
        businessName: 'Startup LLC',
        principalBusinessCode: '541511',
        grossReceiptsCents: 0,
        operatingExpensesCents: 2_367_291,
      }],
      fixedAssets: [{
        assetDescription: 'Workstation',
        activity: 'schedule-c',
        section179Cents: 0,
        bonusDepreciationCents: 952_856,
        macrsDepreciationCents: 0,
      }],
    }));
    assert.equal(res.scheduleCNetProfitCents, -3_320_147);
    assert.equal(res.qbiDeductionCents, dollars(100));
    assert.equal(res.salyCarryforwards.qbiLossCents, 3_320_147);
  });

  it('does not add prior-year suspended PAL into current-year Schedule E / AGI (IRC §469)', () => {
    const res = computeForm1040(baseInput({
      w2s: [{
        employerName: 'Firm LLC',
        employerEin: '12-3456789',
        wagesCents: dollars(50_000),
        federalWithheldCents: dollars(5_000),
        socialSecurityWagesCents: dollars(50_000),
        medicareWagesCents: dollars(50_000),
      }],
      scheduleK1s: [{
        entityName: 'PTP LP',
        entityEin: '12-3458219',
        entityType: '1065',
        ordinaryBusinessIncomeCents: dollars(-78),
        passiveActivity: true,
      }],
      priorYearSaly: { passiveActivityLossCarryforwardCents: dollars(9) },
    }));
    assert.equal(res.scheduleENetIncomeCents, 0);
    assert.equal(res.agiCents, dollars(50_000));
    assert.equal(res.form8582DisallowedLossCents, dollars(87));
    assert.equal(res.salyCarryforwards.passiveActivityLossCents, dollars(87));
  });

  it('releases prior-year suspended PAL against current-year passive income on Schedule E / AGI', () => {
    const res = computeForm1040(baseInput({
      w2s: [{
        employerName: 'Firm LLC',
        employerEin: '12-3456789',
        wagesCents: dollars(50_000),
        federalWithheldCents: dollars(5_000),
        socialSecurityWagesCents: dollars(50_000),
        medicareWagesCents: dollars(50_000),
      }],
      scheduleK1s: [{
        entityName: 'PTP LP',
        entityEin: '12-3458219',
        entityType: '1065',
        ordinaryBusinessIncomeCents: dollars(100),
        passiveActivity: true,
      }],
      priorYearSaly: { passiveActivityLossCarryforwardCents: dollars(40) },
    }));
    assert.equal(res.scheduleENetIncomeCents, dollars(60));
    assert.equal(res.agiCents, dollars(50_060));
    assert.equal(res.form8582DisallowedLossCents, 0);
    assert.equal(res.salyCarryforwards.passiveActivityLossCents, 0);
  });

  it('computes zero ST capital loss carryforward when net LT gain + Line 7 fully absorb ST loss', () => {
    const res = computeForm1040(baseInput({
      forms1099B: [
        { description: 'ST lot', dateAcquired: '2025-01-10', dateSold: '2025-06-10', proceedsCents: 1_737_662, costBasisCents: 1_973_402, washSaleDisallowedCents: 22_926, term: 'short', basisReportedToIrs: true },
        { description: 'LT lot', dateAcquired: '2023-01-10', dateSold: '2025-06-10', proceedsCents: 926_867, costBasisCents: 696_350, washSaleDisallowedCents: 18_785, term: 'long', basisReportedToIrs: true },
      ],
      forms1099Div: [{
        payerName: 'Brokerage',
        ordinaryDividendsCents: 0,
        qualifiedDividendsCents: 0,
        capitalGainDistributionsCents: 25_516,
      }],
      priorYearSaly: { longTermCapitalLossCarryforwardCents: dollars(1_265) },
    }));
    assert.equal(res.capitalGainOrLossCents, -64_496);
    assert.equal(res.salyCarryforwards.shortTermCapitalLossCents, 0);
    assert.equal(res.salyCarryforwards.longTermCapitalLossCents, 0);
  });

  it('offsets ST loss by net LT gain before applying $3,000 limit when excess loss remains', () => {
    const res = computeForm1040(baseInput({
      forms1099B: [
        { description: 'ST loss', dateAcquired: '2025-01-10', dateSold: '2025-06-10', proceedsCents: dollars(5_000), costBasisCents: dollars(10_000), term: 'short', basisReportedToIrs: true },
        { description: 'LT gain', dateAcquired: '2022-01-10', dateSold: '2025-06-10', proceedsCents: dollars(6_000), costBasisCents: dollars(5_000), term: 'long', basisReportedToIrs: true },
      ],
    }));
    assert.equal(res.capitalGainOrLossCents, dollars(-3_000));
    assert.equal(res.salyCarryforwards.shortTermCapitalLossCents, dollars(1_000));
    assert.equal(res.salyCarryforwards.longTermCapitalLossCents, 0);
  });
});
