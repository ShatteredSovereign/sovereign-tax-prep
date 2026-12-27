/**
 * Form 8582 PAL limits, Form 6781 §1256 60/40 split, and IRC §1091 wash sales.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForm1040,
  computeForm6781,
  computeSpecialAllowanceCents,
  detectWashSales,
  dollars,
  splitSection1256GainLoss,
} from '../src/index.ts';

const TAXPAYER = {
  firstName: 'Pat',
  lastName: 'Passive',
  ssn: '123-45-6789',
  dob: '1980-04-15',
  streetAddress: '100 Main St',
  city: 'Lake Charles',
  state: 'LA',
  zip: '70601',
};

function wagesReturn(wages: number, extra: Record<string, unknown> = {}) {
  return computeForm1040({
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'diy',
    taxpayer: TAXPAYER,
    w2s: [{
      employerName: 'Co',
      employerEin: '72-1234567',
      wagesCents: dollars(wages),
      federalWithheldCents: dollars(10_000),
      socialSecurityWagesCents: dollars(wages),
      medicareWagesCents: dollars(wages),
    }],
    ...extra,
  });
}

describe('Form 8582, Form 6781, and §1091 wash sales', () => {
  it('phases out the $25,000 rental allowance at MAGI $100k / $125k / $150k', () => {
    assert.equal(computeSpecialAllowanceCents(dollars(100_000), 'single', false), dollars(25_000));
    assert.equal(computeSpecialAllowanceCents(dollars(125_000), 'single', false), dollars(12_500));
    assert.equal(computeSpecialAllowanceCents(dollars(150_000), 'single', false), 0);

    const rental = {
      scheduleEProperties: [{
        propertyAddress: '200 Oak',
        rentsReceivedCents: dollars(5_000),
        expensesCents: dollars(45_000),
        passiveActivity: true,
        activeParticipation: true,
      }],
    };
    const at100 = wagesReturn(100_000, rental);
    assert.equal(at100.form8582DisallowedLossCents, dollars(15_000));
    assert.equal(at100.salyCarryforwards.passiveActivityLossCents, dollars(15_000));
    assert.equal(at100.scheduleENetIncomeCents, dollars(-25_000));

    const at125 = wagesReturn(125_000, rental);
    assert.equal(at125.form8582DisallowedLossCents, dollars(27_500));
    assert.equal(at125.scheduleENetIncomeCents, dollars(-12_500));

    const at150 = wagesReturn(150_000, rental);
    assert.equal(at150.form8582DisallowedLossCents, dollars(40_000));
    assert.equal(at150.scheduleENetIncomeCents, 0);
  });

  it('nets passive K-1 losses against passive income and suspends the remainder', () => {
    const res = wagesReturn(80_000, {
      scheduleK1s: [{
        entityName: 'Passive LP',
        entityEin: '11-2223333',
        entityType: '1065',
        ordinaryBusinessIncomeCents: dollars(-10_000),
        passiveActivity: true,
      }],
      scheduleEProperties: [{
        propertyAddress: 'Rental',
        rentsReceivedCents: dollars(4_000),
        expensesCents: dollars(1_000),
        passiveActivity: true,
      }],
    });
    // Passive income 3,000; MAGI 80k so $25k allowance covers the remaining 7,000 rental? K-1 is not rental.
    // Net passive = 3,000 - 10,000 = -7,000. Special allowance applies only to active rental RE losses.
    // Rental is income, so allowance is $0. Allowed loss = passive income 3,000; suspended 7,000.
    assert.equal(res.form8582DisallowedLossCents, dollars(7_000));
    assert.equal(res.salyCarryforwards.passiveActivityLossCents, dollars(7_000));
  });

  it('splits §1256 gain 40/60 into Schedule D and includes the full amount in net capital gain', () => {
    const split = splitSection1256GainLoss(dollars(10_000));
    assert.equal(split.shortTermCents, dollars(4_000));
    assert.equal(split.longTermCents, dollars(6_000));
    assert.equal(computeForm6781({ section1256GainLossCents: dollars(-5_000) })?.shortTermCents, dollars(-2_000));

    const res = wagesReturn(90_000, { form6781: { section1256GainLossCents: dollars(10_000) } });
    assert.equal(res.form6781ShortTermCents, dollars(4_000));
    assert.equal(res.form6781LongTermCents, dollars(6_000));
    assert.equal(res.capitalGainOrLossCents, dollars(10_000));
  });

  it('disallows a §1091 wash-sale loss, codes Form 8949 W, and adds the loss to replacement basis', () => {
    const washed = detectWashSales(
      [{
        description: 'AAPL',
        dateAcquired: '2025-01-02',
        dateSold: '2025-06-15',
        proceedsCents: dollars(8_000),
        costBasisCents: dollars(10_000),
        term: 'short',
        basisReportedToIrs: true,
      }],
      [{ description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) }],
    );
    assert.equal(washed.totalDisallowedCents, dollars(2_000));
    assert.equal(washed.rows[0]?.code, 'W');
    assert.equal(washed.rows[0]?.gainOrLossCents, 0);
    assert.equal(washed.openLots[0]?.costBasisCents, dollars(10_100));

    const res = wagesReturn(90_000, {
      forms1099B: [
        {
          description: 'AAPL',
          dateAcquired: '2025-01-02',
          dateSold: '2025-06-15',
          proceedsCents: dollars(8_000),
          costBasisCents: dollars(10_000),
          term: 'short',
          basisReportedToIrs: true,
        },
        {
          description: 'AAPL',
          dateAcquired: '2025-06-20',
          dateSold: '2025-11-01',
          proceedsCents: dollars(9_000),
          costBasisCents: dollars(8_100),
          term: 'short',
          basisReportedToIrs: true,
        },
      ],
    });
    assert.equal(res.washSaleDisallowedCents, dollars(2_000));
    // Replacement lot gain: 9,000 - (8,100 + 2,000) = -1,100; original loss washed to 0
    assert.equal(res.capitalGainOrLossCents, dollars(-1_100));
  });

  it('does not wash a loss when the replacement purchase is outside the 30-day window', () => {
    const washed = detectWashSales(
      [{
        description: 'MSFT',
        dateAcquired: '2024-01-02',
        dateSold: '2025-06-15',
        proceedsCents: dollars(8_000),
        costBasisCents: dollars(10_000),
        term: 'long',
        basisReportedToIrs: true,
      }],
      [{ description: 'MSFT', dateAcquired: '2025-07-20', costBasisCents: dollars(8_100) }],
    );
    assert.equal(washed.totalDisallowedCents, 0);
    assert.equal(washed.rows[0]?.code, '');
    assert.equal(washed.rows[0]?.gainOrLossCents, dollars(-2_000));
  });

  it('routes K-1 tax-exempt interest to Form 1040 line 2a rather than taxable interest', () => {
    const res = wagesReturn(50_000, {
      scheduleK1s: [{
        entityName: 'Muni S-Corp',
        entityEin: '11-2223333',
        entityType: '1120-S',
        ordinaryBusinessIncomeCents: 0,
        interestIncomeCents: dollars(100),
        taxExemptInterestCents: dollars(250),
      }],
    });
    assert.equal(res.taxableInterestCents, dollars(100));
    assert.equal(res.taxExemptInterestCents, dollars(250));
  });
});
