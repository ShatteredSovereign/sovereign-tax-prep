/**
 * Hostile-input and CLI regression tests for P1/P2 fail-closed validation.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  computeForm1040,
  dollars,
  generateMef1040Xml,
  isValidSsn,
  runCli,
  type Form1040Input,
} from '../src/index.ts';
import {
  assertCalendarDate,
  assertFilingStatus,
  assertUsStateCode,
  assertValidSsn,
  digitsOnly,
  isCalendarDate,
  isUsStateCode,
} from '../src/core/identity.ts';
import { resolveStatePayments } from '../src/states/payments.ts';
import { validateTaxpayerBlock } from '../src/mef/ty2026-form4868.ts';
import { mefCommandExitCode } from '../src/cli/return-commands.ts';

const VALID: Form1040Input = {
  taxYear: 2025,
  filingStatus: 'single',
  filingMode: 'diy',
  taxpayer: {
    firstName: 'Hostile', lastName: 'Case', ssn: '123-45-6789', dob: '1990-01-01',
    streetAddress: '100 Main', city: 'Lake Charles', state: 'LA', zip: '70601',
  },
  w2s: [{
    employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(50_000),
    federalWithheldCents: dollars(5_000), socialSecurityWagesCents: dollars(50_000),
    medicareWagesCents: dollars(50_000), stateCode: 'LA', stateWithheldCents: dollars(1_500),
  }],
};

async function run(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('Hostile Form 1040 input validation and CLI fail-closed behavior', () => {
  it('rejects negative W-2 wages and withholding with a clear validation error', () => {
    assert.throws(
      () => computeForm1040({ ...VALID, w2s: [{ ...VALID.w2s![0]!, wagesCents: -1 }] }),
      /wagesCents must be a non-negative/,
    );
    assert.throws(
      () => computeForm1040({ ...VALID, w2s: [{ ...VALID.w2s![0]!, federalWithheldCents: -100 }] }),
      /federalWithheldCents must be a non-negative/,
    );
  });

  it('rejects missing, all-zero, and statutorily invalid SSNs without crashing', () => {
    assert.equal(isValidSsn(undefined), false);
    assert.equal(isValidSsn('000-00-0000'), false);
    assert.equal(isValidSsn('666-12-3456'), false);
    assert.equal(isValidSsn('900-12-3456'), false);
    assert.equal(isValidSsn('123-00-4567'), false);
    assert.equal(isValidSsn('123-45-0000'), false);
    assert.equal(isValidSsn('400-00-1032'), true);
    assert.throws(() => computeForm1040({ ...VALID, taxpayer: { ...VALID.taxpayer, ssn: undefined as unknown as string } }), /taxpayer.ssn is required/);
    assert.throws(() => computeForm1040({ ...VALID, taxpayer: { ...VALID.taxpayer, ssn: '000-00-0000' } }), /valid 9-digit SSN/);
  });

  it('rejects impossible calendar dates, unknown state codes, and invalid filing status', () => {
    assert.equal(isCalendarDate('2026-02-30'), false);
    assert.equal(isCalendarDate('2024-02-29'), true);
    assert.equal(isUsStateCode('ZZ'), false);
    assert.throws(() => computeForm1040({ ...VALID, taxpayer: { ...VALID.taxpayer, dob: '2026-02-30' } }), /real calendar date/);
    assert.throws(() => computeForm1040({ ...VALID, taxpayer: { ...VALID.taxpayer, state: 'ZZ' } }), /2-letter US state/);
    assert.throws(
      () => computeForm1040({ ...VALID, filingStatus: 'married' as Form1040Input['filingStatus'] }),
      /filingStatus must be one of single, mfj, mfs, hoh, qss/,
    );
  });

  it('credits W-2 Box 17 Louisiana withholding in stax compute --state LA', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-wh-'));
    try {
      const inputPath = join(dir, 'return.json');
      writeFileSync(inputPath, JSON.stringify(VALID));
      const result = await run(['compute', inputPath, '--state', 'LA']);
      assert.equal(result.code, 0);
      const parsed = JSON.parse(result.stdout) as { state: { stateWithholdingAndPaymentsCents: number } };
      assert.equal(parsed.state.stateWithholdingAndPaymentsCents, 150_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('treats compute --help as help, rejects unknown flags, and exits non-zero when MeF is invalid', async () => {
    const help = await run(['compute', '--help']);
    assert.equal(help.code, 0);
    assert.ok(help.stdout.includes('Usage: stax compute'));
    assert.equal(help.stderr, '');

    const dir = mkdtempSync(join(tmpdir(), 'stax-hostile-'));
    try {
      const inputPath = join(dir, 'return.json');
      writeFileSync(inputPath, JSON.stringify(VALID));
      const unknown = await run(['compute', inputPath, '--bogus']);
      assert.equal(unknown.code, 1);
      assert.ok(unknown.stderr.includes('Unknown flag: --bogus'));

      const badPath = join(dir, 'bad.json');
      writeFileSync(badPath, JSON.stringify({
        ...VALID,
        filingMode: 'diy',
        selfSelectPin: undefined,
        taxpayer: { ...VALID.taxpayer, ssn: '000-00-0000' },
      }));
      const badSsnCompute = await run(['compute', badPath]);
      assert.equal(badSsnCompute.code, 1);
      assert.ok(!badSsnCompute.stderr.includes("Cannot read properties of undefined"));

      const mefInvalid = await run(['mef', inputPath, '--software-id', 'bad', '--etin', '1', '--efin', '12']);
      assert.equal(mefInvalid.code, 1);
      const mefJson = JSON.parse(mefInvalid.stdout) as { valid: boolean };
      assert.equal(mefJson.valid, false);

      const mefHelp = await run(['mef', '--help']);
      assert.equal(mefHelp.code, 0);
      assert.ok(mefHelp.stdout.includes('Usage: stax mef'));

      const badJsonPath = join(dir, 'bad.json');
      writeFileSync(badJsonPath, '{not-json');
      const badJson = await run(['compute', badJsonPath]);
      assert.equal(badJson.code, 1);
      assert.ok(badJson.stderr.includes('not valid JSON'));
      const badPkgJson = await run(['client-copy', badJsonPath]);
      assert.equal(badPkgJson.code, 1);

      const topLevelPath = join(dir, 'top-level.json');
      writeFileSync(topLevelPath, JSON.stringify({
        ...VALID,
        w2s: [{ ...VALID.w2s![0]!, stateWithheldCents: undefined }],
        stateWithheldCents: dollars(800),
        stateEstimatedPaymentsCents: dollars(200),
      }));
      const topLevel = await run(['compute', topLevelPath, '--state', 'LA']);
      assert.equal(topLevel.code, 0);
      const topParsed = JSON.parse(topLevel.stdout) as { state: { stateWithholdingAndPaymentsCents: number } };
      assert.equal(topParsed.state.stateWithholdingAndPaymentsCents, dollars(1_000));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('covers remaining identity, payment, MeF, and validation branches', () => {
    assert.equal(digitsOnly(undefined), '');
    assert.equal(isValidSsn(123456789), false);
    assert.equal(isCalendarDate(20260230), false);
    assert.equal(isCalendarDate('2026/02/28'), false);
    assert.equal(isUsStateCode(12), false);
    assert.throws(() => assertValidSsn(123456789, 'taxpayer.ssn'), /9-digit SSN string/);
    assert.throws(() => assertCalendarDate(undefined, 'taxpayer.dob'), /required/);
    assert.throws(() => assertCalendarDate({ year: 2026 }, 'taxpayer.dob'), /real calendar date/);
    assert.throws(() => assertUsStateCode(undefined, 'taxpayer.state'), /required/);
    assert.throws(() => assertUsStateCode(true, 'taxpayer.state'), /2-letter US state/);
    assert.throws(() => assertFilingStatus(null), /filingStatus must be one of/);

    assert.throws(() => computeForm1040({ ...VALID, taxpayer: undefined as unknown as Form1040Input['taxpayer'] }), /taxpayer is required/);
    assert.throws(() => computeForm1040({ ...VALID, taxYear: 2023 as Form1040Input['taxYear'] }), /Unsupported federal tax year/);
    assert.throws(() => computeForm1040({ ...VALID, filingMode: 'paid' as Form1040Input['filingMode'] }), /filingMode must be/);
    assert.throws(() => computeForm1040({ ...VALID, w2s: [{ ...VALID.w2s![0]!, wagesCents: 'x' as unknown as number }] }), /non-negative integer/);
    assert.throws(() => computeForm1040({ ...VALID, w2s: 'nope' as unknown as Form1040Input['w2s'] }), /w2s must be an array/);
    assert.throws(() => computeForm1040({ ...VALID, estimatedTaxPaymentsCents: -1 }), /estimatedTaxPaymentsCents/);
    assert.throws(() => computeForm1040(null as unknown as Form1040Input), /JSON object/);

    const noW2 = resolveStatePayments({ ...VALID, w2s: undefined, stateWithheldCents: dollars(500), stateEstimatedPaymentsCents: dollars(250) });
    assert.equal(noW2.stateWithheldCents, dollars(500));
    assert.equal(noW2.stateEstimatedPaymentsCents, dollars(250));

    const fed = computeForm1040(VALID);
    const missingTp = generateMef1040Xml(
      { ...VALID, taxpayer: undefined as unknown as Form1040Input['taxpayer'] },
      fed,
      { softwareId: '12345678', softwareVersion: '0.1.0', etin: '54321', efin: '720001', mode: 'ATS' },
    );
    assert.equal(missingTp.valid, false);
    assert.ok(missingTp.xml.includes('<PrimarySSN></PrimarySSN>'));

    const issues: { severity: 'error' | 'warning'; ruleCode: string; field: string; message: string }[] = [];
    validateTaxpayerBlock(undefined as unknown as Form1040Input['taxpayer'], 'primaryTaxpayer', 'PRODUCTION', issues);
    assert.ok(issues.some((i) => i.ruleCode === 'MEF-SSN-001'));
    const prodIssues: typeof issues = [];
    validateTaxpayerBlock(VALID.taxpayer, 'primaryTaxpayer', 'PRODUCTION', prodIssues);
    assert.equal(prodIssues.length, 0);

    assert.equal(mefCommandExitCode(JSON.stringify({ valid: true })), 0);
    assert.equal(mefCommandExitCode(JSON.stringify({ valid: false })), 1);
  });
});
