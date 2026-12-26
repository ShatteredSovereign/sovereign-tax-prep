import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFederalTaxPackFromJson } from '../src/tax-packs/builder.ts';
import {
  computeForm1040,
  computeForm1065,
  computeForm1120,
  computeQbiDeduction,
  computeSaversCredit,
  createEsignPacket,
  dollars,
  generateAccountantCopy,
  generateClientCopy,
  generateMef1040Xml,
  generateMefBusinessXml,
  getFederalTaxPack,
  getStatePlugin,
  renderPrintableReturnHtml,
  runCli,
  runRemoteKbaAttempt,
  startLocalUiServer,
  type Form1040Input,
  type MefSoftwareConfig,
} from '../src/index.ts';

const TP = {
  firstName: 'Alex',
  lastName: 'Smith',
  ssn: '123-45-6789',
  dob: '1985-06-01',
  streetAddress: '500 Oak St',
  city: 'Lake Charles',
  state: 'LA',
  zip: '70601',
};

const CFG: MefSoftwareConfig = { softwareId: '12345678', softwareVersion: '0.1.0', etin: '54321', efin: '720001', mode: 'ATS' };

describe('Adversarial, fault-injection & full branch coverage', () => {
  it('covers 1099-NEC, K-1s, 1099-R, Form 8606 zero-dist, QBI phaseout/loss, Saver tiers, MFS, and DIY-with-preparer warning', () => {
    const pack2025 = getFederalTaxPack(2025);
    const res = computeForm1040({
      taxYear: 2025,
      filingStatus: 'mfs',
      filingMode: 'diy',
      paidPreparer: {
        method: 'practitioner-pin', ptin: 'P12345678', efin: '720001', firmName: 'F', firmEin: '12-3456789',
        preparerName: 'P', firmPhone: '555', firmAddress: 'A', practitionerPin: '12345',
      },
      taxpayer: { ...TP, blind: true },
      forms1099Nec: [{ payerName: 'Client', nonemployeeCompensationCents: dollars(40_000), federalWithheldCents: dollars(1_000) }],
      forms1099R: [{ payerName: 'IRA', grossDistributionCents: dollars(5_000), taxableAmountCents: dollars(5_000), federalWithheldCents: dollars(500) }],
      scheduleK1s: [{
        entityName: 'LP', entityEin: '11-1111111', entityType: '1065',
        ordinaryBusinessIncomeCents: dollars(10_000), netRentalIncomeCents: dollars(2_000),
        interestIncomeCents: dollars(300), qualifiedDividendsCents: dollars(200), selfEmploymentEarningsCents: dollars(10_000),
      }],
      scheduleA: { stateAndLocalTaxesCents: dollars(8_000), medicalExpensesCents: dollars(1_000) },
      otherAdjustmentsToIncomeCents: dollars(1_000),
    });
    assert.equal(res.deductionUsed, 'standard'); // MFS SALT capped at $5k < $15k std
    assert.equal(res.eitcCents, 0); // MFS ineligible
    assert.ok(res.diagnostics.some((d) => d.code === 'DIY_WITH_PREPARER_IGNORED'));
    assert.equal(res.scheduleCNetProfitCents, dollars(40_000));

    // Form 8606 with zero distributions carries forward full basis
    const f8606Zero = computeForm1040({
      taxYear: 2025, filingStatus: 'single', filingMode: 'diy', taxpayer: TP,
      form8606: { priorYearBasisCents: dollars(3_000), currentYearNondeductibleContributionCents: dollars(7_000), totalTraditionalIraDistributionsCents: 0, yearEndTraditionalIraValueCents: dollars(10_000) },
    });
    assert.equal(f8606Zero.salyCarryforwards.iraBasisCents, dollars(10_000));

    // QBI phase-in above threshold and QBI negative loss carryforward
    const qbiPhased = computeQbiDeduction({
      currentYearQbiCents: dollars(100_000), priorYearQbiLossCents: 0, taxableBeforeQbiCents: dollars(222_300),
      netCapitalGainCents: 0, filingStatus: 'single', pack: pack2025,
    });
    assert.ok(qbiPhased.deductionCents > 0 && qbiPhased.deductionCents < dollars(20_000));
    const qbiLoss = computeQbiDeduction({
      currentYearQbiCents: -dollars(10_000), priorYearQbiLossCents: dollars(5_000), taxableBeforeQbiCents: dollars(50_000),
      netCapitalGainCents: 0, filingStatus: 'single', pack: pack2025,
    });
    assert.equal(qbiLoss.deductionCents, 0);
    assert.equal(qbiLoss.lossCarryforwardCents, dollars(15_000));

    // Saver's credit 50% / 20% / 10% / 0% tiers
    assert.equal(computeSaversCredit({ contributionsCents: dollars(2_000), agiCents: dollars(20_000), filingStatus: 'single', taxRemainingCents: dollars(5_000), pack: pack2025 }), dollars(1_000));
    assert.equal(computeSaversCredit({ contributionsCents: dollars(2_000), agiCents: dollars(25_000), filingStatus: 'single', taxRemainingCents: dollars(5_000), pack: pack2025 }), dollars(400));
    assert.equal(computeSaversCredit({ contributionsCents: dollars(2_000), agiCents: dollars(35_000), filingStatus: 'single', taxRemainingCents: dollars(5_000), pack: pack2025 }), dollars(200));
    assert.equal(computeSaversCredit({ contributionsCents: dollars(2_000), agiCents: dollars(90_000), filingStatus: 'single', taxRemainingCents: dollars(5_000), pack: pack2025 }), 0);
  });

  it('covers all Wave 1 no-income-tax state branches (2026 DRAFT, >$20M TX, NH below thresholds, WY large assets, SD non-bank, AK pass-through)', () => {
    const fed2026 = computeForm1040({ taxYear: 2026, filingStatus: 'single', filingMode: 'diy', taxpayer: TP });
    assert.equal(getStatePlugin('TX').computeIndividual({ taxYear: 2026, filingStatus: 'single', federal: fed2026 }).packStatus, 'DRAFT');
    assert.ok(getStatePlugin('TX').computeBusiness({ taxYear: 2026, entityType: 'c-corp', grossReceiptsCents: dollars(25_000_000), netIncomeCents: dollars(2_000_000) }).franchiseOrGrossReceiptsTaxCents > 0);
    assert.equal(getStatePlugin('WA').computeIndividual({ taxYear: 2026, filingStatus: 'single', federal: fed2026, stateLongTermCapGainsCents: dollars(50_000) }).formId, 'NONE');
    assert.ok(getStatePlugin('WA').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(100_000), netIncomeCents: dollars(20_000), naicsCategory: 'retail-wholesale' }).franchiseOrGrossReceiptsTaxCents > 0);
    assert.equal(getStatePlugin('NH').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(50_000), netIncomeCents: dollars(10_000), compensationAndInterestBaseCents: dollars(50_000) }).totalStateBusinessTaxCents, 0);
    assert.ok(getStatePlugin('NV').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(5_000_000), netIncomeCents: dollars(200_000), naicsCategory: 'retail-wholesale' }).franchiseOrGrossReceiptsTaxCents > 0);
    assert.equal(getStatePlugin('AK').computeBusiness({ taxYear: 2025, entityType: 'partnership', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(100_000) }).incomeOrExciseTaxCents, 0);
    assert.equal(getStatePlugin('SD').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(100_000) }).formId, 'NONE');
    assert.equal(getStatePlugin('WY').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(1_000_000), netIncomeCents: dollars(100_000), netWorthOrAssetsCents: dollars(1_000_000) }).franchiseOrGrossReceiptsTaxCents, dollars(200));
    assert.equal(getStatePlugin('LA').computeIndividual({ taxYear: 2024, filingStatus: 'mfj', federal: fed2026, dependentsCount: 2 }).stateDeductionCents, dollars(11_000));
    assert.ok(getStatePlugin('TX').computeBusiness({ taxYear: 2025, entityType: 'c-corp', grossReceiptsCents: dollars(5_000_000), netIncomeCents: dollars(400_000), naicsCategory: 'other' }).franchiseOrGrossReceiptsTaxCents > 0);
    assert.ok(getStatePlugin('FL').computeBusiness({ taxYear: 2025, entityType: 'bank', grossReceiptsCents: dollars(500_000), netIncomeCents: dollars(150_000) }).incomeOrExciseTaxCents > 0);
    assert.ok(getStatePlugin('WA').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: fed2026, stateLongTermCapGainsCents: dollars(300_000), stateEstimatedPaymentsCents: dollars(5_000) }).refundCents > 0);
    assert.equal(getStatePlugin('TN').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: fed2026, stateWithheldCents: dollars(100) }).refundCents, dollars(100));
    assert.ok(getStatePlugin('TX').computeBusiness({ taxYear: 2025, entityType: 'llc', grossReceiptsCents: dollars(100), netIncomeCents: 0, estimatedPaymentsCents: dollars(50) }).refundCents === dollars(50));
    assert.equal(getStatePlugin('WA').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: fed2026 }).stateTaxCents, 0);
    const draftFromJson = buildFederalTaxPackFromJson({
      meta: { taxYear: 2026, status: 'DRAFT', sourceAuthority: 'IRS', sourceUrl: 'https://irs.gov', revisionDate: '2026-01-01', notes: 'test' },
      stdSingle: 15000, stdMfj: 30000, stdHoh: 22500, addUnmarried: 2000, addMarried: 1600,
      ordSingle: [10000], ordMfj: [20000], ordMfs: [10000], ordHoh: [15000],
      ltcgSingle: [45000], ltcgMfj: [90000], ltcgMfs: [45000], ltcgHoh: [60000],
      ssWageBase: 180000, qbiSingle: 197300, qbiMfj: 394600,
      eitcRows: [[]], saversSingle: [], saversHoh: [], saversMfj: [],
    });
    assert.equal(draftFromJson.meta.status, 'DRAFT');
    assert.equal(draftFromJson.meta.taxYear, 2026);
  });

  it('covers Client/Accountant copies & Printable HTML for balance-due, even, CPA mode, and federal-only returns', () => {
    const owedInput: Form1040Input = {
      taxYear: 2025, filingStatus: 'single', filingMode: 'cpa', taxpayer: TP,
      w2s: [{ employerName: 'Co', employerEin: '12-3456789', wagesCents: dollars(100_000), federalWithheldCents: 0, socialSecurityWagesCents: dollars(100_000), medicareWagesCents: dollars(100_000) }],
    };
    const owedFed = computeForm1040(owedInput);
    const laOwed = getStatePlugin('LA').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: owedFed, stateWithheldCents: 0 });
    const clientOwed = generateClientCopy(owedFed, laOwed);
    assert.equal(clientOwed.paymentVoucher.required, true);
    assert.equal(clientOwed.paymentVoucher.form, '1040-V');
    assert.ok(clientOwed.summary.stateSummary?.includes('Due'));

    const evenFed = computeForm1040({ taxYear: 2025, filingStatus: 'single', filingMode: 'diy', taxpayer: TP });
    assert.equal(generateClientCopy(evenFed).summary.federalOutcome, 'Even ($0.00)');
    assert.equal(generateAccountantCopy(owedFed).stateResult, null);
    assert.ok(renderPrintableReturnHtml({ taxpayerName: 'Alex', federal: owedFed, state: laOwed, copyLabel: 'PAPER FILE COPY' }).includes('Due'));
    assert.ok(!renderPrintableReturnHtml({ taxpayerName: 'Alex', federal: evenFed, copyLabel: 'ACCOUNTANT / PREPARER COPY' }).includes('State Return'));
  });

  it('covers MeF validation errors (MFJ missing spouse, bad CPA creds, 1065/1120/bad EIN) and tampered KBA', async () => {
    const mfjBad: Form1040Input = { taxYear: 2025, filingStatus: 'mfj', filingMode: 'cpa', taxpayer: TP };
    const mfjRes = generateMef1040Xml(mfjBad, computeForm1040(mfjBad), CFG);
    assert.equal(mfjRes.valid, false);
    assert.ok(mfjRes.issues.some((i) => i.ruleCode === 'IND-002'));
    assert.ok(mfjRes.issues.some((i) => i.ruleCode === 'R0000-045'));

    const pship = computeForm1065({ taxYear: 2025, entityName: 'P', ein: '12-3456789', grossReceiptsCents: dollars(100_000) });
    assert.ok(generateMefBusinessXml(pship, CFG).xml.includes('IRS1065'));
    const corp = computeForm1120({ taxYear: 2025, entityName: 'C', ein: 'bad', grossReceiptsCents: dollars(100_000) });
    const corpMef = generateMefBusinessXml(corp, CFG);
    assert.equal(corpMef.valid, false);
    assert.ok(corpMef.xml.includes('IRS1120'));

    const pkt = createEsignPacket({
      formType: '8878', taxYear: 2025, taxpayerName: 'Alex', preparerEfin: '720001', preparerName: 'CPA',
      agiOrTotalIncomeCents: 0, totalTaxCents: 0, refundOrOwedCents: 0, returnDocumentHash: 'c'.repeat(64),
    });
    await assert.rejects(
      () => runRemoteKbaAttempt({ ...pkt, taxpayerName: 'Tampered' }, { providerName: 'M', verifyAnswers: () => Promise.resolve({ passed: true, providerName: 'M', referenceId: '1' }) }, { challengeId: '1', answers: [] }, { signatureText: '/s/ A', ipAddress: '127.0.0.1' }),
      /tampered/,
    );
  });

  it('covers CLI error paths and Web UI hostile JSON rejection', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-adv-'));
    const started = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const badJson = await fetch(`${started.url}/api/terms/accept`, { method: 'POST', body: '{invalid' });
      assert.equal(badJson.status, 400);
      const protoAttack = await fetch(`${started.url}/api/terms/accept`, { method: 'POST', body: '{"__proto__":{"x":1}}' });
      assert.equal(protoAttack.status, 400);
      const cpaCalc = await fetch(`${started.url}/api/quick-compute`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxYear: 2025, filingMode: 'cpa', filingStatus: 'single', stateCode: 'TX', wagesDollars: 50_000 }),
      });
      assert.equal(cpaCalc.status, 200);

      const out: string[] = [];
      const err: string[] = [];
      const io = { stdout: (t: string) => out.push(t), stderr: (t: string) => err.push(t), interactive: false };
      assert.equal(await runCli(['-v'], io), 0);
      assert.equal(await runCli(['-h'], io), 0);
      assert.equal(await runCli(['help'], io), 0);
      assert.equal(await runCli(['terms', '--data-dir', dir], io), 0);
      assert.equal(await runCli(['compute'], io), 1);
      assert.equal(await runCli(['compute', join(dir, 'nonexistent.json')], io), 1);
    } finally {
      await started.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
