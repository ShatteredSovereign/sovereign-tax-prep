/**
 * Adversarial Wave 2 P1: entity-typed Accounting handoffs must route to the
 * matching federal form and must never fabricate SSNs, EINs, or addresses.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runCli } from '../src/cli/main.ts';
import { computeReturnFromTaxHandoff } from '../src/handoff/handoff-compute.ts';
import { importTaxHandoff } from '../src/handoff/import-tax-handoff.ts';
import { ENTITY_PROFILE_SCHEMA_VERSION } from '../src/profile/entity-profile-types.ts';
import { startLocalUiServer } from '../src/ui/server.ts';

const FAKE_SSN = '123-45-6789';
const FAKE_STREET = '100 Harbor Blvd';
const FAKE_CITY = 'Lake Charles';

function canon(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  const rec = value as Record<string, unknown>;
  return '{' + Object.keys(rec).filter((k) => rec[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(rec[k])).join(',') + '}';
}

function seal(body: Record<string, unknown>): Record<string, unknown> {
  const clean = Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
  const payloadSha256 = createHash('sha256').update(canon(clean), 'utf8').digest('hex');
  return { ...clean, integrity: { algorithm: 'rfc8785-sha256', payloadSha256 } };
}

function sCorpHandoff(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    schemaVersion: 'sovereign.tax-handoff.v1',
    tier: 'business',
    entityType: 's_corp',
    form: '1120-S',
    returnType: '1120-S',
    entity: { name: 'Bayou Fabrication LLC' },
    taxIds: { ein: '72-7654321' },
    address: { line1: '400 Cypress St', city: 'Houma', state: 'LA', postalCode: '70360' },
    taxYear: 2025,
    generatedAt: '2025-12-31T23:59:59Z',
    booksHeadHash: 'b'.repeat(64),
    sixColumnTrialBalance: {
      asOf: '2025-12-31',
      unadjustedBalanced: true,
      adjustedBalanced: true,
      taxBalanced: true,
      rows: [
        { account: '1010', name: 'Operating Cash', class: 'A', unadjusted: '42000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '42000.00', tax: '42000.00' },
        { account: '1500', name: 'Equipment', class: 'A', unadjusted: '77150.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '77150.00', tax: '77150.00' },
        { account: '2000', name: 'Accounts Payable', class: 'L', unadjusted: '-8000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-8000.00', tax: '-8000.00' },
        { account: '3000', name: 'Retained Earnings', class: 'Q', unadjusted: '-34000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-34000.00', tax: '-34000.00' },
        { account: '4000', name: 'Fabrication Revenue', class: 'R', unadjusted: '-180000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-180000.00', tax: '-180000.00' },
        { account: '6100', name: 'Wages Expense', class: 'X', unadjusted: '70000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '70000.00', tax: '70000.00' },
        { account: '6500', name: 'Depreciation Expense', class: 'X', unadjusted: '32850.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '32850.00', tax: '32850.00' },
      ],
    },
    taxLineMappings: [],
    ...overrides,
  };
  return seal(body);
}

function entityProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
    legalName: 'Bayou Fabrication LLC',
    ein: '72-7654321',
    entityType: 's_corp',
    fiscalYearEnd: '12-31',
    accountingMethod: 'accrual',
    address: { line1: '400 Cypress St', city: 'Houma', state: 'LA', postalCode: '70360' },
    owners: [
      { name: 'Aimee Broussard', tin: '234-56-7890', ownershipPercent: 60 },
      { name: 'Luc Guidry', tin: '345-67-8901', ownershipPercent: 40 },
    ],
    ...overrides,
  };
}

function assertNoFabricatedPii(serialized: string): void {
  assert.equal(serialized.includes(FAKE_SSN), false, 'fabricated SSN leaked');
  assert.equal(serialized.includes(FAKE_STREET), false, 'fabricated street leaked');
  assert.equal(serialized.includes('"dob": "1980-01-01"'), false, 'fabricated DOB leaked');
}

async function run(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('Wave 2 P1 entity handoff routing and PII integrity', () => {
  it('routes an S-Corp sovereign.tax-handoff.v1 packet to Form 1120-S with $0 Schedule C SE tax', () => {
    const packet = sCorpHandoff();
    const imported = importTaxHandoff(packet);
    assert.equal(imported.form, '1120-S');
    assert.equal(imported.entityType, 's_corp');
    assert.equal(imported.form1040Input, undefined);
    assert.ok(imported.business !== undefined);
    assert.equal(imported.business.form, '1120-S');
    assert.equal(imported.business.selfEmploymentTaxCents, 0);

    const bundle = computeReturnFromTaxHandoff(packet, { stateCode: 'LA' });
    assert.equal(bundle.form, '1120-S');
    if (bundle.form !== '1120-S') throw new Error('S-Corp must compute as Form 1120-S');
    assert.equal(bundle.federal.form, '1120-S');
    assert.equal(bundle.selfEmploymentTaxCents, 0);
    assert.equal(bundle.federal.ordinaryBusinessIncomeCents, 7_715_000);
    assert.equal(bundle.scheduleL.cashCents, 4_200_000);
    assert.equal(bundle.scheduleL.totalAssetsCents, 11_915_000);
    assert.equal(bundle.scheduleL.liabilitiesAndEquityCents, 11_915_000);
    assert.equal(bundle.scheduleL.retainedEarningsCents, 11_115_000);
    assert.equal(bundle.scheduleL.balanced, true);
    assert.equal(bundle.scheduleK.ordinaryBusinessIncomeCents, 7_715_000);
    assert.equal('scheduleCNetProfitCents' in bundle.federal, false);
    assert.equal('selfEmploymentTaxCents' in bundle.federal, false);
    const serialized = JSON.stringify(bundle);
    assertNoFabricatedPii(serialized);
    assert.equal(serialized.includes('72-7654321'), true);
    assert.equal(serialized.includes('400 Cypress St'), true);
  });

  it('never fabricates 123-45-6789 or placeholder addresses when identity is missing', () => {
    const packet = sCorpHandoff();
    const stripped = Object.fromEntries(
      Object.entries(packet).filter(([key]) => key !== 'integrity' && key !== 'address' && key !== 'taxIds'),
    );
    const bundle = computeReturnFromTaxHandoff(seal(stripped));
    const serialized = JSON.stringify(bundle);
    assertNoFabricatedPii(serialized);
    assert.equal(serialized.includes(FAKE_CITY) && serialized.includes('70601'), false);
    assert.ok(bundle.missingFields.includes('ein'));
    assert.ok(bundle.missingFields.includes('address.line1'));
    assert.ok(bundle.warnings.some((warning) => warning.includes('Missing identity fields')));
    if (bundle.form === '1040') throw new Error('expected entity return');
    assert.equal(bundle.input.ein, '');
  });

  it('populates legal name, EIN, and structured address from --entity-profile', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-scorp-profile-'));
    try {
      const handoffPath = join(dir, 'bayou-tax-handoff.json');
      const profilePath = join(dir, 'entity-profile.json');
      const outPath = join(dir, 'scorp-return.json');
      writeFileSync(handoffPath, JSON.stringify(sCorpHandoff({
        entity: { name: 'Bayou Fabrication LLC' },
        taxIds: {},
        address: undefined,
      })));
      const stripped = JSON.parse(readFileSync(handoffPath, 'utf8')) as Record<string, unknown>;
      writeFileSync(handoffPath, JSON.stringify(seal(Object.fromEntries(
        Object.entries(stripped).filter(([key]) => key !== 'integrity' && key !== 'address' && key !== 'taxIds'),
      ))));
      writeFileSync(profilePath, JSON.stringify(entityProfile()));

      const imported = await run([
        'import-handoff', '--file', handoffPath,
        '--entity-profile', profilePath,
        '--out', outPath,
        '--data-dir', dir,
        '--json',
      ]);
      assert.equal(imported.code, 0, imported.stderr);
      const parsed = JSON.parse(imported.stdout) as {
        form: string;
        selfEmploymentTaxCents: number;
        missingFields: string[];
        input: { entityName: string; ein: string };
        handoff: { identity: { legalName: string; ein: string; address: { line1?: string; city?: string } } };
        federal: { form: string; k1s: { ownerName: string }[] };
      };
      assert.equal(parsed.form, '1120-S');
      assert.equal(parsed.selfEmploymentTaxCents, 0);
      assert.equal(parsed.input.entityName, 'Bayou Fabrication LLC');
      assert.equal(parsed.input.ein, '72-7654321');
      assert.equal(parsed.handoff.identity.address.line1, '400 Cypress St');
      assert.equal(parsed.handoff.identity.address.city, 'Houma');
      assert.equal(parsed.federal.k1s.length, 2);
      assertNoFabricatedPii(imported.stdout);

      const workspace = JSON.parse(readFileSync(outPath, 'utf8')) as { form: string; input: { ein: string } };
      assert.equal(workspace.form, '1120-S');
      assert.equal(workspace.input.ein, '72-7654321');
      const reload = await run(['1120-s', outPath]);
      assert.equal(reload.code, 0, reload.stderr);
      assert.equal(JSON.parse(reload.stdout).form, '1120-S');
      assert.equal(JSON.parse(reload.stdout).ordinaryBusinessIncomeCents, 7_715_000);

      const uiLoaded = JSON.parse(readFileSync(join(dir, 'imported-return.json'), 'utf8')) as { form: string };
      assert.equal(uiLoaded.form, '1120-S');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('routes partnership and C-Corp handoffs away from Schedule C and honors --form', () => {
    const partnership = computeReturnFromTaxHandoff(sCorpHandoff({
      entityType: 'partnership',
      form: '1065',
      returnType: '1065',
    }));
    assert.equal(partnership.form, '1065');
    assert.equal(partnership.selfEmploymentTaxCents, 0);

    const cCorp = computeReturnFromTaxHandoff(sCorpHandoff({
      entityType: 'c_corp',
      form: '1120',
      returnType: '1120',
    }));
    assert.equal(cCorp.form, '1120');
    if (cCorp.form !== '1120') throw new Error('C-Corp must compute as Form 1120');
    assert.ok(cCorp.federal.corporateTaxCents > 0);

    const overridden = computeReturnFromTaxHandoff(sCorpHandoff({
      entityType: undefined,
      form: undefined,
      returnType: undefined,
    }), { form: '1120-S' });
    assert.equal(overridden.form, '1120-S');
    assert.throws(() => computeReturnFromTaxHandoff(sCorpHandoff(), { form: '990' }), /Unsupported --form override/);
  });

  it('loads the imported 1120-S workspace through the local UI and keeps 1040 imports free of fake SSNs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-scorp-ui-'));
    const srv = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const res = await fetch(`${srv.url}/api/import-handoff`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: srv.url },
        body: JSON.stringify({ handoff: sCorpHandoff(), entityProfile: entityProfile() }),
      });
      assert.equal(res.status, 200);
      const body = await res.json() as { form: string; selfEmploymentTaxCents: number; clientCopy: unknown };
      assert.equal(body.form, '1120-S');
      assert.equal(body.selfEmploymentTaxCents, 0);
      assert.equal(body.clientCopy, null);
      assertNoFabricatedPii(JSON.stringify(body));

      const loaded = await fetch(`${srv.url}/api/imported-return`);
      assert.equal(loaded.status, 200);
      const workspace = await loaded.json() as { form: string; input: { ein: string } };
      assert.equal(workspace.form, '1120-S');
      assert.equal(workspace.input.ein, '72-7654321');

      const sole = computeReturnFromTaxHandoff(sCorpHandoff({
        entityType: 'sole_prop',
        form: '1040',
        returnType: 'schedule_c',
      }));
      assert.equal(sole.form, '1040');
      if (sole.form !== '1040') throw new Error('expected Form 1040');
      assert.ok(sole.federal.scheduleCNetProfitCents > 0);
      assert.equal(sole.input.taxpayer.ssn, '');
      assertNoFabricatedPii(JSON.stringify(sole));
      assert.ok(sole.missingFields.includes('taxpayer.ssn'));

      const missing = await fetch(`${srv.url}/api/imported-return`);
      assert.equal(missing.status, 200);
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('covers routing aliases, expense classes, CLI usage errors, and profile entityType fallback', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-scorp-edges-'));
    try {
      const nested = computeReturnFromTaxHandoff(sCorpHandoff({
        entityType: undefined,
        form: undefined,
        returnType: undefined,
        entity: { name: 'Bayou Fabrication LLC', entityType: 'scorp', form: '1120S' },
      }));
      assert.equal(nested.form, '1120-S');

      const fromProfile = computeReturnFromTaxHandoff(seal({
        schemaVersion: 'sovereign.tax-handoff.v1',
        entity: { name: 'Bayou Fabrication LLC' },
        taxYear: 2025,
        sixColumnTrialBalance: {
          asOf: '2025-12-31', unadjustedBalanced: true, adjustedBalanced: true, taxBalanced: true,
          rows: [
            { account: '1010', name: 'Operating Cash', class: 'A', unadjusted: '12600.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '12600.00', tax: '12600.00' },
            { account: '4000', name: 'Revenue', class: 'R', unadjusted: '-10000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-10000.00', tax: '-10000.00' },
            { account: '5000', name: 'Cost of Goods Sold', class: 'X', unadjusted: '1000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '1000.00', tax: '1000.00' },
            { account: '6000', name: 'Officer Compensation', class: 'X', unadjusted: '2000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '2000.00', tax: '2000.00' },
            { account: '6200', name: 'Office Rent', class: 'X', unadjusted: '500.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '500.00', tax: '500.00' },
            { account: '4050', name: 'Sales Returns', class: 'R', unadjusted: '200.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '200.00', tax: '200.00' },
            { account: '3100', name: 'Capital Stock', class: 'E', unadjusted: '-6300.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-6300.00', tax: '-6300.00' },
          ],
        },
      }), { entityProfile: { schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'Bayou Fabrication LLC', ein: '72-7654321', entityType: 's_corp', fiscalYearEnd: '12-31', accountingMethod: 'accrual' } });
      assert.equal(fromProfile.form, '1120-S');
      if (fromProfile.form !== '1120-S') throw new Error('expected 1120-S');
      assert.equal(fromProfile.input.officerCompensationCents, 200_000);
      assert.equal(fromProfile.input.rentExpenseCents, 50_000);
      assert.equal(fromProfile.scheduleL.totalEquityCents, 1_260_000);
      assert.equal(fromProfile.scheduleL.totalAssetsCents, 1_260_000);
      assert.equal(fromProfile.scheduleL.liabilitiesAndEquityCents, 1_260_000);
      assert.equal(fromProfile.scheduleL.balanced, true);

      const usage = await run(['import-handoff']);
      assert.equal(usage.code, 1);
      const missingFile = await run(['import-handoff', '--file', join(dir, 'nope.json')]);
      assert.equal(missingFile.code, 1);
      const badFlag = await run(['import-handoff', '--file']);
      assert.equal(badFlag.code, 1);

      const emptyUi = await startLocalUiServer({ dataDir: dir, port: 0 });
      try {
        const loaded = await fetch(`${emptyUi.url}/api/imported-return`);
        assert.equal(loaded.status, 200);
        assert.equal(((await loaded.json()) as { loaded: boolean }).loaded, false);
      } finally {
        await emptyUi.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
