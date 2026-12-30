import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForm1040,
  computeForeignTaxCredit,
  computeIrsTaxTableTax,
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

describe('Federal Form 1040 (2024 FINAL, 2025 FINAL, 2026 FINAL) & Business Returns', () => {
  it('lists all 3 versioned tax packs and rejects unsupported years', () => {
    const packs = listFederalTaxPacks();
    assert.equal(packs.length, 3);
    assert.equal(getFederalTaxPack(2024).meta.status, 'FINAL');
    assert.equal(getFederalTaxPack(2025).meta.status, 'FINAL');
    assert.equal(getFederalTaxPack(2026).meta.status, 'FINAL');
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
    // Default uses official IRS Tax Table ($75,400-$75,450 midpoint $75,425 => $11,646.50 => $11,647)
    assert.equal(res.regularAndLtcgTaxCents, dollars(11_647));
    assert.equal(res.refundCents, dollars(1_353));
    assert.equal(res.amountOwedCents, 0);

    // Explicit exact Rev. Proc. 2023-34 continuous bracket mode (useIrsTaxTable: false) => $11,641
    const exactRes = computeForm1040({
      taxYear: 2024,
      filingStatus: 'single',
      filingMode: 'diy',
      useIrsTaxTable: false,
      taxpayer: BASE_TAXPAYER,
      w2s: [{
        employerName: 'Sample CPA Firm',
        employerEin: '72-1234567',
        wagesCents: dollars(90_000),
        federalWithheldCents: dollars(13_000),
        socialSecurityWagesCents: dollars(90_000),
        medicareWagesCents: dollars(90_000),
      }],
    });
    assert.equal(exactRes.regularAndLtcgTaxCents, dollars(11_641));
    assert.equal(exactRes.refundCents, dollars(1_359));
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

    assert.equal(res.standardDeductionCents, dollars(31_500 + 3_200)); // post-OBBBA MFJ $31,500 + 2 age/blind boxes * $1,600
    assert.equal(res.itemizedDeductionCents, dollars(15_000 + 22_000 + 8_000)); // below the 2025 joint SALT cap and phase-down threshold
    assert.equal(res.deductionUsed, 'itemized');
    assert.equal(res.scheduleCNetProfitCents, dollars(45_000)); // 60k - 10k - 5k Form 4562
    assert.equal(res.form4562TotalDepreciationCents, dollars(5_000));
    assert.equal(res.iraDistributionsTaxableCents, 0); // Backdoor Roth full basis recovery
    assert.ok(res.qbiDeductionCents > 0);
    assert.ok(res.niitCents > 0); // MAGI > $250k MFJ
    assert.ok(res.childTaxCreditNonrefundableCents > 0);
    assert.ok(res.diagnostics.some((d) => d.code === 'MISSING_CPA_CREDENTIALS'));
  });

  it('computes capital loss $3,000 cap + carryforward, EITC, Saver Credit, and 2026 FINAL pack', () => {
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
    assert.equal(res.standardDeductionCents, dollars(16_100));
    assert.ok(res.eitcCents > 0);
    assert.equal(res.packMeta.status, 'FINAL');
    assert.equal(res.diagnostics.some((d) => d.code === 'DRAFT_TAX_PACK'), false);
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
  it('computes Schedule 1 Form 4797 + Other Income, Schedule 3 Foreign Tax Credit, and IRS Tax Table increments', () => {
    const pack2024 = getFederalTaxPack(2024);
    const singleBrackets = pack2024.ordinaryBrackets.single;
    // IRS Tax Table < $5 -> $0; $5-$25 ($5 step); $25-$3,000 ($25 step); >= $100,000 exact
    assert.equal(computeIrsTaxTableTax(dollars(4), singleBrackets), 0);
    assert.equal(computeIrsTaxTableTax(dollars(12), singleBrackets), dollars(1)); // midpoint $12.50 * 10% = $1.25 -> $1
    assert.equal(computeIrsTaxTableTax(dollars(1_010), singleBrackets), dollars(101)); // midpoint $1,012.50 * 10% = $101.25 -> $101
    assert.equal(computeIrsTaxTableTax(dollars(100_000), singleBrackets), 1_705_300);

    // Foreign Tax Credit helper: zero remaining, simplified Single $300 cap, MFJ $600 cap, explicit Form 1116 override
    assert.equal(computeForeignTaxCredit({ form1099DivForeignTaxPaidCents: dollars(50), filingStatus: 'single', taxRemainingCents: 0 }), 0);
    assert.equal(computeForeignTaxCredit({ form1099DivForeignTaxPaidCents: dollars(450), filingStatus: 'single', taxRemainingCents: dollars(1_000) }), dollars(300));
    assert.equal(computeForeignTaxCredit({ form1099DivForeignTaxPaidCents: dollars(700), filingStatus: 'mfj', taxRemainingCents: dollars(1_000) }), dollars(600));
    assert.equal(computeForeignTaxCredit({ explicitCreditCents: dollars(520), form1099DivForeignTaxPaidCents: dollars(700), filingStatus: 'single', taxRemainingCents: dollars(400) }), dollars(400));

    // Synthetic Form 1040 combining Form 4797, Schedule 1 Line 8z other income, 1099-DIV Box 7 FTC, and QDCG Worksheet
    const syn = computeForm1040({
      taxYear: 2024,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: BASE_TAXPAYER,
      w2s: [{
        employerName: 'Acme Advisory LLC',
        employerEin: '12-3456789',
        wagesCents: dollars(80_000),
        federalWithheldCents: dollars(10_000),
        socialSecurityWagesCents: dollars(80_000),
        medicareWagesCents: dollars(80_000),
      }],
      forms1099Div: [{
        payerName: 'Global Fund',
        ordinaryDividendsCents: dollars(1_000),
        qualifiedDividendsCents: dollars(600),
        foreignTaxPaidCents: dollars(55),
      }],
      scheduleK1s: [{
        entityName: 'Sample PTP LP',
        entityEin: '11-2223333',
        entityType: '1065',
        ordinaryBusinessIncomeCents: dollars(-40),
        qbiEligibleCents: dollars(40),
      }],
      priorYearSaly: { qbiLossCarryforwardCents: dollars(28) },
      form4797OrdinaryGainLossCents: dollars(40),
      otherIncomeCents: dollars(60),
    });
    assert.equal(syn.schedule1AdditionalIncomeCents, dollars(60)); // -40 + 40 + 60
    assert.equal(syn.agiCents, dollars(81_060));
    assert.equal(syn.qbiDeductionCents, dollars(2)); // 20% * (40 - 28 = 12) = $2.40 -> $2 whole-dollar
    assert.equal(syn.foreignTaxCreditCents, dollars(55));
    assert.equal(syn.schedule3NonrefundableCreditsCents, dollars(55));
    assert.equal(syn.totalTaxCents, syn.regularAndLtcgTaxCents - dollars(55));
  });
});
