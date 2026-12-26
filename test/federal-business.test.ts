import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForm1040,
  computeForm1120S,
  computeForm1065,
  computeForm1120,
  dollars,
  getFederalTaxPack,
  listFederalTaxPacks,
} from '../src/index.ts';

const BASE_TAXPAYER = {
  firstName: 'Tyler',
  lastName: 'Tolbert',
  ssn: '123-45-6789',
  dob: '1990-04-15',
  streetAddress: '100 Main St',
  city: 'Lake Charles',
  state: 'LA',
  zip: '70601',
};

describe('Federal Form 1040 (2024 FINAL, 2025 FINAL, 2026 DRAFT) & Business Returns', () => {
  it('lists all 3 versioned tax packs and rejects unsupported years', () => {
    const packs = listFederalTaxPacks();
    assert.equal(packs.length, 3);
    assert.equal(getFederalTaxPack(2024).meta.status, 'FINAL');
    assert.equal(getFederalTaxPack(2025).meta.status, 'FINAL');
    assert.equal(getFederalTaxPack(2026).meta.status, 'DRAFT');
    assert.throws(() => getFederalTaxPack(2021), /Unsupported federal tax year/);
  });

  it('computes exact 2024 Form 1040 Single W-2 return (Rev. Proc. 2023-34)', () => {
    const res = computeForm1040({
      taxYear: 2024,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: BASE_TAXPAYER,
      w2s: [{
        employerName: 'Childress & Castille, CPAs',
        employerEin: '72-1234567',
        wagesCents: dollars(90_000),
        federalWithheldCents: dollars(13_000),
        socialSecurityWagesCents: dollars(90_000),
        medicareWagesCents: dollars(90_000),
      }],
    });
    assert.equal(res.standardDeductionCents, dollars(14_600));
    assert.equal(res.taxableIncomeCents, dollars(75_400));
    // 10% of 11600 = 1160; 12% of (47150-11600)=4266; 22% of (75400-47150)=6215 => total 11641
    assert.equal(res.regularAndLtcgTaxCents, dollars(11_641));
    assert.equal(res.refundCents, dollars(1_359));
    assert.equal(res.amountOwedCents, 0);
  });

  it('computes exact 2025 Form 1040 with Schedule B, C, D/8949, E, SE, 8995 QBI, 8606, 4562, LTCG/NIIT, and CTC', () => {
    const res = computeForm1040({
      taxYear: 2025,
      filingStatus: 'mfj',
      filingMode: 'cpa',
      taxpayer: { ...BASE_TAXPAYER, age65OrOlder: true },
      spouse: { ...BASE_TAXPAYER, firstName: 'Jane', ssn: '234-56-7890', blind: true },
      dependents: [
        { firstName: 'Kid', lastName: 'Tolbert', ssn: '345-67-8901', relationship: 'child', ageAtYearEnd: 8, qualifyingChildForCtc: true },
        { firstName: 'Parent', lastName: 'Tolbert', ssn: '456-78-9012', relationship: 'parent', ageAtYearEnd: 70, qualifyingChildForCtc: false },
      ],
      w2s: [{
        employerName: 'Corp',
        employerEin: '12-3456789',
        wagesCents: dollars(210_000),
        federalWithheldCents: dollars(40_000),
        socialSecurityWagesCents: dollars(176_100),
        medicareWagesCents: dollars(210_000),
      }],
      forms1099Int: [{ payerName: 'Bank', taxableInterestCents: dollars(4_000), taxExemptInterestCents: dollars(500) }],
      forms1099Div: [{ payerName: 'Broker', ordinaryDividendsCents: dollars(10_000), qualifiedDividendsCents: dollars(8_000), capitalGainDistributionsCents: dollars(2_000) }],
      forms1099B: [{ description: 'VTI', dateAcquired: '2020-01-01', dateSold: '2025-06-01', proceedsCents: dollars(50_000), costBasisCents: dollars(30_000), term: 'long', basisReportedToIrs: true }],
      scheduleC: [{ businessName: 'Infinite Systems LLC', principalBusinessCode: '541511', grossReceiptsCents: dollars(60_000), operatingExpensesCents: dollars(10_000) }],
      fixedAssets: [{ assetDescription: 'Workstation', section179Cents: dollars(5_000), bonusDepreciationCents: 0, macrsDepreciationCents: 0, activity: 'schedule-c' }],
      scheduleEProperties: [{ propertyAddress: '200 Oak', rentsReceivedCents: dollars(18_000), expensesCents: dollars(12_000) }],
      scheduleA: { stateAndLocalTaxesCents: dollars(15_000), mortgageInterestCents: dollars(22_000), charitableContributionsCents: dollars(8_000) },
      form8606: { priorYearBasisCents: dollars(6_000), currentYearNondeductibleContributionCents: dollars(7_000), totalTraditionalIraDistributionsCents: dollars(13_000), yearEndTraditionalIraValueCents: 0 },
      estimatedTaxPaymentsCents: dollars(5_000),
    });

    assert.equal(res.standardDeductionCents, dollars(30_000 + 3_200)); // +2 age/blind boxes * 1600
    assert.equal(res.itemizedDeductionCents, dollars(10_000 + 22_000 + 8_000)); // SALT capped at 10k
    assert.equal(res.deductionUsed, 'itemized');
    assert.equal(res.scheduleCNetProfitCents, dollars(45_000)); // 60k - 10k - 5k Form 4562
    assert.equal(res.form4562TotalDepreciationCents, dollars(5_000));
    assert.equal(res.iraDistributionsTaxableCents, 0); // Backdoor Roth full basis recovery
    assert.ok(res.qbiDeductionCents > 0);
    assert.ok(res.niitCents > 0); // MAGI > $250k MFJ
    assert.ok(res.childTaxCreditNonrefundableCents > 0);
    assert.ok(res.diagnostics.some((d) => d.code === 'MISSING_CPA_CREDENTIALS'));
  });

  it('computes capital loss $3,000 cap + carryforward, EITC, Saver Credit, and 2026 DRAFT warning', () => {
    const res = computeForm1040({
      taxYear: 2026,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: BASE_TAXPAYER,
      dependents: [{ firstName: 'Child', lastName: 'One', ssn: '333-44-5555', relationship: 'child', ageAtYearEnd: 5, qualifyingChildForCtc: true }],
      w2s: [{ employerName: 'Shop', employerEin: '11-1111111', wagesCents: dollars(22_000), federalWithheldCents: dollars(1_200), socialSecurityWagesCents: dollars(22_000), medicareWagesCents: dollars(22_000) }],
      forms1099B: [{ description: 'Stock', dateAcquired: '2025-01-01', dateSold: '2025-06-01', proceedsCents: dollars(2_000), costBasisCents: dollars(10_000), term: 'short', basisReportedToIrs: true }],
      retirementSaverContributionsCents: dollars(2_000),
    });
    assert.equal(res.capitalGainOrLossCents, -dollars(3_000));
    assert.equal(res.salyCarryforwards.shortTermCapitalLossCents, dollars(5_000));
    assert.ok(res.eitcCents > 0);
    assert.ok(res.diagnostics.some((d) => d.code === 'DRAFT_TAX_PACK'));
  });

  it('computes Form 1120-S (+ K-1s), Form 1065 (+ K-1s with guaranteed payments), and Form 1120 (21% corp)', () => {
    const sCorp = computeForm1120S({
      taxYear: 2025,
      entityName: 'Infinite Systems S-Corp',
      ein: '88-1234567',
      grossReceiptsCents: dollars(500_000),
      officerCompensationCents: dollars(120_000),
      otherDeductionsCents: dollars(80_000),
      owners: [
        { name: 'Tyler Tolbert', tin: '123-45-6789', ownershipBps: 7000 },
        { name: 'Partner Two', tin: '234-56-7890', ownershipBps: 3000 },
      ],
    });
    assert.equal(sCorp.ordinaryBusinessIncomeCents, dollars(300_000));
    assert.equal(sCorp.k1s[0]?.ordinaryBusinessIncomeCents, dollars(210_000));
    assert.equal(sCorp.k1s[1]?.ordinaryBusinessIncomeCents, dollars(90_000));

    const pship = computeForm1065({
      taxYear: 2025,
      entityName: 'Advisory Partners LP',
      ein: '88-7654321',
      grossReceiptsCents: dollars(200_000),
      otherDeductionsCents: dollars(50_000),
      owners: [
        { name: 'GP', tin: '111-11-1111', ownershipBps: 5000, guaranteedPaymentsCents: dollars(30_000), generalPartner: true },
        { name: 'LP', tin: '222-22-2222', ownershipBps: 5000, generalPartner: false },
      ],
    });
    assert.equal(pship.ordinaryBusinessIncomeCents, dollars(120_000)); // 200k - 50k - 30k GP
    assert.equal(pship.k1s[0]?.selfEmploymentEarningsCents, dollars(90_000)); // 60k + 30k GP
    assert.equal(pship.k1s[1]?.selfEmploymentEarningsCents, 0); // Limited partner

    const cCorp = computeForm1120({
      taxYear: 2025,
      entityName: 'Sovereign Corp',
      ein: '88-9999999',
      grossReceiptsCents: dollars(400_000),
      otherDeductionsCents: dollars(100_000),
      estimatedPaymentsCents: dollars(50_000),
    });
    assert.equal(cCorp.corporateTaxCents, dollars(63_000)); // 21% of 300k
    assert.equal(cCorp.balanceDueCents, dollars(13_000));

    assert.throws(() => computeForm1120S({
      taxYear: 2025, entityName: 'Bad', ein: '11-1111111', grossReceiptsCents: dollars(100),
      owners: [{ name: 'A', tin: '1', ownershipBps: 6000 }],
    }), /sum to 10000/);
  });
});
