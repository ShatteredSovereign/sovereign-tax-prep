/** Synthetic Schedule A examples based on IRS 2024/25 line 5e instructions and the TY2026 draft. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildForm1040Worksheets, computeDeduction, computeForm1040, computeForm6251,
  dollars, getFederalTaxPack, type FilingStatus, type Form1040Input, type ScheduleAInput, type TaxYear,
} from '../src/index.ts';

function individual(taxYear: TaxYear, income: number, scheduleA: ScheduleAInput): Form1040Input {
  return {
    taxYear, filingStatus: 'single', filingMode: 'cpa', scheduleA,
    taxpayer: {
      firstName: 'Example', lastName: 'Filer', ssn: '123-45-6789', dob: '1990-01-10',
      streetAddress: '1 Example Lane', city: 'Example', state: 'CA', zip: '90001',
    },
    otherIncomeCents: dollars(income),
  };
}

function limits(year: TaxYear, status: FilingStatus, income: number, addbacks: Partial<Form1040Input> = {}) {
  const data = individual(year, income, { stateAndLocalTaxesCents: dollars(80_000) });
  const { itemizedDetails } = computeDeduction({ ...data, filingStatus: status, ...addbacks }, dollars(income), getFederalTaxPack(year));
  assert.ok(itemizedDetails);
  return itemizedDetails;
}

describe('Schedule A medical and state/local taxes', () => {
  const examples: [TaxYear, FilingStatus, number, number][] = [
    [2024, 'single', 50_000, 10_000], [2024, 'mfs', 300_000, 5_000], [2024, 'mfj', 800_000, 10_000],
    [2025, 'single', 500_000, 40_000], [2025, 'qss', 510_000, 37_000], [2025, 'mfj', 570_000, 19_000],
    [2025, 'hoh', 600_000, 10_000], [2025, 'single', 700_000, 10_000],
    [2025, 'mfs', 250_000, 20_000], [2025, 'mfs', 300_000, 12_500], [2025, 'mfs', 350_000, 5_000],
    [2026, 'single', 505_000, 40_400], [2026, 'mfj', 525_000, 34_400], [2026, 'single', 640_600, 10_000],
    [2026, 'mfs', 252_500, 20_200], [2026, 'mfs', 262_500, 18_700], [2026, 'mfs', 500_000, 5_000],
  ];
  for (const [year, status, income, cap] of examples) {
    it(`applies the ${year} ${status} worksheet at ${income} MAGI`, () => {
      const d = limits(year, status, income);
      assert.equal(d.saltCapCents, dollars(cap));
      assert.equal(d.taxesDeductedCents, dollars(cap));
      assert.equal(d.taxesPaidCents, dollars(80_000));
    });
  }

  it('applies the foreign income, possessions and Puerto Rico addbacks only to the SALT worksheet', () => {
    const d = limits(2025, 'single', 490_000, {
      foreignEarnedIncomeExclusionCents: dollars(10_000), section931ExclusionCents: dollars(15_000),
      section933ExclusionCents: dollars(5_000),
    });
    assert.equal(d.saltMagiCents, dollars(520_000));
    assert.equal(d.taxesDeductedCents, dollars(34_000));
    assert.equal(d.medicalFloorCents, dollars(36_750));
  });

  it('calculates the 7.5% floor with cent precision, deducts only the excess and never increases expenses for a loss', () => {
    for (const [income, medical, allowed] of [[100_000, 749999, 0], [100_000, 750000, 0], [100_000, 750001, 1], [-200, 3434, 3434]] as const) {
      const data = individual(2025, income, { medicalExpensesCents: medical });
      const ded = computeDeduction(data, dollars(income), getFederalTaxPack(2025));
      assert.equal(ded.itemizedDeductionCents, allowed);
      assert.equal(ded.deductionUsed, 'standard');
    }
  });

  it('uses the actual deductible tax amount for AMT and leaves unrelated medical expenses out of the addback', () => {
    const data = individual(2025, 180_000, { stateAndLocalTaxesCents: dollars(75_000), medicalExpensesCents: dollars(14_000) });
    const preferenceCents = dollars(120_000);
    const r = computeForm1040({ ...data, form6251: { preferenceCents } });
    const expected = computeForm6251({
      taxYear: data.taxYear, filingStatus: data.filingStatus, taxableIncomeCents: r.taxableIncomeCents,
      regularTaxCents: r.regularAndLtcgTaxCents, deductionAddbackCents: dollars(40_000), preferenceCents,
    });
    assert.equal(r.itemizedDeductionCents, dollars(40_500));
    assert.equal(r.amtCents, expected.amtCents);
    assert.ok(r.amtCents > 0);
  });

  it('does not double-count aggregate and detail amounts or accept invalid cents', () => {
    const invalid: ScheduleAInput[] = [
      { stateAndLocalTaxesCents: 99, realEstateTaxCents: 0 }, { charitableContributionsCents: 20, eligibleCashGiftsCents: 20 },
      { mortgageInterestCents: 10, deductible1098InterestCents: 99 }, { medicalExpensesCents: -1 },
      { incomeOrSalesTaxCents: 1.2 }, { personalPropertyTaxCents: Number.NaN },
      { realEstateTaxCents: Number.MAX_SAFE_INTEGER, personalPropertyTaxCents: 1 },
      { unsupportedCents: 10 } as ScheduleAInput, [] as ScheduleAInput,
    ];
    for (const value of invalid) assert.throws(() => computeForm1040(individual(2025, 80_000, value)));
  });
});

describe('2026 draft Schedule A and calculation worksheet', () => {
  it('keeps 2025 gifts unchanged and applies the 2026 charitable floor and the line 18 reduction in order', () => {
    const items = { mortgageInterestCents: dollars(35_000), charitableContributionsCents: dollars(10_000) };
    const data = individual(2026, 650_600, items);
    const old = computeForm1040({ ...data, taxYear: 2025 });
    assert.equal(old.itemizedDeductionCents, dollars(45_000));
    const r = computeForm1040(data);
    assert.equal(r.itemizedDetails?.charitableFloorCents, dollars(3253));
    assert.equal(r.itemizedDetails?.charitableDeductionCents, dollars(6747));
    assert.equal(r.itemizedDetails?.limitationCents, dollars(540));
    assert.equal(r.itemizedDeductionCents, dollars(41_207));
    assert.equal(r.taxableIncomeCents, dollars(609_393));
    const map = buildForm1040Worksheets(data).worksheetMap;
    assert.equal(map.get('SchedA:L18')?.computedTotalCents, r.itemizedDeductionCents);
    assert.equal(map.get('SchedA:L18')?.rows.reduce((sum, row) => sum + row.computedCents, 0), r.itemizedDeductionCents);
    assert.equal(map.get('1040:L12')?.finalReturnTotalCents, r.deductionAmountCents);
    assert.equal(map.get('1040:L15')?.finalReturnTotalCents, r.taxableIncomeCents);
    assert.equal(map.has('SchedA:L17'), false);
  });

  it('applies the limitation to the lesser of excess and deductions and excludes line 13 amounts from the threshold', () => {
    const data = individual(2026, 670_600, { mortgageInterestCents: dollars(20_000) });
    const pack = getFederalTaxPack(2026);
    const deduction = (amount: number | null) => computeDeduction(data, dollars(670_600), pack, amount);
    assert.equal(deduction(0).itemizedDetails?.limitationCents, dollars(1080));
    assert.equal(deduction(dollars(25_000)).itemizedDetails?.limitationCents, dollars(270));
    assert.equal(deduction(dollars(30_000)).itemizedDetails?.limitationCents, 0);
    assert.equal(deduction(null).itemizedDetails?.limitationCents, 0);
  });

  it('reconciles the separate-filer limitation and compares against standard deduction after limiting', () => {
    const input = individual(2026, 400_000, { mortgageInterestCents: dollars(16_200) });
    const ded = computeDeduction({ ...input, filingStatus: 'mfs' }, dollars(400_000), getFederalTaxPack(2026));
    assert.equal(ded.itemizedDetails?.limitationCents, 84510);
    assert.equal(ded.deductionUsed, 'standard');
  });
});
