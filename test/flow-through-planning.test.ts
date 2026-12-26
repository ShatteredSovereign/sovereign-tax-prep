/**
 * Tests for Linked Entity-to-Owner K-1 Flow-Through Planning & Multi-Owner Quarterly Estimates.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  TaxPrepError,
  allocateExactCentsByBps,
  computeProFormaK1s,
  dollars,
  renderFlowThroughReportHtml,
  runEntityFlowThroughPlanning,
  type EntityFlowThroughInput,
  type Form1040Input,
  type LinkedOwnerProfile,
} from '../src/index.ts';
import { executePlanCommand } from '../src/cli/planning-command.ts';

function makeTaxpayer(firstName: string, lastName: string, state = 'LA') {
  return {
    firstName,
    lastName,
    ssn: '123-45-6789',
    dob: '1960-05-15',
    streetAddress: '100 Main St',
    city: 'Lake Charles',
    state,
    zip: '70601',
  };
}

function make1040(overrides: Partial<Form1040Input>): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: makeTaxpayer('Alex', 'Owner'),
    ...overrides,
  };
}

function buildThreeOwnerSCorpInput(): EntityFlowThroughInput {
  const owner1: LinkedOwnerProfile = {
    ownerId: 'o1',
    ownerName: 'Alice Founder (MFJ)',
    ownershipBps: 5_000,
    isActiveMaterialParticipant: true,
    officerSalaryCents: dollars(150_000),
    officerSalaryFedWithholdingCents: dollars(25_000),
    officerSalaryStateWithholdingCents: dollars(4_000),
    stateCode: 'LA',
    medicareEnrolledCount: 2,
    individualBaseline: make1040({
      filingStatus: 'mfj',
      taxpayer: makeTaxpayer('Alice', 'Founder'),
      spouse: makeTaxpayer('Bob', 'Founder'),
      w2s: [{
        employerName: 'Spouse Hospital Corp',
        employerEin: '12-3456789',
        wagesCents: dollars(180_000),
        federalWithheldCents: dollars(30_000),
        socialSecurityWagesCents: dollars(176_100),
        medicareWagesCents: dollars(180_000),
        stateCode: 'LA',
        stateWagesCents: dollars(180_000),
        stateWithheldCents: dollars(5_000),
      }],
    }),
    estimateProfile: {
      priorYearAgiCents: dollars(400_000),
      priorYearTaxCents: dollars(95_000),
      priorYearOverpaymentAppliedCents: dollars(2_000),
      statePriorYearTaxCents: dollars(12_000),
      stateProjectedWithholdingCents: dollars(9_000),
    },
  };

  const owner2: LinkedOwnerProfile = {
    ownerId: 'o2',
    ownerName: 'Carlos Operator (Single)',
    ownershipBps: 3_333,
    isActiveMaterialParticipant: true,
    officerSalaryCents: dollars(100_000),
    officerSalaryFedWithholdingCents: dollars(16_000),
    stateCode: 'LA',
    medicareEnrolledCount: 0,
    individualBaseline: make1040({
      filingStatus: 'single',
      taxpayer: makeTaxpayer('Carlos', 'Operator'),
    }),
    estimateProfile: {
      priorYearAgiCents: dollars(140_000),
      priorYearTaxCents: dollars(28_000),
      completedQuarters: 2,
      actualPaymentsMade: { q1Cents: dollars(3_000), q2Cents: dollars(3_000) },
      statePriorYearTaxCents: dollars(4_500),
    },
  };

  const owner3: LinkedOwnerProfile = {
    ownerId: 'o3',
    ownerName: 'Dana Passive Investor',
    ownershipBps: 1_667,
    isActiveMaterialParticipant: false,
    officerSalaryCents: 0,
    stateCode: 'TX',
    medicareEnrolledCount: 1,
    individualBaseline: make1040({
      filingStatus: 'single',
      taxpayer: makeTaxpayer('Dana', 'Investor', 'TX'),
      w2s: [{
        employerName: 'External Tech Employer',
        employerEin: '98-7654321',
        wagesCents: dollars(200_000),
        federalWithheldCents: dollars(40_000),
        socialSecurityWagesCents: dollars(176_100),
        medicareWagesCents: dollars(200_000),
      }],
      forms1099Int: [{ payerName: 'Treasury Direct', taxableInterestCents: dollars(10_000) }],
    }),
    estimateProfile: {
      priorYearAgiCents: dollars(220_000),
      priorYearTaxCents: dollars(45_000),
      projectedWithholdingCents: 0,
    },
  };

  return {
    entity: {
      entityId: 'ent-scorp-1',
      entityName: 'Gulf Coast Precision Mfg Inc.',
      entityEin: '72-1234567',
      entityType: '1120-S',
      taxYear: 2025,
      stateCode: 'LA',
      baseline: {
        ordinaryBusinessIncomeCents: 100_000_001, // $1,000,000.01 odd-penny!
        section179Cents: 5_000_003, // $50,000.03
        netLtcg1231Cents: 2_500_001, // $25,000.01
        qbiW2WagesCents: 40_000_001, // $400,000.01
        qbiUbiaCents: 120_000_007, // $1,200,000.07
        ptetElectionCents: 1_500_001, // $15,000.01
      },
    },
    owners: [owner1, owner2, owner3],
    scenarios: [
      {
        id: 'revenue-surge',
        name: 'Q4 Revenue Surge (+$600k)',
        description: 'Major new contract closes in Q4',
        ordinaryBusinessIncomeDeltaCents: dollars(600_000),
        ownerCompensationOverrides: { o1: dollars(180_000) },
      },
      {
        id: 'sec179-equip',
        name: 'Buy $300k CNC Equipment (§179)',
        description: 'Year-end Section 179 equipment purchase',
        section179DeltaCents: dollars(300_000),
        qbiUbiaDeltaCents: dollars(300_000),
      },
    ],
  };
}

test('3-owner S-Corp: exact-cent K-1 tie-out on odd pennies, IRMAA cliff, passive NIIT, and per-owner 1040-ES', () => {
  const input = buildThreeOwnerSCorpInput();
  const res = runEntityFlowThroughPlanning(input);

  assert.equal(res.ownerCount, 3);
  assert.equal(res.allScenarios.length, 3);

  // Verify exact-cent K-1 reconciliation across EVERY scenario
  for (const sc of res.allScenarios) {
    const et = sc.k1Batch.entityTotals;
    const rec = sc.k1Batch.reconciliation;
    assert.equal(rec.box1OrdinaryIncomeCents, et.entityBox1OrdinaryCents);
    assert.equal(rec.section179Cents, et.section179Cents);
    assert.equal(rec.officerSalaryCents, et.totalOwnerCompensationCents);
    assert.equal(rec.ltcg1231Cents, et.netLtcg1231Cents);
    assert.equal(rec.qbiW2WagesCents, et.qbiW2WagesCents);
    assert.equal(rec.qbiUbiaCents, et.qbiUbiaCents);
    assert.equal(rec.ptetCreditCents, et.ptetElectionCents);
  }

  // Owner 1 (MFJ, spouse W-2 preserved, 110% safe harbor, IRMAA enrolled = 2)
  const o1Base = res.baseline.owners[0]!;
  const o1Surge = res.scenarios[0]!.owners[0]!;
  assert.equal(o1Base.federal.wagesCents, dollars(330_000)); // $180k spouse + $150k officer W-2!
  assert.equal(o1Surge.federal.wagesCents, dollars(360_000)); // $180k spouse + $180k officer W-2!
  assert.equal(o1Base.quarterlyEstimates.safeHarborRateBps, 11_000);
  assert.ok(o1Surge.totalCombinedTaxCents > o1Base.totalCombinedTaxCents);
  assert.ok(o1Surge.irmaaHouseholdAnnualCents >= o1Base.irmaaHouseholdAnnualCents);
  assert.ok(o1Base.ptetCreditAppliedCents > 0);

  // Owner 2 (Single, active, mid-year Q1-Q2 paid)
  const o2Base = res.baseline.owners[1]!;
  const o2Equip = res.scenarios[1]!.owners[1]!;
  assert.equal(o2Base.passiveK1NiitDeltaCents, 0);
  assert.equal(o2Base.irmaaHouseholdAnnualCents, 0);
  assert.equal(o2Base.quarterlyEstimates.installments.length, 4);
  assert.ok(o2Equip.totalCombinedTaxCents < o2Base.totalCombinedTaxCents);

  // Owner 3 (Single, passive investor -> 3.8% NIIT on passive K-1 Box 1, TX = $0 state tax)
  const o3Base = res.baseline.owners[2]!;
  const o3Surge = res.scenarios[0]!.owners[2]!;
  assert.ok(o3Base.passiveK1NiitDeltaCents > 0, 'Passive K-1 Box 1 must trigger 3.8% NIIT');
  assert.ok(o3Surge.passiveK1NiitDeltaCents > o3Base.passiveK1NiitDeltaCents);
  assert.equal(o3Base.netStateTaxCents, 0);
  assert.equal(o3Base.quarterlyEstimates.stateSchedule?.hasIndividualIncomeTax, false);
  assert.ok(o1Surge.irmaaCliffCrossed, 'Owner 1 (MFJ) should cross IRMAA Tier 5 cliff on revenue surge');

  // Group-wide totals tie out cleanly
  const sumOwnerTax = res.scenarios[0]!.owners.reduce((a, o) => a + o.totalCombinedTaxCents, 0);
  assert.equal(res.scenarios[0]!.groupTotals.totalCombinedTaxCents, sumOwnerTax);
  assert.equal(
    res.scenarios[0]!.groupTotals.deltaCombinedTaxVsBaselineCents,
    res.scenarios[0]!.groupTotals.totalCombinedTaxCents - res.baseline.groupTotals.totalCombinedTaxCents,
  );
});

test('2-owner Partnership (1065): unequal guaranteed payments (SE tax, excluded from QBI) + $5M asset sale What-If', () => {
  const input: EntityFlowThroughInput = {
    entity: {
      entityId: 'ent-1065-1',
      entityName: 'Bayou Advisory Partners LP',
      entityType: '1065',
      taxYear: 2025,
      stateCode: 'LA',
      baseline: {
        ordinaryBusinessIncomeCents: dollars(500_000),
        section179Cents: dollars(40_000),
        qbiW2WagesCents: dollars(120_000),
        qbiUbiaCents: dollars(200_000),
      },
    },
    owners: [
      {
        ownerId: 'p1',
        ownerName: 'Managing Partner',
        ownershipBps: 6_000,
        isActiveMaterialParticipant: true,
        guaranteedPaymentCents: dollars(120_000),
        individualBaseline: make1040({ filingStatus: 'mfj', taxpayer: makeTaxpayer('Morgan', 'Lead') }),
        estimateProfile: { priorYearAgiCents: dollars(300_000), priorYearTaxCents: dollars(70_000) },
      },
      {
        ownerId: 'p2',
        ownerName: 'Limited Partner',
        ownershipBps: 4_000,
        isActiveMaterialParticipant: false,
        guaranteedPaymentCents: dollars(40_000),
        individualBaseline: make1040({ filingStatus: 'single', taxpayer: makeTaxpayer('Pat', 'Limited') }),
        estimateProfile: { priorYearAgiCents: dollars(120_000), priorYearTaxCents: dollars(24_000) },
      },
    ],
    scenarios: [
      {
        id: 'asset-sale-5m',
        name: '$5M Business Asset Sale',
        description: 'Entity sells operating assets for $5M with $3.5M LTCG and $500k recapture',
        ordinaryBusinessIncomeDeltaCents: dollars(500_000),
        netLtcg1231Cents: dollars(3_500_000),
        saleProceedsCents: dollars(5_000_000),
      },
    ],
  };

  const res = runEntityFlowThroughPlanning(input);
  const p1Base = res.baseline.owners[0]!;
  const p2Base = res.baseline.owners[1]!;
  const p1Sale = res.scenarios[0]!.owners[0]!;
  const p2Sale = res.scenarios[0]!.owners[1]!;

  // Guaranteed payments are Box 4 (not officer salary) and subject to SE tax for BOTH partners
  assert.equal(p1Base.k1.guaranteedPaymentsCents, dollars(120_000));
  assert.equal(p1Base.k1.officerSalaryCents, 0);
  assert.equal(p2Base.k1.guaranteedPaymentsCents, dollars(40_000));
  assert.ok(p1Base.federal.selfEmploymentTaxCents > 0);
  assert.ok(p2Base.federal.selfEmploymentTaxCents > 0);
  // Active partner pays SE tax on Box 1 + GP; limited partner pays SE tax on GP only
  assert.ok(p1Base.federal.selfEmploymentTaxCents > p2Base.federal.selfEmploymentTaxCents);

  // Asset sale flows LTCG & sale proceeds exact-cent 60/40
  assert.equal(p1Sale.k1.ltcg1231Cents, dollars(2_100_000));
  assert.equal(p2Sale.k1.ltcg1231Cents, dollars(1_400_000));
  assert.equal(p1Sale.k1.allocatedSaleProceedsCents, dollars(3_000_000));
  assert.equal(p2Sale.k1.allocatedSaleProceedsCents, dollars(2_000_000));
  assert.ok(res.scenarios[0]!.groupTotals.totalNetAfterTaxCashCents > res.baseline.groupTotals.totalNetAfterTaxCashCents);

  // Determinism check
  const res2 = runEntityFlowThroughPlanning(input);
  assert.equal(JSON.stringify(res), JSON.stringify(res2));
});

test('allocateExactCentsByBps handles zero and negative odd-penny losses with exact tie-out', () => {
  assert.deepEqual(allocateExactCentsByBps(0, [5_000, 3_333, 1_667]), [0, 0, 0]);
  const loss = allocateExactCentsByBps(-100_000_001, [5_000, 3_333, 1_667]);
  assert.equal(loss.reduce((a, b) => a + b, 0), -100_000_001);
  assert.ok(loss.every((v) => v < 0));
});

test('HTML report renders cleanly, escapes XSS payloads, and CLI stax plan flow-through works end-to-end', () => {
  const input = buildThreeOwnerSCorpInput();
  const xssInput: EntityFlowThroughInput = {
    ...input,
    entity: { ...input.entity, entityName: 'Evil <script>alert(1)</script> Corp' },
    owners: input.owners.map((o, i) => (i === 0 ? { ...o, ownerName: '<img src=x onerror=alert(2)>' } : o)),
  };
  const result = runEntityFlowThroughPlanning(xssInput);
  const html = renderFlowThroughReportHtml(result);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<img src=x onerror=alert(2)>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('Exact-Cent Reconciliation'));
  assert.ok(html.includes('window.print()'));

  // CLI end-to-end test
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stax-ft-'));
  try {
    const inPath = path.join(tmpDir, 'input.json');
    const htmlPath = path.join(tmpDir, 'report.html');
    fs.writeFileSync(inPath, JSON.stringify(input), 'utf8');
    let stdout = '';
    const code = executePlanCommand(['plan', 'flow-through', inPath, '--html', htmlPath], {
      stdout: (s) => { stdout += s; },
    });
    assert.equal(code, 0);
    const parsed = JSON.parse(stdout) as { ownerCount: number };
    assert.equal(parsed.ownerCount, 3);
    const writtenHtml = fs.readFileSync(htmlPath, 'utf8');
    assert.ok(writtenHtml.includes('Gulf Coast Precision Mfg Inc.'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Adversarial fail-closed validation rejects invalid ownership sums, duplicates, zero owners, bad overrides', () => {
  const base = buildThreeOwnerSCorpInput();

  // Ownership sum !== 10,000
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    owners: base.owners.map((o, i) => (i === 0 ? { ...o, ownershipBps: 4_999 } : o)),
  }), TaxPrepError);

  // Negative / zero / NaN ownership
  assert.throws(() => allocateExactCentsByBps(100, [10_001, -1]), TaxPrepError);
  assert.throws(() => allocateExactCentsByBps(100, []), TaxPrepError);
  assert.throws(() => allocateExactCentsByBps(100, [Number.NaN, 10_000]), TaxPrepError);

  // Zero-owner roster
  assert.throws(() => runEntityFlowThroughPlanning({ ...base, owners: [] }), TaxPrepError);

  // Duplicate ownerId
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    owners: [
      { ...base.owners[0]!, ownerId: 'dup', ownershipBps: 5_000 },
      { ...base.owners[1]!, ownerId: 'dup', ownershipBps: 5_000 },
    ],
  }), TaxPrepError);

  // Empty ownerId / entityId
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    entity: { ...base.entity, entityId: '   ' },
  }), TaxPrepError);
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    owners: [{ ...base.owners[0]!, ownerId: ' ', ownershipBps: 10_000 }],
  }), TaxPrepError);

  // Too many scenarios (> 6)
  const sevenScenarios = Array.from({ length: 7 }, (_, i) => ({ id: 's' + String(i), name: 'S' + String(i) }));
  assert.throws(() => runEntityFlowThroughPlanning({ ...base, scenarios: sevenScenarios }), TaxPrepError);

  // Duplicate scenario id or reserved "baseline"
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    scenarios: [{ id: 'baseline', name: 'Bad' }],
  }), TaxPrepError);

  // Unknown ownerId in ownerCompensationOverrides & negative override
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    scenarios: [{ id: 's1', name: 'S1', ownerCompensationOverrides: { ghost: 100 } }],
  }), TaxPrepError);
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    scenarios: [{ id: 's1', name: 'S1', ownerCompensationOverrides: { o1: -100 } }],
  }), TaxPrepError);

  // Invalid medicareEnrolledCount
  assert.throws(() => runEntityFlowThroughPlanning({
    ...base,
    owners: [{ ...base.owners[0]!, ownershipBps: 10_000, medicareEnrolledCount: 3 as unknown as 2 }],
  }), TaxPrepError);

  // Negative section179 rejected
  assert.throws(() => computeProFormaK1s(base.entity, base.owners, {
    id: 'neg179',
    name: 'Neg 179',
    section179Cents: -1,
  }), TaxPrepError);
});
