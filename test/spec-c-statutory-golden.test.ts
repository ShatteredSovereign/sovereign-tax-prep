/**
 * Golden statutory tests for Spec C CPA-audit items:
 * CTC $2,200, QBI reduced by half of SE tax, TY2025/TY2026 standard deductions, LA IT-540 3.00%.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRateBps,
  computeForm1040,
  computeScheduleSe,
  dollars,
  getFederalTaxPack,
  getStatePlugin,
  roundToDollarCents,
  type Form1040Input,
} from '../src/index.ts';

const TAXPAYER = {
  firstName: 'Golden',
  lastName: 'Filer',
  ssn: '123-45-6789',
  dob: '1990-04-15',
  streetAddress: '100 Main St',
  city: 'Lake Charles',
  state: 'LA',
  zip: '70601',
};

function w2Return(taxYear: 2024 | 2025 | 2026, wages: number, extras: Partial<Form1040Input> = {}): Form1040Input {
  return {
    taxYear,
    filingStatus: 'single',
    filingMode: 'diy',
    taxpayer: TAXPAYER,
    w2s: [{
      employerName: 'Employer',
      employerEin: '72-1234567',
      wagesCents: dollars(wages),
      federalWithheldCents: dollars(8_000),
      socialSecurityWagesCents: dollars(wages),
      medicareWagesCents: dollars(wages),
    }],
    ...extras,
  };
}

describe('Spec C golden statutory amounts (CTC $2,200, QBI half-SE, std deduction, LA 3.00%)', () => {
  it('uses $2,200 CTC per qualifying child for TY2025 and TY2026, and $2,000 for TY2024', () => {
    assert.equal(getFederalTaxPack(2024).ctcPerChildCents, dollars(2_000));
    assert.equal(getFederalTaxPack(2025).ctcPerChildCents, dollars(2_200));
    assert.equal(getFederalTaxPack(2026).ctcPerChildCents, dollars(2_200));

    const child = {
      firstName: 'Kid', lastName: 'Filer', ssn: '345-67-8901', relationship: 'child',
      ageAtYearEnd: 8, qualifyingChildForCtc: true,
    };
    const ty2025 = computeForm1040(w2Return(2025, 80_000, { dependents: [child] }));
    const ty2026 = computeForm1040(w2Return(2026, 80_000, { dependents: [child] }));
    const ty2024 = computeForm1040(w2Return(2024, 80_000, { dependents: [child] }));
    assert.equal(ty2025.childTaxCreditNonrefundableCents, dollars(2_200));
    assert.equal(ty2026.childTaxCreditNonrefundableCents, dollars(2_200));
    assert.equal(ty2024.childTaxCreditNonrefundableCents, dollars(2_000));
  });

  it('reduces QBI by one-half of SE tax before the 20% Form 8995 calculation', () => {
    const pack = getFederalTaxPack(2025);
    const profit = dollars(50_000);
    const se = computeScheduleSe(profit, 0, pack);
    assert.ok(se.deductibleHalfCents > 0);
    const reducedQbi = profit - se.deductibleHalfCents;
    const expectedDeduction = roundToDollarCents(applyRateBps(reducedQbi, 2_000));
    const unreducedDeduction = roundToDollarCents(applyRateBps(profit, 2_000));

    const res = computeForm1040({
      taxYear: 2025,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: TAXPAYER,
      w2s: [{
        employerName: 'Employer', employerEin: '72-1234567', wagesCents: dollars(90_000),
        federalWithheldCents: dollars(12_000), socialSecurityWagesCents: dollars(90_000), medicareWagesCents: dollars(90_000),
      }],
      scheduleC: [{
        businessName: 'Golden LLC', principalBusinessCode: '541511',
        grossReceiptsCents: profit, operatingExpensesCents: 0,
      }],
    });
    assert.equal(res.scheduleCNetProfitCents, profit);
    assert.equal(res.deductibleHalfSeTaxCents, se.deductibleHalfCents);
    assert.equal(res.qbiDeductionCents, expectedDeduction);
    assert.ok(res.qbiDeductionCents < unreducedDeduction);
  });

  it('further reduces QBI by deductible SE health insurance and SE retirement contributions', () => {
    const pack = getFederalTaxPack(2025);
    const profit = dollars(50_000);
    const health = dollars(2_000);
    const retirement = dollars(3_000);
    const se = computeScheduleSe(profit, 0, pack);
    const reducedQbi = profit - se.deductibleHalfCents - health - retirement;
    const expectedDeduction = roundToDollarCents(applyRateBps(reducedQbi, 2_000));

    const res = computeForm1040({
      taxYear: 2025,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: TAXPAYER,
      w2s: [{
        employerName: 'Employer', employerEin: '72-1234567', wagesCents: dollars(90_000),
        federalWithheldCents: dollars(12_000), socialSecurityWagesCents: dollars(90_000), medicareWagesCents: dollars(90_000),
      }],
      scheduleC: [{
        businessName: 'Golden LLC', principalBusinessCode: '541511',
        grossReceiptsCents: profit, operatingExpensesCents: 0,
      }],
      selfEmployedHealthInsuranceCents: health,
      selfEmployedRetirementPlanCents: retirement,
    });
    assert.equal(res.agiCents, dollars(90_000) + profit - se.deductibleHalfCents - health - retirement);
    assert.equal(res.qbiDeductionCents, expectedDeduction);
  });

  it('uses post-OBBBA TY2025 and TY2026 Form 1040 standard deductions', () => {
    const ty2025Single = computeForm1040(w2Return(2025, 40_000));
    const ty2025Mfj = computeForm1040({
      ...w2Return(2025, 40_000),
      filingStatus: 'mfj',
      spouse: { ...TAXPAYER, firstName: 'Spouse', ssn: '234-56-7890' },
    });
    const ty2025Hoh = computeForm1040({ ...w2Return(2025, 40_000), filingStatus: 'hoh' });
    assert.equal(ty2025Single.standardDeductionCents, dollars(15_750));
    assert.equal(ty2025Mfj.standardDeductionCents, dollars(31_500));
    assert.equal(ty2025Hoh.standardDeductionCents, dollars(23_625));

    const ty2026Single = computeForm1040(w2Return(2026, 40_000));
    const ty2026Mfj = computeForm1040({
      ...w2Return(2026, 40_000),
      filingStatus: 'mfj',
      spouse: { ...TAXPAYER, firstName: 'Spouse', ssn: '234-56-7890' },
    });
    const ty2026Hoh = computeForm1040({ ...w2Return(2026, 40_000), filingStatus: 'hoh' });
    assert.equal(ty2026Single.standardDeductionCents, dollars(16_100));
    assert.equal(ty2026Mfj.standardDeductionCents, dollars(32_200));
    assert.equal(ty2026Hoh.standardDeductionCents, dollars(24_150));
  });

  it('computes LA Form IT-540 at 3.00% with TY2026 $12,875 / $25,750 standard deduction', () => {
    const la = getStatePlugin('LA');
    const singleFed = computeForm1040(w2Return(2026, 90_000));
    const single = la.computeIndividual({ taxYear: 2026, filingStatus: 'single', federal: singleFed });
    assert.equal(single.stateDeductionCents, dollars(12_875));
    assert.equal(single.stateTaxCents, applyRateBps(singleFed.agiCents - dollars(12_875), 300));
    assert.notEqual(single.stateTaxCents, applyRateBps(singleFed.agiCents - dollars(12_875), 309));

    const mfjFed = computeForm1040({
      ...w2Return(2026, 125_000),
      filingStatus: 'mfj',
      spouse: { ...TAXPAYER, firstName: 'Spouse', ssn: '234-56-7890' },
    });
    const mfj = la.computeIndividual({ taxYear: 2026, filingStatus: 'mfj', federal: mfjFed });
    assert.equal(mfj.stateDeductionCents, dollars(25_750));
    assert.equal(mfj.stateTaxCents, applyRateBps(mfjFed.agiCents - dollars(25_750), 300));
  });
});
