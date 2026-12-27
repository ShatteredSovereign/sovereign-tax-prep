/**
 * CLI regressions: compute --form 1065, 1120-S distributions mapping, and stax compare.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dollars, runCli } from '../src/index.ts';

async function run(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('CLI Form 1065, 1120-S distributions, and stax compare', () => {
  it('computes Form 1065 from stax 1065 and stax compute --form 1065', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-1065-'));
    const inputPath = join(dir, 'pship.json');
    writeFileSync(inputPath, JSON.stringify({
      taxYear: 2025,
      entityName: 'Advisory Partners LP',
      ein: '88-7654321',
      grossReceiptsCents: dollars(200_000),
      otherDeductionsCents: dollars(50_000),
      separatelyStatedTaxExemptInterestCents: dollars(1_000),
      owners: [
        { name: 'GP', tin: '111-11-1111', ownershipBps: 5000, guaranteedPaymentsCents: dollars(30_000), generalPartner: true },
        { name: 'LP', tin: '222-22-2222', ownershipBps: 5000, generalPartner: false },
      ],
    }));
    try {
      const help = await run(['--help']);
      assert.equal(help.code, 0);
      assert.ok(help.stdout.includes('1065 <input.json>'));
      assert.ok(help.stdout.includes('--form 1040|1120-S|1065'));
      assert.ok(help.stdout.includes('compare <prior.json> <current.json>'));

      const direct = await run(['1065', inputPath]);
      assert.equal(direct.code, 0, direct.stderr);
      const parsed = JSON.parse(direct.stdout) as {
        form: string;
        ordinaryBusinessIncomeCents: number;
        k1s: { taxExemptInterestCents: number; selfEmploymentEarningsCents: number }[];
      };
      assert.equal(parsed.form, '1065');
      assert.equal(parsed.ordinaryBusinessIncomeCents, dollars(120_000));
      assert.equal(parsed.k1s[0]?.selfEmploymentEarningsCents, dollars(90_000));
      assert.equal(parsed.k1s[0]?.taxExemptInterestCents, dollars(500));

      const viaCompute = await run(['compute', '--form', '1065', inputPath]);
      assert.equal(viaCompute.code, 0, viaCompute.stderr);
      assert.equal(JSON.parse(viaCompute.stdout).form, '1065');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('maps 1120-S CLI distributionsCents onto shareholder K-1 Box 16D', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-1120s-dist-'));
    const inputPath = join(dir, 'scorp.json');
    writeFileSync(inputPath, JSON.stringify({
      taxYear: 2025,
      entityName: 'Dist S-Corp',
      ein: '88-1234567',
      grossReceiptsCents: dollars(80_000),
      distributionsCents: dollars(32_000),
      separatelyStatedInterestCents: dollars(1_000),
      separatelyStatedTaxExemptInterestCents: dollars(400),
      owners: [
        { name: 'A', tin: '123-45-6789', ownershipBps: 6000, distributionsCents: dollars(12_000) },
        { name: 'B', tin: '234-56-7890', ownershipBps: 4000, distributionsCents: dollars(20_000) },
      ],
    }));
    try {
      const result = await run(['compute', '--form', '1120-S', inputPath]);
      assert.equal(result.code, 0, result.stderr);
      const parsed = JSON.parse(result.stdout) as {
        k1s: { distributionsCents: number; interestIncomeCents: number; taxExemptInterestCents: number }[];
      };
      assert.equal(parsed.k1s[0]?.distributionsCents, dollars(12_000));
      assert.equal(parsed.k1s[1]?.distributionsCents, dollars(20_000));
      assert.equal(parsed.k1s[0]?.interestIncomeCents, dollars(600));
      assert.equal(parsed.k1s[0]?.taxExemptInterestCents, dollars(240));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('compares two computed returns line-by-line with dollar and percent deltas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-compare-'));
    const priorPath = join(dir, 'prior.json');
    const currentPath = join(dir, 'current.json');
    writeFileSync(priorPath, JSON.stringify({
      form: '1120-S',
      taxYear: 2024,
      ordinaryBusinessIncomeCents: dollars(100_000),
      k1s: [{ distributionsCents: dollars(10_000) }],
    }));
    writeFileSync(currentPath, JSON.stringify({
      form: '1120-S',
      taxYear: 2025,
      ordinaryBusinessIncomeCents: dollars(130_000),
      k1s: [{ distributionsCents: dollars(12_000) }],
    }));
    try {
      const json = await run(['compare', priorPath, currentPath, '--json']);
      assert.equal(json.code, 0, json.stderr);
      const parsed = JSON.parse(json.stdout) as {
        rows: { line: string; deltaCents: number; deltaBps: number | null; notable: boolean }[];
        notableCount: number;
      };
      const ordinary = parsed.rows.find((r) => r.line === 'ordinaryBusinessIncomeCents');
      assert.equal(ordinary?.deltaCents, dollars(30_000));
      assert.equal(ordinary?.deltaBps, 3_000);
      assert.equal(ordinary?.notable, true);
      assert.ok(parsed.notableCount > 0);

      const text = await run(['compare', priorPath, currentPath]);
      assert.equal(text.code, 0, text.stderr);
      assert.ok(text.stdout.includes('ordinaryBusinessIncomeCents'));
      assert.ok(text.stdout.includes('notable'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('computes Form 1040 Form 8582, Form 6781, and §1091 wash sales from the CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-1040-cpa-'));
    const inputPath = join(dir, 'r.json');
    writeFileSync(inputPath, JSON.stringify({
      taxYear: 2025,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: {
        firstName: 'Pat', lastName: 'Passive', ssn: '123-45-6789', dob: '1980-04-15',
        streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601',
      },
      w2s: [{
        employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(100_000),
        federalWithheldCents: dollars(10_000), socialSecurityWagesCents: dollars(100_000), medicareWagesCents: dollars(100_000),
      }],
      scheduleEProperties: [{
        propertyAddress: '200 Oak', rentsReceivedCents: dollars(5_000), expensesCents: dollars(45_000),
        passiveActivity: true, activeParticipation: true,
      }],
    }));
    const capitalPath = join(dir, 'cap.json');
    writeFileSync(capitalPath, JSON.stringify({
      taxYear: 2025,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: {
        firstName: 'Pat', lastName: 'Passive', ssn: '123-45-6789', dob: '1980-04-15',
        streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601',
      },
      w2s: [{
        employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(90_000),
        federalWithheldCents: dollars(10_000), socialSecurityWagesCents: dollars(90_000), medicareWagesCents: dollars(90_000),
      }],
      form6781: { section1256GainLossCents: dollars(10_000) },
      forms1099B: [{
        description: 'AAPL', dateAcquired: '2025-01-02', dateSold: '2025-06-15',
        proceedsCents: dollars(8_000), costBasisCents: dollars(10_000), term: 'short', basisReportedToIrs: true,
      }],
      openSecurityLots: [{ description: 'AAPL', dateAcquired: '2025-06-20', costBasisCents: dollars(8_100) }],
    }));
    try {
      const pal = await run(['compute', inputPath]);
      assert.equal(pal.code, 0, pal.stderr);
      const palParsed = JSON.parse(pal.stdout) as { federal: { form8582DisallowedLossCents: number } };
      assert.equal(palParsed.federal.form8582DisallowedLossCents, dollars(15_000));

      const capital = await run(['compute', capitalPath]);
      assert.equal(capital.code, 0, capital.stderr);
      const capParsed = JSON.parse(capital.stdout) as {
        federal: { form6781ShortTermCents: number; form6781LongTermCents: number; washSaleDisallowedCents: number };
      };
      assert.equal(capParsed.federal.form6781ShortTermCents, dollars(4_000));
      assert.equal(capParsed.federal.form6781LongTermCents, dollars(6_000));
      assert.equal(capParsed.federal.washSaleDisallowedCents, dollars(2_000));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
