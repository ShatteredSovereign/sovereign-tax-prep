/**
 * Form 1099-B Box 1g wash-sale reporting and Box 1f accrued market discount.
 * Broker-reported adjustments must not be double-counted by the §1091 matcher.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForm1040,
  detectWashSales,
  dollars,
  lotHasBrokerReportedWashSale,
  type Form1099B,
} from '../src/index.ts';

const TAXPAYER = {
  firstName: 'Pat',
  lastName: 'Broker',
  ssn: '123-45-6789',
  dob: '1980-04-15',
  streetAddress: '100 Main St',
  city: 'Lake Charles',
  state: 'LA',
  zip: '70601',
};

function wagesReturn(extra: Record<string, unknown> = {}) {
  return computeForm1040({
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'diy',
    taxpayer: TAXPAYER,
    w2s: [{
      employerName: 'Co',
      employerEin: '72-1234567',
      wagesCents: dollars(90_000),
      federalWithheldCents: dollars(10_000),
      socialSecurityWagesCents: dollars(90_000),
      medicareWagesCents: dollars(90_000),
    }],
    ...extra,
  });
}

function isoDate(year: number, month: number, day: number): string {
  return `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function highVolumeBrokerLots(count: number): { lots: Form1099B[]; box1gTotal: number } {
  const lots: Form1099B[] = [];
  let box1gTotal = 0;
  for (let i = 0; i < count; i += 1) {
    const month = (i % 10) + 1;
    const day = (i % 20) + 1;
    const wash = i % 7 === 0 ? 0 : 1_000 + (i % 50);
    box1gTotal += wash;
    lots.push({
      description: `STRESS${String(i % 40)}`,
      ticker: `S${String(i % 40)}`,
      dateAcquired: isoDate(2025, month, day),
      dateSold: isoDate(2025, month, Math.min(day + 10, 28)),
      proceedsCents: dollars(8_000),
      costBasisCents: dollars(10_000),
      washSaleDisallowedCents: wash,
      adjustmentCode: wash > 0 ? 'W' : undefined,
      adjustmentCents: wash,
      term: 'short',
      basisReportedToIrs: true,
      quantity: 10,
    });
  }
  return { lots, box1gTotal };
}

describe('1099-B Box 1g broker wash sales and Box 1f market discount', () => {
  it('honors wash-sale code W and adjustmentCents when Box 1g is supplied that way', () => {
    const lot: Form1099B = {
      description: 'AAPL',
      dateAcquired: '2025-01-02',
      dateSold: '2025-06-15',
      proceedsCents: dollars(8_000),
      costBasisCents: dollars(10_000),
      adjustmentCents: dollars(750),
      adjustmentCode: 'w',
      term: 'short',
      basisReportedToIrs: true,
    };
    assert.equal(lotHasBrokerReportedWashSale(lot), true);
    assert.equal(lotHasBrokerReportedWashSale({ ...lot, adjustmentCode: undefined, adjustmentCents: undefined }), false);
    const washed = detectWashSales(
      [lot],
      [{ description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) }],
    );
    assert.equal(washed.totalDisallowedCents, dollars(750));
    assert.equal(washed.inferredWashSaleDisallowedCents, 0);
    assert.equal(washed.rows[0]?.adjustmentCents, dollars(750));
    assert.equal(washed.openLots[0]?.costBasisCents, dollars(8_100));

    const zeroAdj = detectWashSales(
      [{
        ...lot,
        adjustmentCents: 0,
        adjustmentCode: 'W',
        washSaleDisallowedCents: dollars(750),
      }],
      [{ description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) }],
    );
    assert.equal(zeroAdj.rows[0]?.adjustmentCents, dollars(750));
    assert.equal(zeroAdj.totalDisallowedCents, dollars(750));
  });

  it('does not recompute §1091 on lots that already carry broker-reported Box 1g', () => {
    const washed = detectWashSales(
      [{
        description: 'AAPL',
        dateAcquired: '2025-01-02',
        dateSold: '2025-06-15',
        proceedsCents: dollars(8_000),
        costBasisCents: dollars(10_000),
        adjustmentCents: dollars(500),
        adjustmentCode: 'W',
        washSaleDisallowedCents: dollars(500),
        term: 'short',
        basisReportedToIrs: true,
      }],
      [{ description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) }],
    );
    assert.equal(washed.brokerWashSaleDisallowedCents, dollars(500));
    assert.equal(washed.inferredWashSaleDisallowedCents, 0);
    assert.equal(washed.totalDisallowedCents, dollars(500));
    assert.equal(washed.rows[0]?.washSaleDisallowedCents, dollars(500));
    assert.equal(washed.rows[0]?.adjustmentCents, dollars(500));
    assert.equal(washed.rows[0]?.gainOrLossCents, dollars(-1_500));
    assert.equal(washed.rows[0]?.code, 'W');
    assert.equal(washed.openLots[0]?.costBasisCents, dollars(8_100));
  });

  it('treats covered lots with explicit Box 1g of zero as broker-reported and skips §1091', () => {
    const lot: Form1099B = {
      description: 'AAPL',
      dateAcquired: '2025-01-02',
      dateSold: '2025-06-15',
      proceedsCents: dollars(8_000),
      costBasisCents: dollars(10_000),
      washSaleDisallowedCents: 0,
      term: 'short',
      basisReportedToIrs: true,
    };
    assert.equal(lotHasBrokerReportedWashSale(lot), true);
    const washed = detectWashSales(
      [lot],
      [{ description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) }],
    );
    assert.equal(washed.totalDisallowedCents, 0);
    assert.equal(washed.inferredWashSaleDisallowedCents, 0);
    assert.equal(washed.rows[0]?.code, '');
    assert.equal(washed.rows[0]?.gainOrLossCents, dollars(-2_000));
    assert.equal(washed.openLots[0]?.costBasisCents, dollars(8_100));
  });

  it('keeps a high-volume broker 1099-B wash-sale total equal to the sum of Box 1g', () => {
    const { lots, box1gTotal } = highVolumeBrokerLots(3_000);
    const openLots = Array.from({ length: 40 }, (_, i) => ({
      description: `STRESS${String(i)}`,
      ticker: `S${String(i)}`,
      dateAcquired: '2025-11-15',
      costBasisCents: dollars(8_000),
      quantity: 10_000,
    }));
    const washed = detectWashSales(lots, openLots);
    assert.equal(washed.brokerWashSaleDisallowedCents, box1gTotal);
    assert.equal(washed.inferredWashSaleDisallowedCents, 0);
    assert.equal(washed.totalDisallowedCents, box1gTotal);
    assert.equal(
      washed.rows.reduce((sum, row) => sum + row.washSaleDisallowedCents, 0),
      box1gTotal,
    );

    const res = wagesReturn({ forms1099B: lots, openSecurityLots: openLots });
    assert.equal(res.brokerWashSaleDisallowedCents, box1gTotal);
    assert.equal(res.inferredWashSaleDisallowedCents, 0);
    assert.equal(res.washSaleDisallowedCents, box1gTotal);
  });

  it('still infers §1091 on unannotated lots without touching broker-reported Box 1g lots', () => {
    const washed = detectWashSales(
      [
        {
          description: 'AAPL',
          dateAcquired: '2025-01-02',
          dateSold: '2025-06-15',
          proceedsCents: dollars(8_000),
          costBasisCents: dollars(10_000),
          washSaleDisallowedCents: dollars(400),
          adjustmentCode: 'W',
          term: 'short',
          basisReportedToIrs: true,
        },
        {
          description: 'MSFT',
          dateAcquired: '2025-02-01',
          dateSold: '2025-07-01',
          proceedsCents: dollars(7_000),
          costBasisCents: dollars(9_000),
          term: 'short',
          basisReportedToIrs: false,
        },
      ],
      [
        { description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) },
        { description: 'MSFT', dateAcquired: '2025-07-10', costBasisCents: dollars(7_050) },
      ],
    );
    assert.equal(washed.rows[0]?.washSaleDisallowedCents, dollars(400));
    assert.equal(washed.rows[0]?.code, 'W');
    assert.equal(washed.rows[1]?.washSaleDisallowedCents, dollars(2_000));
    assert.equal(washed.rows[1]?.code, 'W');
    assert.equal(washed.brokerWashSaleDisallowedCents, dollars(400));
    assert.equal(washed.inferredWashSaleDisallowedCents, dollars(2_000));
    assert.equal(washed.totalDisallowedCents, dollars(2_400));
    assert.equal(washed.openLots[0]?.costBasisCents, dollars(8_100));
    assert.equal(washed.openLots[1]?.costBasisCents, dollars(9_050));

    const res = wagesReturn({
      forms1099B: [
        {
          description: 'AAPL',
          dateAcquired: '2025-01-02',
          dateSold: '2025-06-15',
          proceedsCents: dollars(8_000),
          costBasisCents: dollars(10_000),
          washSaleDisallowedCents: dollars(400),
          adjustmentCode: 'W',
          term: 'short',
          basisReportedToIrs: true,
        },
        {
          description: 'MSFT',
          dateAcquired: '2025-02-01',
          dateSold: '2025-07-01',
          proceedsCents: dollars(7_000),
          costBasisCents: dollars(9_000),
          term: 'short',
          basisReportedToIrs: false,
        },
      ],
      openSecurityLots: [
        { description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) },
        { description: 'MSFT', dateAcquired: '2025-07-10', costBasisCents: dollars(7_050) },
      ],
    });
    assert.equal(res.washSaleDisallowedCents, dollars(2_400));
    assert.equal(res.brokerWashSaleDisallowedCents, dollars(400));
    assert.equal(res.inferredWashSaleDisallowedCents, dollars(2_000));
  });

  it('flows Box 1f marketDiscountCents onto Form 8949 code D and ordinary interest', () => {
    const washed = detectWashSales(
      [{
        description: 'ACME 5% Bond 2030',
        dateAcquired: '2024-01-15',
        dateSold: '2025-06-15',
        proceedsCents: dollars(10_500),
        costBasisCents: dollars(9_000),
        marketDiscountCents: dollars(800),
        term: 'long',
        basisReportedToIrs: true,
      }],
      undefined,
    );
    assert.equal(washed.rows[0]?.code, 'D');
    assert.equal(washed.rows[0]?.marketDiscountCents, dollars(800));
    assert.equal(washed.rows[0]?.marketDiscountOrdinaryIncomeCents, dollars(800));
    assert.equal(washed.rows[0]?.adjustmentCents, dollars(-800));
    assert.equal(washed.rows[0]?.gainOrLossCents, dollars(700));
    assert.equal(washed.marketDiscountInterestCents, dollars(800));

    const res = wagesReturn({
      forms1099Int: [{ payerName: 'Bank', taxableInterestCents: dollars(100) }],
      forms1099B: [{
        description: 'ACME 5% Bond 2030',
        dateAcquired: '2024-01-15',
        dateSold: '2025-06-15',
        proceedsCents: dollars(10_500),
        costBasisCents: dollars(9_000),
        marketDiscountCents: dollars(800),
        term: 'long',
        basisReportedToIrs: true,
      }],
    });
    assert.equal(res.marketDiscountInterestCents, dollars(800));
    assert.equal(res.taxableInterestCents, dollars(900));
    assert.equal(res.capitalGainOrLossCents, dollars(700));
  });

  it('limits recognized market discount to the capital gain and skips recognition on a loss', () => {
    const capped = detectWashSales(
      [{
        description: 'Discount Bond',
        dateAcquired: '2024-01-15',
        dateSold: '2025-06-15',
        proceedsCents: dollars(10_200),
        costBasisCents: dollars(10_000),
        marketDiscountCents: dollars(500),
        term: 'long',
        basisReportedToIrs: true,
      }],
      undefined,
    );
    assert.equal(capped.marketDiscountInterestCents, dollars(200));
    assert.equal(capped.rows[0]?.gainOrLossCents, 0);
    assert.equal(capped.rows[0]?.code, 'D');

    const loss = detectWashSales(
      [{
        description: 'Discount Bond',
        dateAcquired: '2024-01-15',
        dateSold: '2025-06-15',
        proceedsCents: dollars(9_000),
        costBasisCents: dollars(10_000),
        marketDiscountCents: dollars(500),
        term: 'long',
        basisReportedToIrs: true,
      }],
      undefined,
    );
    assert.equal(loss.marketDiscountInterestCents, 0);
    assert.equal(loss.rows[0]?.adjustmentCents, 0);
    assert.equal(loss.rows[0]?.gainOrLossCents, dollars(-1_000));
    assert.equal(loss.rows[0]?.code, 'D');

    const ignored = detectWashSales(
      [{
        description: 'Discount Bond',
        dateAcquired: '2024-01-15',
        dateSold: '2025-06-15',
        proceedsCents: dollars(10_500),
        costBasisCents: dollars(9_000),
        marketDiscountCents: -100,
        term: 'long',
        basisReportedToIrs: true,
      }],
      undefined,
    );
    assert.equal(ignored.marketDiscountInterestCents, 0);
    assert.equal(ignored.rows[0]?.code, '');
    assert.equal(ignored.rows[0]?.gainOrLossCents, dollars(1_500));
  });

  it('reports combined wash-sale and market-discount codes on the same Form 8949 row', () => {
    const washed = detectWashSales(
      [{
        description: 'Discount Bond',
        dateAcquired: '2025-01-15',
        dateSold: '2025-06-15',
        proceedsCents: dollars(10_500),
        costBasisCents: dollars(10_000),
        washSaleDisallowedCents: dollars(200),
        adjustmentCode: 'W',
        marketDiscountCents: dollars(300),
        term: 'short',
        basisReportedToIrs: true,
      }],
      undefined,
    );
    assert.equal(washed.rows[0]?.code, 'WD');
    assert.equal(washed.rows[0]?.washSaleDisallowedCents, dollars(200));
    assert.equal(washed.rows[0]?.marketDiscountOrdinaryIncomeCents, dollars(300));
    assert.equal(washed.rows[0]?.adjustmentCents, dollars(-100));
    assert.equal(washed.rows[0]?.gainOrLossCents, dollars(400));
    assert.equal(washed.totalDisallowedCents, dollars(200));
    assert.equal(washed.marketDiscountInterestCents, dollars(300));
  });
});
