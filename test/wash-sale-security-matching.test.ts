/**
 * IRC §1091 substantially-identical matching: identifier preference, conservative
 * description normalization, and the Phase 2 Case 03 Form 8582 / Schedule E tie-out.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForm1040,
  detectWashSales,
  dollars,
  normalizeSecurityDescription,
  securitiesAreSubstantiallyIdentical,
} from '../src/index.ts';

const TAXPAYER = {
  firstName: 'Pat',
  lastName: 'Wash',
  ssn: '123-45-6789',
  dob: '1980-04-15',
  streetAddress: '100 Main St',
  city: 'Lake Charles',
  state: 'LA',
  zip: '70601',
};

function soldLot(description: string, extra: Record<string, unknown> = {}) {
  return {
    description,
    dateAcquired: '2025-01-15',
    dateSold: '2025-03-01',
    proceedsCents: dollars(9_000),
    costBasisCents: dollars(10_000),
    term: 'short' as const,
    basisReportedToIrs: true,
    quantity: 100,
    ...extra,
  };
}

function openLot(description: string, extra: Record<string, unknown> = {}) {
  return {
    description,
    dateAcquired: '2025-03-15',
    costBasisCents: dollars(9_000),
    quantity: 100,
    ...extra,
  };
}

function case03Return(replacementDescription: string) {
  return computeForm1040({
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'diy',
    taxpayer: TAXPAYER,
    w2s: [{
      employerName: 'Co',
      employerEin: '72-1234567',
      wagesCents: dollars(80_000),
      federalWithheldCents: dollars(10_000),
      socialSecurityWagesCents: dollars(80_000),
      medicareWagesCents: dollars(80_000),
    }],
    forms1099B: [
      soldLot('XYZ Synthetic Corp'),
      {
        description: 'Other Equity',
        dateAcquired: '2024-01-02',
        dateSold: '2025-06-01',
        proceedsCents: dollars(18_000),
        costBasisCents: dollars(10_000),
        term: 'long',
        basisReportedToIrs: true,
      },
    ],
    openSecurityLots: [openLot(replacementDescription)],
    scheduleEProperties: [
      {
        propertyAddress: '100 Income',
        rentsReceivedCents: dollars(50_600),
        expensesCents: 0,
      },
      {
        propertyAddress: '200 Oak',
        rentsReceivedCents: 0,
        expensesCents: dollars(26_000),
        passiveActivity: true,
        activeParticipation: true,
      },
    ],
  });
}

describe('§1091 security identity normalization', () => {
  it('normalizes case, whitespace, and trailing lot annotations', () => {
    assert.equal(normalizeSecurityDescription('  XYZ   Synthetic Corp  '), 'xyz synthetic corp');
    assert.equal(
      normalizeSecurityDescription('XYZ Synthetic Corp (replacement shares)'),
      'xyz synthetic corp',
    );
    assert.equal(normalizeSecurityDescription('XYZ Synthetic Corp (DRIP)'), 'xyz synthetic corp');
    assert.equal(normalizeSecurityDescription('XYZ Synthetic Corp [lot 2]'), 'xyz synthetic corp');
    assert.equal(normalizeSecurityDescription('XYZ Synthetic Corp (repurchase)'), 'xyz synthetic corp');
    assert.equal(
      normalizeSecurityDescription('XYZ Synthetic Corp (replacement) (lot 2)'),
      'xyz synthetic corp',
    );
  });

  it('does not collapse class, series, coupon, or issuer distinctions', () => {
    assert.notEqual(
      normalizeSecurityDescription('ABC Corp Class A'),
      normalizeSecurityDescription('ABC Corp Class B'),
    );
    assert.notEqual(
      normalizeSecurityDescription('XYZ Corp 5% Bond 2030'),
      normalizeSecurityDescription('XYZ Corp Common'),
    );
    assert.notEqual(
      normalizeSecurityDescription('XYZ Corp'),
      normalizeSecurityDescription('XYZ Holdings'),
    );
    assert.equal(normalizeSecurityDescription('ABC Corp (Class A)'), 'abc corp (class a)');
  });

  it('prefers matching identifiers and refuses conflicting tickers or CUSIPs', () => {
    assert.equal(
      securitiesAreSubstantiallyIdentical(
        { description: 'Sold name', ticker: 'xyz' },
        { description: 'Bought name', ticker: 'XYZ' },
      ),
      true,
    );
    assert.equal(
      securitiesAreSubstantiallyIdentical(
        { description: 'XYZ Synthetic Corp', ticker: 'XYZ' },
        { description: 'XYZ Synthetic Corp', ticker: 'ABC' },
      ),
      false,
    );
    assert.equal(
      securitiesAreSubstantiallyIdentical(
        { description: 'XYZ Synthetic Corp', cusip: '123456789' },
        { description: 'XYZ Synthetic Corp (replacement shares)', cusip: '987654321' },
      ),
      false,
    );
    assert.equal(
      securitiesAreSubstantiallyIdentical(
        { description: 'Note A', isin: 'US1234567890' },
        { description: 'Note B', isin: 'us1234567890' },
      ),
      true,
    );
  });
});

describe('§1091 wash-sale security matching', () => {
  it('washes XYZ Synthetic Corp against a replacement-shares annotation and ties out Form 8582 / Schedule E', () => {
    const washed = detectWashSales(
      [soldLot('XYZ Synthetic Corp')],
      [openLot('XYZ Synthetic Corp (replacement shares)')],
    );
    assert.equal(washed.totalDisallowedCents, dollars(1_000));
    assert.equal(washed.rows[0]?.code, 'W');
    assert.equal(washed.rows[0]?.gainOrLossCents, 0);
    assert.equal(washed.openLots[0]?.costBasisCents, dollars(10_000));

    const res = case03Return('XYZ Synthetic Corp (replacement shares)');
    assert.equal(res.washSaleDisallowedCents, dollars(1_000));
    assert.equal(res.capitalGainOrLossCents, dollars(8_000));
    assert.equal(res.form8582DisallowedLossCents, dollars(20_300));
    assert.equal(res.salyCarryforwards.passiveActivityLossCents, dollars(20_300));
    assert.equal(res.scheduleENetIncomeCents, dollars(44_900));
  });

  it('matches case, extra whitespace, DRIP, lot, and repurchase annotations', () => {
    const variants = [
      'xyz synthetic corp',
      '  XYZ   Synthetic   Corp  ',
      'XYZ Synthetic Corp (DRIP)',
      'XYZ Synthetic Corp (lot 2)',
      'XYZ Synthetic Corp (repurchase)',
      'XYZ Synthetic Corp (wash replacement)',
      'XYZ Synthetic Corp [reinvested]',
      'XYZ Synthetic Corp (new)',
    ];
    for (const description of variants) {
      const washed = detectWashSales([soldLot('XYZ Synthetic Corp')], [openLot(description)]);
      assert.equal(washed.totalDisallowedCents, dollars(1_000), description);
      assert.equal(washed.openLots[0]?.costBasisCents, dollars(10_000), description);
    }
  });

  it('matches on ticker when descriptions differ and identifiers agree', () => {
    const washed = detectWashSales(
      [soldLot('XYZ Synthetic Corp', { ticker: 'XYZ' })],
      [openLot('XYZ Synthetic Corp replacement lot', { ticker: 'xyz' })],
    );
    assert.equal(washed.totalDisallowedCents, dollars(1_000));
  });

  it('does not wash different classes, issuers, tickers, or CUSIPs', () => {
    const classMismatch = detectWashSales(
      [soldLot('ABC Corp Class A')],
      [openLot('ABC Corp Class B')],
    );
    assert.equal(classMismatch.totalDisallowedCents, 0);

    const issuerMismatch = detectWashSales(
      [soldLot('XYZ Corp')],
      [openLot('XYZ Holdings')],
    );
    assert.equal(issuerMismatch.totalDisallowedCents, 0);

    const bondMismatch = detectWashSales(
      [soldLot('XYZ Corp 5% Bond 2030')],
      [openLot('XYZ Corp Common')],
    );
    assert.equal(bondMismatch.totalDisallowedCents, 0);

    const tickerMismatch = detectWashSales(
      [soldLot('XYZ Synthetic Corp', { ticker: 'XYZ' })],
      [openLot('XYZ Synthetic Corp (replacement shares)', { ticker: 'XYZZ' })],
    );
    assert.equal(tickerMismatch.totalDisallowedCents, 0);

    const cusipMismatch = detectWashSales(
      [soldLot('XYZ Synthetic Corp', { cusip: '111111111' })],
      [openLot('XYZ Synthetic Corp (replacement shares)', { cusip: '222222222' })],
    );
    assert.equal(cusipMismatch.totalDisallowedCents, 0);
  });

  it('does not wash purchases outside the ±30-day window or gain sales', () => {
    const outside = detectWashSales(
      [soldLot('XYZ Synthetic Corp')],
      [{
        description: 'XYZ Synthetic Corp (replacement shares)',
        dateAcquired: '2025-04-15',
        costBasisCents: dollars(9_000),
        quantity: 100,
      }],
    );
    assert.equal(outside.totalDisallowedCents, 0);
    assert.equal(outside.rows[0]?.gainOrLossCents, dollars(-1_000));

    const beforeWindow = detectWashSales(
      [soldLot('XYZ Synthetic Corp')],
      [{
        description: 'XYZ Synthetic Corp (replacement shares)',
        dateAcquired: '2025-01-15',
        costBasisCents: dollars(9_000),
        quantity: 100,
      }],
    );
    assert.equal(beforeWindow.totalDisallowedCents, 0);

    const gain = detectWashSales(
      [{
        description: 'XYZ Synthetic Corp',
        dateAcquired: '2025-01-15',
        dateSold: '2025-03-01',
        proceedsCents: dollars(11_000),
        costBasisCents: dollars(10_000),
        term: 'short',
        basisReportedToIrs: true,
        quantity: 100,
      }],
      [openLot('XYZ Synthetic Corp (replacement shares)')],
    );
    assert.equal(gain.totalDisallowedCents, 0);
    assert.equal(gain.rows[0]?.code, '');
    assert.equal(gain.openLots[0]?.costBasisCents, dollars(9_000));
  });
});
