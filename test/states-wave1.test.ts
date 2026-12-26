import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForm1040,
  dollars,
  getStatePlugin,
  listAllStates,
  listImplementedStateCodes,
  registerStatePlugin,
  STATE_TAX_CONTRACT,
} from '../src/index.ts';

function sampleFederal(taxYear: 2024 | 2025 | 2026, filingStatus: 'single' | 'mfj', wagesDollars: number) {
  return computeForm1040({
    taxYear,
    filingStatus,
    filingMode: 'diy',
    taxpayer: { firstName: 'Tyler', lastName: 'Tolbert', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '100 Main', city: 'Lake Charles', state: 'LA', zip: '70601' },
    w2s: [{ employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(wagesDollars), federalWithheldCents: dollars(10_000), socialSecurityWagesCents: dollars(wagesDollars), medicareWagesCents: dollars(wagesDollars) }],
  });
}

describe('50-State + DC Plugin Architecture (sovereign.state-tax.v1) & Wave 1', () => {
  it('registers all 51 jurisdictions (50 states + DC) and all 10 Wave 1 built-in plugins', () => {
    const all = listAllStates();
    assert.equal(all.length, 51);
    const wave1 = listImplementedStateCodes();
    assert.deepEqual([...wave1].sort(), ['AK', 'FL', 'LA', 'NH', 'NV', 'SD', 'TN', 'TX', 'WA', 'WY']);
    assert.throws(() => getStatePlugin('ZZ'), /not yet loaded/);
  });

  it('computes Louisiana IT-540 exact 2024 multi-bracket AND 2025 Act 11 flat 3% ($12.5k / $25k std ded)', () => {
    const la = getStatePlugin('LA');
    // 2024 Single $90,000 AGI, 0 dependents (official LDR IT-540 Tax Table):
    // Base at $50,750-$51,000 midpoint ($50,875) with $4,500 bottom-up exemption = $1,498;
    // plus 4.25% * ($90,000 - $51,000 = $39,000) = $1,658 => $3,156 total tax.
    const la2024 = la.computeIndividual({ taxYear: 2024, filingStatus: 'single', federal: sampleFederal(2024, 'single', 90_000), stateWithheldCents: dollars(3_500) });
    assert.equal(la2024.formId, 'IT-540');
    assert.equal(la2024.stateDeductionCents, dollars(4_500));
    assert.equal(la2024.stateTaxableIncomeCents, dollars(85_500));
    assert.equal(la2024.stateTaxCents, dollars(3_156));
    assert.equal(la2024.refundCents, dollars(344));

    // 2024 Single within $250 table steps (<= $51,000): $38,100 -> $38,000-$38,250 midpoint $38,125 -> $1,045
    const la2024Mid = la.computeIndividual({ taxYear: 2024, filingStatus: 'single', federal: sampleFederal(2024, 'single', 38_100) });
    assert.equal(la2024Mid.stateTaxCents, dollars(1_045));

    // 2024 HOH $50,800 with 5 dependents (exemption $14,000 spills from 1.85% into 3.50% bracket): official LDR table = $1,297
    const la2024Hoh = la.computeIndividual({ taxYear: 2024, filingStatus: 'hoh', federal: sampleFederal(2024, 'single', 50_800), dependentsCount: 5 });
    assert.equal(la2024Hoh.stateTaxCents, dollars(1_297));

    // 2024 MFJ > $101,000 ($121,000, 0 deps): base at $101k ($2,958) + 4.25% * $20,000 ($850) = $3,808
    const la2024Mfj = la.computeIndividual({ taxYear: 2024, filingStatus: 'mfj', federal: sampleFederal(2024, 'mfj', 121_000) });
    assert.equal(la2024Mfj.stateTaxCents, dollars(3_808));

    // 2024 income <= combined exemption yields $0 tax
    const la2024Zero = la.computeIndividual({ taxYear: 2024, filingStatus: 'single', federal: sampleFederal(2024, 'single', 4_000) });
    assert.equal(la2024Zero.stateTaxCents, 0);

    // 2025 Act 11 Single $90,000 AGI: ded $12,500 => taxable $77,500 * 3.0% = $2,325.00
    const la2025Single = la.computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: sampleFederal(2025, 'single', 90_000), stateWithheldCents: dollars(2_000) });
    assert.equal(la2025Single.stateDeductionCents, dollars(12_500));
    assert.equal(la2025Single.stateTaxableIncomeCents, dollars(77_500));
    assert.equal(la2025Single.stateTaxCents, dollars(2_325));
    assert.equal(la2025Single.amountOwedCents, dollars(325));

    // 2025 Act 11 MFJ $125,000 AGI: ded $25,000 => taxable $100,000 * 3.0% = $3,000.00
    const la2025Mfj = la.computeIndividual({ taxYear: 2025, filingStatus: 'mfj', federal: sampleFederal(2025, 'mfj', 125_000) });
    assert.equal(la2025Mfj.stateDeductionCents, dollars(25_000));
    assert.equal(la2025Mfj.stateTaxCents, dollars(3_000));

    // 2026 Act 11 Form IT-540: 3.00% (not 3.09% withholding) with $12,875 / $25,750 std ded
    const la2026Single = la.computeIndividual({ taxYear: 2026, filingStatus: 'single', federal: sampleFederal(2026, 'single', 90_000) });
    assert.equal(la2026Single.packStatus, 'FINAL');
    assert.equal(la2026Single.stateDeductionCents, dollars(12_875));
    assert.equal(la2026Single.stateTaxableIncomeCents, dollars(77_125));
    assert.equal(la2026Single.stateTaxCents, 231_375); // 3.00% of $77,125
    const la2026Mfj = la.computeIndividual({ taxYear: 2026, filingStatus: 'mfj', federal: sampleFederal(2026, 'mfj', 125_000) });
    assert.equal(la2026Mfj.stateDeductionCents, dollars(25_750));
    assert.equal(la2026Mfj.stateTaxCents, 297_750); // 3.00% of $99,250
  });

  it('computes Louisiana CIFT-620 (2024 tiered, 2025 Act 6 flat 5.5%, 2026 franchise repeal) & IT-565', () => {
    const la = getStatePlugin('LA');
    const pship = la.computeBusiness({ taxYear: 2025, entityType: 'partnership', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(200_000) });
    assert.equal(pship.formId, 'IT-565');
    assert.equal(pship.totalStateBusinessTaxCents, 0);

    const corp2024 = la.computeBusiness({ taxYear: 2024, entityType: 'c-corp', grossReceiptsCents: dollars(1_000_000), netIncomeCents: dollars(200_000), netWorthOrAssetsCents: dollars(500_000) });
    assert.equal(corp2024.formId, 'CIFT-620');
    assert.ok(corp2024.incomeOrExciseTaxCents > 0);
    assert.equal(corp2024.franchiseOrGrossReceiptsTaxCents, dollars(550)); // $2.75/$1000 * 200k

    const corp2025 = la.computeBusiness({ taxYear: 2025, entityType: 'c-corp', grossReceiptsCents: dollars(1_000_000), netIncomeCents: dollars(120_000), netWorthOrAssetsCents: dollars(500_000) });
    assert.equal(corp2025.incomeOrExciseTaxCents, dollars(5_500)); // 5.5% of (120k - 20k)
    assert.equal(corp2025.franchiseOrGrossReceiptsTaxCents, dollars(550));

    const corp2026 = la.computeBusiness({ taxYear: 2026, entityType: 'c-corp', grossReceiptsCents: dollars(1_000_000), netIncomeCents: dollars(120_000), netWorthOrAssetsCents: dollars(500_000) });
    assert.equal(corp2026.franchiseOrGrossReceiptsTaxCents, 0); // Repealed 2026
  });

  it('computes all 9 no-individual-income-tax states and their real business/franchise forms', () => {
    const fed = sampleFederal(2025, 'single', 150_000);
    // TX: below & above $2.47M threshold
    const tx = getStatePlugin('TX');
    assert.equal(tx.computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: fed }).stateTaxCents, 0);
    const txSmall = tx.computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(1_000_000), netIncomeCents: dollars(200_000) });
    assert.equal(txSmall.totalStateBusinessTaxCents, 0);
    assert.ok(txSmall.additionalFormsRequired.some((f) => f.includes('PIR')));
    const txBig = tx.computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(5_000_000), netIncomeCents: dollars(500_000), naicsCategory: 'retail-wholesale' });
    assert.ok(txBig.franchiseOrGrossReceiptsTaxCents > 0);

    // WA: Capital Gains >$270k + B&O
    const wa = getStatePlugin('WA');
    const waInd = wa.computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: fed, stateLongTermCapGainsCents: dollars(370_000) });
    assert.equal(waInd.stateTaxCents, dollars(7_000)); // 7% of $100k excess
    assert.ok(wa.computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(100_000) }).franchiseOrGrossReceiptsTaxCents > 0);

    // TN, FL, NH, NV, AK, SD, WY
    assert.ok(getStatePlugin('TN').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(150_000), netWorthOrAssetsCents: dollars(400_000) }).totalStateBusinessTaxCents > 0);
    assert.equal(getStatePlugin('FL').computeBusiness({ taxYear: 2025, entityType: 'c-corp', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(150_000) }).incomeOrExciseTaxCents, dollars(5_500));
    assert.equal(getStatePlugin('FL').computeBusiness({ taxYear: 2025, entityType: 's-corp', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(150_000) }).incomeOrExciseTaxCents, 0);
    assert.ok(getStatePlugin('NH').computeBusiness({ taxYear: 2025, entityType: 'c-corp', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(100_000), compensationAndInterestBaseCents: dollars(400_000) }).totalStateBusinessTaxCents > 0);
    assert.ok(getStatePlugin('NV').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(6_000_000), netIncomeCents: dollars(500_000) }).franchiseOrGrossReceiptsTaxCents > 0);
    assert.ok(getStatePlugin('AK').computeBusiness({ taxYear: 2025, entityType: 'c-corp', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(100_000) }).incomeOrExciseTaxCents > 0);
    assert.ok(getStatePlugin('SD').computeBusiness({ taxYear: 2025, entityType: 'bank', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(100_000) }).franchiseOrGrossReceiptsTaxCents > 0);
    assert.equal(getStatePlugin('WY').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(100_000), netIncomeCents: dollars(20_000), netWorthOrAssetsCents: dollars(50_000) }).franchiseOrGrossReceiptsTaxCents, dollars(60));
  });

  it('supports drop-in registration of Wave 2/3 state plugins via registerStatePlugin()', () => {
    registerStatePlugin({
      contract: STATE_TAX_CONTRACT,
      stateCode: 'CO',
      name: 'Colorado',
      wave: 2,
      computeIndividual: (i) => ({
        contract: STATE_TAX_CONTRACT, stateCode: 'CO', formId: 'DR 0104', taxYear: i.taxYear, packStatus: 'FINAL',
        hasIndividualIncomeTax: true, stateAgiCents: i.federal.agiCents, stateDeductionCents: 0, stateTaxableIncomeCents: i.federal.taxableIncomeCents,
        stateTaxCents: Math.round(i.federal.taxableIncomeCents * 0.044), stateWithholdingAndPaymentsCents: 0, refundCents: 0,
        amountOwedCents: Math.round(i.federal.taxableIncomeCents * 0.044), sourceUrl: 'https://tax.colorado.gov', notes: ['Custom Wave 2 plugin'],
      }),
      computeBusiness: (i) => ({
        contract: STATE_TAX_CONTRACT, stateCode: 'CO', formId: 'DR 0112', taxYear: i.taxYear, packStatus: 'FINAL',
        incomeOrExciseTaxCents: 0, franchiseOrGrossReceiptsTaxCents: 0, totalStateBusinessTaxCents: 0, amountOwedCents: 0, refundCents: 0,
        additionalFormsRequired: [], sourceUrl: 'https://tax.colorado.gov', notes: [],
      }),
    });
    assert.equal(getStatePlugin('CO').name, 'Colorado');
  });
});
