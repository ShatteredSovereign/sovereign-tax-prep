/**
 * Branch coverage for CPA schedules, wash sales, Form 8582, and CLI fail-closed paths.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  allocateByOwnershipBps,
  computeForm1040,
  computeForm1065,
  computeForm1120,
  computeForm1120S,
  computeForm8582,
  computeSpecialAllowanceCents,
  detectWashSales,
  dollars,
  runCli,
} from '../src/index.ts';
import { compareComputedReturns } from '../src/cli/compare-command.ts';

const TAXPAYER = {
  firstName: 'Pat', lastName: 'Cover', ssn: '123-45-6789', dob: '1980-04-15',
  streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601',
};

async function run(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('CPA coverage branches', () => {
  it('covers Form 8582 allowed-all, MFS, MAGI override, prior SALY, and non-participation', () => {
    assert.equal(computeSpecialAllowanceCents(dollars(40_000), 'mfs', false), 0);
    assert.equal(computeSpecialAllowanceCents(dollars(50_000), 'mfs', true), dollars(12_500));
    assert.equal(computeSpecialAllowanceCents(dollars(80_000), 'mfs', true), 0);

    const allowed = computeForm8582({
      taxYear: 2025, filingStatus: 'single', filingMode: 'diy', taxpayer: TAXPAYER,
      scheduleEProperties: [{
        propertyAddress: 'Gain rental', rentsReceivedCents: dollars(10_000), expensesCents: dollars(2_000),
        passiveActivity: true,
      }],
      form8582: { magiCents: dollars(90_000) },
    }, dollars(90_000));
    assert.equal(allowed?.disallowedPassiveLossCents, 0);
    assert.equal(allowed?.netPassiveCents, dollars(8_000));

    const prior = computeForm1040({
      taxYear: 2025, filingStatus: 'single', filingMode: 'diy', taxpayer: TAXPAYER,
      w2s: [{ employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(90_000), federalWithheldCents: 0, socialSecurityWagesCents: dollars(90_000), medicareWagesCents: dollars(90_000) }],
      scheduleEProperties: [{
        propertyAddress: 'No participate', rentsReceivedCents: 0, expensesCents: dollars(5_000),
        passiveActivity: true, activeParticipation: false,
      }],
      priorYearSaly: { passiveActivityLossCarryforwardCents: dollars(1_000) },
    });
    assert.equal(prior.form8582DisallowedLossCents, dollars(6_000));
  });

  it('covers wash-sale quantity matching, pre-sale window, gains, and invalid dates', () => {
    const before = detectWashSales(
      [{ description: 'IBM', dateAcquired: '2025-03-01', dateSold: '2025-06-15', proceedsCents: dollars(5_000), costBasisCents: dollars(8_000), term: 'short', basisReportedToIrs: true, quantity: 10 }],
      [{ description: 'IBM', dateAcquired: '2025-05-20', costBasisCents: dollars(5_100), quantity: 4 }],
    );
    assert.equal(before.totalDisallowedCents, dollars(1_200));
    assert.equal(before.rows[0]?.code, 'W');

    const gain = detectWashSales(
      [{ description: 'IBM', dateAcquired: '2025-01-01', dateSold: '2025-02-01', proceedsCents: dollars(9_000), costBasisCents: dollars(8_000), term: 'short', basisReportedToIrs: true }],
      undefined,
    );
    assert.equal(gain.totalDisallowedCents, 0);

    assert.throws(() => detectWashSales(
      [{ description: 'X', dateAcquired: '2025-01-01', dateSold: 'bad', proceedsCents: 1, costBasisCents: 2, term: 'short', basisReportedToIrs: true }],
      undefined,
    ), /calendar date/);
  });

  it('covers Form 7203 AE&P dividends, contributions-only basis, loan repayment, and skipped owners', () => {
    const res = computeForm1120S({
      taxYear: 2025, entityName: 'Cover S', ein: '88-1234567', grossReceiptsCents: dollars(20_000),
      separatelyStatedDividendsCents: dollars(1_000),
      nondeductibleExpensesCents: dollars(500),
      distributionsCents: dollars(18_000),
      scheduleM2: { beginningAaaCents: dollars(2_000), accumulatedEarningsAndProfitsCents: dollars(4_000), otherAdditionsCents: dollars(100), otherReductionsCents: dollars(50), taxExemptExpensesCents: dollars(25) },
      owners: [
        {
          name: 'A', tin: '123-45-6789', ownershipBps: 10_000,
          capitalContributionsCents: dollars(1_000),
          beginningDebtBasisCents: dollars(2_000),
          shareholderLoanAdvancesCents: dollars(500),
          shareholderLoanRepaymentsCents: dollars(200),
        },
      ],
    });
    assert.ok(res.form7203[0]);
    assert.ok((res.form7203[0]?.dividendDistributionsCents ?? 0) >= 0);

    const skipped = computeForm1120S({
      taxYear: 2025, entityName: 'No basis', ein: '88-1234567', grossReceiptsCents: dollars(1_000),
      owners: [{ name: 'A', tin: '1', ownershipBps: 10_000 }],
    });
    assert.equal(skipped.form7203.length, 0);

    const corp = computeForm1120({
      taxYear: 2025, entityName: 'C', ein: '88-9999999', grossReceiptsCents: dollars(10_000),
      scheduleLBeginning: { totalAssetsCents: dollars(5_000), totalLiabilitiesAndEquityCents: dollars(5_000) },
    });
    assert.equal(corp.scheduleL?.balanced, true);
  });

  it('covers partner-basis skip, liability decrease, allocate remainder, and 1065 without owners', () => {
    const skipped = computeForm1065({
      taxYear: 2025, entityName: 'No basis LP', ein: '88-1', grossReceiptsCents: dollars(1_000),
      owners: [{ name: 'A', tin: '1', ownershipBps: 10_000 }],
    });
    assert.equal(skipped.partnerBasis.length, 0);

    const decrease = computeForm1065({
      taxYear: 2025, entityName: 'Liab LP', ein: '88-2', grossReceiptsCents: dollars(5_000),
      owners: [{
        name: 'A', tin: '1', ownershipBps: 10_000,
        beginningOutsideBasisCents: dollars(10_000),
        beginningRecourseLiabilitiesShareCents: dollars(4_000),
        recourseLiabilitiesShareCents: dollars(1_000),
      }],
    });
    assert.equal(decrease.partnerBasis[0]?.liabilityShareDecreaseCents, dollars(3_000));

    const shares = allocateByOwnershipBps(1, [
      { name: 'A', tin: '1', ownershipBps: 3333 },
      { name: 'B', tin: '2', ownershipBps: 3333 },
      { name: 'C', tin: '3', ownershipBps: 3334 },
    ]);
    assert.equal(shares.reduce((a, b) => a + b, 0), 1);
    assert.deepEqual(allocateByOwnershipBps(100, []), []);
    assert.deepEqual(allocateByOwnershipBps(0, [{ name: 'A', tin: '1', ownershipBps: 10_000 }]), [0]);
  });

  it('covers CLI fail-closed business/compare paths, help, wrappers, and compute-from-input compare', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-cpa-cov-'));
    try {
      const missing = await run(['1065', join(dir, 'nope.json')]);
      assert.notEqual(missing.code, 0);

      const badJson = join(dir, 'bad.json');
      writeFileSync(badJson, '{');
      assert.notEqual((await run(['1120-s', badJson])).code, 0);

      const arr = join(dir, 'arr.json');
      writeFileSync(arr, '[]');
      assert.notEqual((await run(['1065', arr])).code, 0);

      const wrapped = join(dir, 'wrap.json');
      writeFileSync(wrapped, JSON.stringify({
        form: '1120-S',
        input: { taxYear: 2025, entityName: 'Wrap', ein: '88-1', grossReceiptsCents: dollars(2_000) },
      }));
      const wrapRes = await run(['1120-s', wrapped]);
      assert.equal(wrapRes.code, 0, wrapRes.stderr);

      const badOwner = join(dir, 'owner.json');
      writeFileSync(badOwner, JSON.stringify({
        taxYear: 2025, entityName: 'X', ein: '', grossReceiptsCents: 100, owners: [{ name: 'A', ownershipBps: 'x' }],
      }));
      assert.notEqual((await run(['1065', badOwner])).code, 0);

      const badL = join(dir, 'l.json');
      writeFileSync(badL, JSON.stringify({
        taxYear: 2025, entityName: 'X', ein: '', grossReceiptsCents: 100, scheduleLEnding: [],
      }));
      assert.notEqual((await run(['1120-s', badL])).code, 0);

      const badM2 = join(dir, 'm2.json');
      writeFileSync(badM2, JSON.stringify({
        taxYear: 2025, entityName: 'X', ein: '', grossReceiptsCents: 100, scheduleM2: [],
      }));
      assert.notEqual((await run(['1120-s', badM2])).code, 0);

      const badYear = join(dir, 'year.json');
      writeFileSync(badYear, JSON.stringify({ taxYear: '2025', entityName: 'X', ein: '', grossReceiptsCents: 100 }));
      assert.notEqual((await run(['1065', badYear])).code, 0);

      assert.equal((await run(['1065', '--help'])).code, 0);
      assert.equal((await run(['compare', '--help'])).stdout.includes('Usage: stax compare'), true);
      assert.notEqual((await run(['compare'])).code, 0);
      assert.notEqual((await run(['compare', '--bogus', 'a', 'b'])).code, 0);
      assert.notEqual((await run(['compare', join(dir, 'missing.json'), wrapped])).code, 0);
      assert.notEqual((await run(['compare', badJson, wrapped])).code, 0);

      const arrCmp = join(dir, 'arr-cmp.json');
      writeFileSync(arrCmp, '[]');
      assert.notEqual((await run(['compare', arrCmp, wrapped])).code, 0);

      const p1120s = join(dir, 'p1120s.json');
      const c1120s = join(dir, 'c1120s.json');
      const d1120s = join(dir, 'd1120s.json');
      writeFileSync(p1120s, JSON.stringify({ form: '1120-S', taxYear: 2025, entityName: 'S', ein: '88-3', grossReceiptsCents: dollars(8_000) }));
      writeFileSync(c1120s, JSON.stringify({ form: '1120S', taxYear: 2025, entityName: 'S', ein: '88-3', grossReceiptsCents: dollars(9_000) }));
      writeFileSync(d1120s, JSON.stringify({ taxYear: 2025, entityName: 'S', ein: '88-3', grossReceiptsCents: dollars(7_000) }));
      assert.equal((await run(['compare', p1120s, c1120s, '--json'])).code, 0);
      assert.equal((await run(['compare', d1120s, p1120s, '--json'])).code, 0);

      const prior1040 = join(dir, 'p1040.json');
      const curr1040 = join(dir, 'c1040.json');
      const input1040 = {
        taxYear: 2025, filingStatus: 'single', filingMode: 'diy', taxpayer: TAXPAYER,
        w2s: [{ employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(50_000), federalWithheldCents: dollars(5_000), socialSecurityWagesCents: dollars(50_000), medicareWagesCents: dollars(50_000) }],
      };
      writeFileSync(prior1040, JSON.stringify(input1040));
      writeFileSync(curr1040, JSON.stringify({ ...input1040, w2s: [{ ...input1040.w2s[0], wagesCents: dollars(60_000), socialSecurityWagesCents: dollars(60_000), medicareWagesCents: dollars(60_000) }] }));
      const cmp1040 = await run(['compare', prior1040, curr1040, '--json']);
      assert.equal(cmp1040.code, 0, cmp1040.stderr);

      const p1065 = join(dir, 'p1065.json');
      const c1065 = join(dir, 'c1065.json');
      writeFileSync(p1065, JSON.stringify({ form: '1065', taxYear: 2025, entityName: 'P', ein: '88-1', grossReceiptsCents: dollars(10_000) }));
      writeFileSync(c1065, JSON.stringify({ form: '1120', taxYear: 2025, entityName: 'C', ein: '88-2', grossReceiptsCents: dollars(12_000) }));
      assert.equal((await run(['compare', p1065, c1065, '--json'])).code, 0);

      const nested = compareComputedReturns(
        { federal: { agiCents: 100, totalTaxCents: 10, wagesCents: 100 } },
        { agiCents: 200, totalTaxCents: 20, wagesCents: 0 },
      );
      assert.equal(nested.priorForm, '1040');
      assert.ok(nested.rows.some((r) => r.flags.includes('LINE_ZEROED') || r.flags.includes('NEW_LINE') || r.deltaCents !== 0));

      const computed1040 = compareComputedReturns(
        { agiCents: 1, totalTaxCents: 1, wagesCents: 1 },
        { agiCents: 2, totalTaxCents: 1, wagesCents: 2 },
      );
      assert.equal(computed1040.priorForm, '1040');
      assert.throws(() => compareComputedReturns({ wagesCents: 1 }, { wagesCents: 2 }), /computable/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
