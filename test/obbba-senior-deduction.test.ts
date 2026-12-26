/**
 * Golden statutory tests for the OBBBA / IRC §151(d)(5)(C) enhanced deduction for seniors.
 * $6,000 per qualifying individual, 6% MAGI phaseout, MFS ineligible, TY2025–TY2028.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildForm1040Worksheets,
  computeForm1040,
  computeSeniorDeduction,
  computeSeniorDeductionMagiCents,
  dollars,
  form1040QbiDeductionLine,
  form1040SeniorDeductionLine,
  getFederalTaxPack,
  type Form1040Input,
} from '../src/index.ts';

const TAXPAYER = {
  firstName: 'Senior',
  lastName: 'Filer',
  ssn: '123-45-6789',
  dob: '1958-04-15',
  streetAddress: '100 Main St',
  city: 'Lake Charles',
  state: 'LA',
  zip: '70601',
};

const SPOUSE = {
  ...TAXPAYER,
  firstName: 'Spouse',
  ssn: '234-56-7890',
  dob: '1957-08-20',
};

function seniorReturn(
  taxYear: 2024 | 2025 | 2026,
  wages: number,
  extras: Partial<Form1040Input> = {},
): Form1040Input {
  return {
    taxYear,
    filingStatus: 'single',
    filingMode: 'diy',
    taxpayer: { ...TAXPAYER, age65OrOlder: true },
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

describe('OBBBA $6,000 senior deduction (TY2025–TY2028)', () => {
  it('loads $6,000 / 600 bps / $75,000–$150,000 phaseout from TY2025 and TY2026 packs, and $0 for TY2024', () => {
    for (const year of [2025, 2026] as const) {
      const pack = getFederalTaxPack(year);
      assert.equal(pack.seniorDeductionPerPersonCents, dollars(6_000));
      assert.equal(pack.seniorDeductionPhaseoutRateBps, 600);
      assert.equal(pack.seniorDeductionPhaseoutThreshold.single, dollars(75_000));
      assert.equal(pack.seniorDeductionPhaseoutThreshold.mfj, dollars(150_000));
    }
    assert.equal(getFederalTaxPack(2024).seniorDeductionPerPersonCents, 0);
  });

  it('allows Single age 65+ below $75k MAGI a full $6,000 senior deduction', () => {
    const res = computeForm1040(seniorReturn(2025, 50_000));
    assert.equal(res.agiCents, dollars(50_000));
    assert.equal(res.seniorDeductionCents, dollars(6_000));
    assert.equal(res.standardDeductionCents, dollars(15_750 + 2_000));
    assert.equal(res.taxableIncomeCents, dollars(50_000 - 17_750 - 6_000));
  });

  it('phases a Single age 65+ filer at $100k MAGI to $4,500 ($6,000 − $1,500)', () => {
    const res = computeForm1040(seniorReturn(2025, 100_000));
    assert.equal(res.agiCents, dollars(100_000));
    assert.equal(res.seniorDeductionCents, dollars(4_500));
    assert.equal(
      computeSeniorDeduction(seniorReturn(2025, 100_000), dollars(100_000), getFederalTaxPack(2025)),
      dollars(4_500),
    );
  });

  it('fully phases out a Single age 65+ filer at $175k+ MAGI to $0', () => {
    assert.equal(computeForm1040(seniorReturn(2025, 175_000)).seniorDeductionCents, 0);
    assert.equal(computeForm1040(seniorReturn(2026, 180_000)).seniorDeductionCents, 0);
  });

  it('allows MFJ with both spouses age 65+ below $150k MAGI a full $12,000 senior deduction', () => {
    const res = computeForm1040(seniorReturn(2025, 120_000, {
      filingStatus: 'mfj',
      spouse: { ...SPOUSE, age65OrOlder: true },
    }));
    assert.equal(res.agiCents, dollars(120_000));
    assert.equal(res.seniorDeductionCents, dollars(12_000));
    assert.equal(res.standardDeductionCents, dollars(31_500 + 3_200));
  });

  it('phases MFJ with both spouses age 65+ at $200k MAGI to $6,000 ($3,000 each)', () => {
    const res = computeForm1040(seniorReturn(2025, 200_000, {
      filingStatus: 'mfj',
      spouse: { ...SPOUSE, age65OrOlder: true },
    }));
    assert.equal(res.agiCents, dollars(200_000));
    // IRC §151(d)(5)(C)(iii) reduces each $6,000 by 6% of MAGI over $150,000.
    // Excess $50,000 × 6% = $3,000; each spouse keeps $3,000.
    assert.equal(res.seniorDeductionCents, dollars(6_000));
  });

  it('returns $0 senior deduction for an under-65 taxpayer', () => {
    const res = computeForm1040({
      ...seniorReturn(2025, 50_000),
      taxpayer: TAXPAYER,
    });
    assert.equal(res.seniorDeductionCents, 0);
    assert.equal(res.standardDeductionCents, dollars(15_750));
  });

  it('denies the senior deduction to married filing separately and to TY2024 returns', () => {
    const mfs = computeForm1040(seniorReturn(2025, 50_000, { filingStatus: 'mfs' }));
    assert.equal(mfs.seniorDeductionCents, 0);
    assert.equal(mfs.standardDeductionCents, dollars(15_750 + 1_600));

    const ty2024 = computeForm1040(seniorReturn(2024, 50_000));
    assert.equal(ty2024.seniorDeductionCents, 0);
    assert.equal(ty2024.standardDeductionCents, dollars(14_600 + 1_950));
  });

  it('allows the senior deduction for itemizers and exposes it on worksheets and the 1040 trace', () => {
    const input = seniorReturn(2025, 60_000, {
      scheduleA: {
        stateAndLocalTaxesCents: dollars(8_000),
        mortgageInterestCents: dollars(12_000),
        charitableContributionsCents: dollars(3_000),
      },
    });
    const res = computeForm1040(input);
    assert.equal(res.deductionUsed, 'itemized');
    assert.equal(res.itemizedDeductionCents, dollars(8_000 + 12_000 + 3_000));
    assert.equal(res.seniorDeductionCents, dollars(6_000));
    assert.equal(res.taxableIncomeCents, dollars(60_000 - 23_000 - 6_000));
    assert.equal(res.trace.find((t) => t.line === '13b')?.amountCents, dollars(6_000));

    const bundle = buildForm1040Worksheets(input);
    assert.equal(bundle.worksheetMap.get('1040:L13b')?.finalReturnTotalCents, dollars(6_000));
    assert.equal(bundle.worksheetMap.get('1040:L15')?.finalReturnTotalCents, res.taxableIncomeCents);
  });

  it('gives MFJ with one spouse age 65+ a $6,000 senior deduction below the joint phaseout', () => {
    const res = computeForm1040(seniorReturn(2026, 90_000, {
      filingStatus: 'mfj',
      spouse: { ...SPOUSE, age65OrOlder: false },
    }));
    assert.equal(res.seniorDeductionCents, dollars(6_000));
  });

  it('keeps TY2025 senior deduction on Form 1040 line 13b and moves TY2026 to line 13a', () => {
    assert.equal(form1040SeniorDeductionLine(2025), '13b');
    assert.equal(form1040QbiDeductionLine(2025), '13a');
    assert.equal(form1040SeniorDeductionLine(2026), '13a');
    assert.equal(form1040QbiDeductionLine(2026), '13b');

    const ty2025 = computeForm1040(seniorReturn(2025, 60_000));
    assert.equal(ty2025.trace.find((t) => t.line === '13b')?.amountCents, dollars(6_000));
    assert.equal(ty2025.trace.find((t) => t.line === '13b')?.label.includes('seniors'), true);
    assert.equal(ty2025.trace.find((t) => t.line === '13a')?.label.includes('Qualified Business Income'), true);
    const ty2025Ws = buildForm1040Worksheets(seniorReturn(2025, 60_000));
    assert.equal(ty2025Ws.worksheetMap.get('1040:L13b')?.finalReturnTotalCents, dollars(6_000));
    assert.equal(ty2025Ws.worksheetMap.has('1040:L13a'), false);

    const ty2026 = computeForm1040(seniorReturn(2026, 60_000));
    assert.equal(ty2026.trace.find((t) => t.line === '13a')?.amountCents, dollars(6_000));
    assert.equal(ty2026.trace.find((t) => t.line === '13a')?.label.includes('seniors'), true);
    assert.equal(ty2026.trace.find((t) => t.line === '13b')?.label.includes('Qualified Business Income'), true);
    const ty2026Ws = buildForm1040Worksheets(seniorReturn(2026, 60_000));
    assert.equal(ty2026Ws.worksheetMap.get('1040:L13a')?.finalReturnTotalCents, dollars(6_000));
    assert.equal(ty2026Ws.worksheetMap.has('1040:L13b'), false);
    assert.equal(ty2026Ws.worksheetMap.get('1040:L15')?.finalReturnTotalCents, ty2026.taxableIncomeCents);
  });

  it('adds §911 exclusion into senior-deduction MAGI so $70k AGI + $20k FEIE phases out by $900', () => {
    const input = seniorReturn(2025, 70_000, { foreignEarnedIncomeExclusionCents: dollars(20_000) });
    const magi = computeSeniorDeductionMagiCents(input, dollars(70_000));
    assert.equal(magi, dollars(90_000));
    const phaseout = dollars(900);
    assert.equal(phaseout, dollars(15_000) * 0.06);
    const res = computeForm1040(input);
    assert.equal(res.agiCents, dollars(70_000));
    assert.equal(res.seniorDeductionCents, dollars(6_000) - phaseout);
    assert.equal(
      computeSeniorDeduction(input, magi, getFederalTaxPack(2025)),
      dollars(5_100),
    );
  });

  it('defaults omitted §§911/931/933 exclusions to $0 and adds §931/§933 into MAGI when present', () => {
    const omitted = seniorReturn(2026, 70_000);
    assert.equal(computeSeniorDeductionMagiCents(omitted, dollars(70_000)), dollars(70_000));
    assert.equal(computeForm1040(omitted).seniorDeductionCents, dollars(6_000));

    const possessions = seniorReturn(2026, 70_000, {
      section931ExclusionCents: dollars(10_000),
      section933ExclusionCents: dollars(10_000),
    });
    assert.equal(computeSeniorDeductionMagiCents(possessions, dollars(70_000)), dollars(90_000));
    assert.equal(computeForm1040(possessions).seniorDeductionCents, dollars(5_100));
  });

  it('fails closed on negative §§911/931/933 exclusion amounts', () => {
    assert.throws(
      () => computeForm1040(seniorReturn(2025, 70_000, { foreignEarnedIncomeExclusionCents: -1 })),
      /foreignEarnedIncomeExclusionCents/,
    );
  });
});
