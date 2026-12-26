import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  buildForm1040Worksheets,
  buildOverrideSupportPackage,
  createGovernedOverride,
  dollars,
  runCli,
  writeJsonAtomic,
  type Form1040Input,
} from '../src/index.ts';
import { getSupportInfo } from '../src/support/support-info.ts';

function sampleInput(): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: {
      firstName: 'Jordan',
      lastName: 'Vance',
      ssn: '123-45-6789',
      dob: '1988-05-14',
      streetAddress: '400 Ryan St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    w2s: [
      {
        employerName: 'Calcasieu Engineering LLC',
        employerEin: '72-1234567',
        wagesCents: dollars(85_000),
        federalWithheldCents: dollars(14_000),
        socialSecurityWagesCents: dollars(85_000),
        medicareWagesCents: dollars(85_000),
      },
    ],
  };
}

function bundleWithOverride() {
  const input = sampleInput();
  const base = buildForm1040Worksheets(input, { stateCode: 'LA' });
  const ovr = createGovernedOverride(base.worksheetMap.get('1040:L1z')!, {
    worksheetId: '1040:L1z',
    valueCents: dollars(87_000),
    reason: 'Corrected W-2c Box 1',
    preparer: 'Alex',
    preparerRole: 'staff',
  });
  return { input, overrides: [ovr], bundle: buildForm1040Worksheets(input, { stateCode: 'LA', overrides: [ovr] }) };
}

async function run(argv: string[]): Promise<string> {
  const out: string[] = [];
  const errs: string[] = [];
  const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => errs.push(t) });
  assert.equal(code, 0, errs.join(' '));
  return out.join('\n');
}

describe('override-support-package buildSha matches support-info', () => {
  it('reports the same short build SHA as getSupportInfo instead of the hardcoded "local"', () => {
    const { bundle } = bundleWithOverride();
    const pkg = buildOverrideSupportPackage({ bundle });
    const info = getSupportInfo();
    assert.equal(pkg.header.buildSha, info.buildSha);
    assert.match(pkg.header.buildSha, /^([0-9a-f]{7,12}|unknown)$/);
    assert.notEqual(pkg.header.buildSha, 'local');
    assert.ok(pkg.text.includes(`(build: ${info.buildSha})`));
    assert.ok(!pkg.text.includes('(build: local)'));
  });

  it('honors a valid explicit build SHA and rejects a non-SHA override the same way support-info does', () => {
    const { bundle } = bundleWithOverride();
    const explicit = buildOverrideSupportPackage({ bundle, buildSha: 'ABCDEF1234567890' });
    assert.equal(explicit.header.buildSha, 'abcdef123456');
    assert.equal(explicit.header.buildSha, getSupportInfo({ buildSha: 'ABCDEF1234567890' }).buildSha);

    const bogus = buildOverrideSupportPackage({ bundle, buildSha: 'C:\\Users\\bob' }); // data-guard: allow (synthetic path fixture)
    assert.equal(bogus.header.buildSha, getSupportInfo({ buildSha: 'C:\\Users\\bob' }).buildSha); // data-guard: allow (synthetic path fixture)
    assert.ok(!bogus.text.includes('bob'));
  });

  it('stax override-support-package CLI output carries the same buildSha as stax support-info --json', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-osp-sha-'));
    try {
      const { input, overrides } = bundleWithOverride();
      const inputPath = join(dir, 'return.json');
      const overridesPath = join(dir, 'overrides.json');
      writeJsonAtomic(inputPath, input);
      writeJsonAtomic(overridesPath, overrides);

      const info = JSON.parse(await run(['support-info', '--json'])) as { buildSha: string };
      const text = await run(['override-support-package', inputPath, '--overrides', overridesPath]);
      const json = JSON.parse(await run(['override-support-package', inputPath, '--overrides', overridesPath, '--json'])) as {
        header: { buildSha: string };
        text: string;
      };
      assert.match(info.buildSha, /^([0-9a-f]{7,12}|unknown)$/);
      assert.ok(text.includes(`(build: ${info.buildSha})`), text);
      assert.ok(!text.includes('(build: local)'));
      assert.equal(json.header.buildSha, info.buildSha);
      assert.ok(json.text.includes(`(build: ${info.buildSha})`));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
