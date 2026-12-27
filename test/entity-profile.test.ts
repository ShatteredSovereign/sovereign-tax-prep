/**
 * Shared sovereign.entity-profile.v1 reader, CLI import, compute overlay, and UI autofill.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ENTITY_PROFILE_SCHEMA_VERSION,
  MAX_ENTITY_PROFILE_BYTES,
  dollars,
  entityProfileAutofill,
  maskAccountNumber,
  maskEntityProfile,
  maskEntityProfileDocument,
  maskEntityTin,
  overlayForm1040FromEntityProfile,
  parseEntityProfile,
  parseEntityProfileText,
  readEntityProfileFile,
  readEntityProfileIfPresent,
  redactTinText,
  renderWebUiHtml,
  resolveEntityProfilePath,
  runCli,
  serializeEntityProfile,
  serializeEntityProfileEdit,
  startLocalUiServer,
  writeEntityProfileFile,
  type Form1040Input,
} from '../src/index.ts';
import { renderEntityProfilePanelHtml } from '../src/ui/entity-profile-panel.ts';

const VALID_EIN = '72-1234567';
const VALID_SSN = '123-45-6789';
const GOLDEN_EIN = '12-3456789';
const GOLDEN_SALES = 'LA-99887766';
const GOLDEN_PAYROLL = 'LA-55443322';

function validProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: ENTITY_PROFILE_SCHEMA_VERSION,
    legalName: 'Bayou Fabrication LLC',
    dbaName: 'Bayou Fab',
    ein: VALID_EIN,
    entityType: 'llc_multi',
    fiscalYearEnd: '12-31',
    accountingMethod: 'accrual',
    address: { line1: '100 Main St', line2: 'Suite 4', city: 'Lake Charles', state: 'LA', postalCode: '70601' },
    phone: '337-555-0100',
    email: 'books@bayoufab.example',
    naicsCode: '332710',
    stateRegistrations: [
      { state: 'LA', accountType: 'withholding', accountNumber: 'LDR-1000', registrationId: 'LDR-1000' },
      { state: 'TX', accountType: 'franchise', accountNumber: 'TX-2000' },
    ],
    owners: [{ name: 'Catherine Dupuis', tin: VALID_SSN, ownershipPercent: 60, role: 'member' }],
    ...overrides,
  };
}

function goldenFixture(address: unknown = {
  line1: '400 Lakeshore Dr', city: 'Lake Charles', state: 'LA', postalCode: '70601',
}): Record<string, unknown> {
  return {
    schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
    companyId: 'co-bayou-fab',
    clientId: 'cl-bayou-fab',
    legalName: 'Bayou Fabrication LLC',
    dbaName: 'Bayou Fab',
    entityType: 'smllc',
    ein: GOLDEN_EIN,
    address,
    stateRegistrations: [
      { state: 'LA', accountType: 'sales_tax', accountNumber: GOLDEN_SALES },
      { state: 'LA', accountType: 'payroll', accountNumber: GOLDEN_PAYROLL },
    ],
    payroll: { payFrequency: 'biweekly', suiState: 'LA' },
    salesTax: { filingFrequency: 'monthly', parish: 'Calcasieu' },
    fixedAssets: { bookMethod: 'MACRS', convention: 'half-year' },
  };
}

function writeProfile(dir: string, body: unknown, name = 'entity-profile.json'): string {
  const path = join(dir, name);
  writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body));
  return path;
}

async function run(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

function assertNoSecrets(text: string): void {
  for (const secret of [VALID_EIN, VALID_SSN, GOLDEN_EIN, '123456789', GOLDEN_SALES, GOLDEN_PAYROLL, '99887766', '55443322']) {
    assert.equal(text.includes(secret), false, `leaked ${secret}`);
  }
}

describe('sovereign.entity-profile.v1 reader and importer', () => {
  it('parses a complete profile, masks TINs, and builds UI autofill fields', () => {
    const profile = parseEntityProfile(validProfile());
    assert.equal(profile.legalName, 'Bayou Fabrication LLC');
    assert.equal(profile.ein, '72-1234567');
    assert.equal(profile.entityType, 'llc_multi');
    assert.equal(profile.accountingMethod, 'accrual');
    assert.equal(typeof profile.address === 'object' && profile.address !== null ? profile.address.state : undefined, 'LA');
    assert.equal(profile.owners?.[0]?.tin, '123-45-6789');
    assert.equal(profile.stateRegistrations?.[1]?.state, 'TX');

    const masked = maskEntityProfile(profile);
    assert.equal(masked.einMasked, '**-***4567');
    assert.equal(masked.owners?.[0]?.tinMasked, '**-***6789');
    assert.equal(masked.stateRegistrations?.[0]?.accountNumber, '****1000');
    assertNoSecrets(JSON.stringify(masked));

    const fill = entityProfileAutofill(profile);
    assert.equal(fill.streetAddress, '100 Main St, Suite 4');
    assert.equal(fill.state, 'LA');
    assert.equal(fill.einMasked, '**-***4567');
    assert.equal(maskEntityTin('12'), '**-***XXXX');
    assert.equal(maskAccountNumber('LA-99887766'), '****7766');
    assert.equal(maskAccountNumber(''), '****');
    assert.equal(maskAccountNumber('12'), '****12');
    assert.equal(redactTinText(`EIN ${VALID_EIN} SSN ${VALID_SSN}`).includes('1234567'), false);

    const kept = overlayForm1040FromEntityProfile({
      taxYear: 2025, filingStatus: 'single', filingMode: 'diy',
      taxpayer: { firstName: 'Pat', lastName: 'Owner', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '9 Oak', city: 'Baton Rouge', state: 'LA', zip: '70801' },
    }, profile);
    assert.equal(kept.taxpayer.streetAddress, '9 Oak');
    assert.equal(kept.scheduleC, undefined);

    const html = renderEntityProfilePanelHtml(masked, fill);
    assert.ok(html.includes('Bayou Fabrication LLC'));
    assert.ok(html.includes('**-***4567'));
    assert.ok(renderWebUiHtml().includes('id="panel-entity"'));
    assert.ok(renderEntityProfilePanelHtml({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'X', dbaName: '', fiscalYearEnd: '12-31', accountingMethod: 'accrual',
    }).includes('EIN (masked)'));
  });

  it('accepts schemaVersion, fiscalYearEnd as a calendar date, and a minimal legalName-only profile', () => {
    const viaVersion = parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Solo Shop',
      entityType: 'sole_prop',
      accountingMethod: 'cash',
      fiscalYearEnd: '2026-06-30',
    });
    assert.equal(viaVersion.legalName, 'Solo Shop');
    assert.equal(viaVersion.fiscalYearEnd, '06-30');
    const minimal = parseEntityProfileText(JSON.stringify({
      schema: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Minimal Co',
    }));
    assert.equal(minimal.ein, undefined);
    assert.equal(minimal.fiscalYearEnd, '12-31');
    assert.equal(minimal.accountingMethod, 'accrual');
  });

  it('reads a nested Windows-safe path and resolves the default data-dir filename', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ep-path-'));
    try {
      const nested = join(dir, 'suite', 'client files');
      mkdirSync(nested, { recursive: true });
      const path = writeProfile(nested, validProfile());
      const loaded = readEntityProfileFile(path);
      assert.equal(loaded.dbaName, 'Bayou Fab');
      assert.equal(resolveEntityProfilePath(undefined, dir), join(dir, 'entity-profile.json'));
      assert.equal(resolveEntityProfilePath(path, dir), path);
      assert.equal(readEntityProfileIfPresent(undefined, dir), null);
      writeProfile(dir, validProfile());
      assert.equal(readEntityProfileIfPresent(undefined, dir)?.legalName, 'Bayou Fabrication LLC');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('overlays blank Form 1040 address and Schedule C identity from the entity profile', () => {
    const input: Form1040Input = {
      taxYear: 2025,
      filingStatus: 'single',
      filingMode: 'diy',
      taxpayer: {
        firstName: 'Pat', lastName: 'Owner', ssn: '123-45-6789', dob: '1990-01-01',
        streetAddress: '', city: '', state: '', zip: '',
      },
      scheduleC: [{ businessName: '', principalBusinessCode: '', grossReceiptsCents: dollars(10_000), operatingExpensesCents: dollars(1_000) }],
    };
    const overlaid = overlayForm1040FromEntityProfile(input, parseEntityProfile(validProfile()));
    assert.equal(overlaid.taxpayer.streetAddress, '100 Main St, Suite 4');
    assert.equal(overlaid.taxpayer.city, 'Lake Charles');
    assert.equal(overlaid.taxpayer.state, 'LA');
    assert.equal(overlaid.taxpayer.zip, '70601');
    assert.equal(overlaid.scheduleC?.[0]?.businessName, 'Bayou Fab');
    assert.equal(overlaid.scheduleC?.[0]?.principalBusinessCode, '332710');
  });

  it('imports through stax profile import and compute --entity-profile without leaking raw EIN/SSN', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ep-cli-'));
    try {
      const profilePath = writeProfile(dir, validProfile());
      const imported = await run(['profile', 'import', profilePath]);
      assert.equal(imported.code, 0);
      const json = JSON.parse(imported.stdout) as { einMasked: string; owners: { tinMasked: string }[] };
      assert.equal(json.einMasked, '**-***4567');
      assert.equal(json.owners[0]?.tinMasked, '**-***6789');
      assertNoSecrets(imported.stdout);

      const help = await run(['profile', '--help']);
      assert.equal(help.code, 0);
      assert.ok(help.stdout.includes('stax profile import'));
      const bare = await run(['profile']);
      assert.equal(bare.code, 0);
      assert.equal((await run(['profile', 'show', profilePath])).code, 1);
      assert.equal((await run(['profile', 'import'])).code, 1);

      const inputPath = join(dir, 'return.json');
      writeFileSync(inputPath, JSON.stringify({
        taxYear: 2025,
        filingStatus: 'single',
        filingMode: 'diy',
        selfSelectPin: { method: 'self-select-pin', taxpayerPin: '12345', taxpayerDob: '1990-01-01', priorYearAgiCents: dollars(80_000) },
        taxpayer: { firstName: 'Tyler', lastName: 'Tolbert', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '', city: '', state: '', zip: '' },
        w2s: [{ employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(90_000), federalWithheldCents: dollars(13_000), socialSecurityWagesCents: dollars(90_000), medicareWagesCents: dollars(90_000) }],
      }));
      const computed = await run(['compute', inputPath, '--state', 'LA', '--entity-profile', profilePath]);
      assert.equal(computed.code, 0);
      assert.equal(JSON.parse(computed.stdout).state.formId, 'IT-540');
      assert.ok((await run(['--help'])).stdout.includes('profile import'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves masked entity metadata over the local UI and autofills the HTML panel', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ep-ui-'));
    try {
      const profilePath = writeProfile(dir, validProfile());
      const started = await startLocalUiServer({ dataDir: dir, port: 0, entityProfilePath: profilePath });
      try {
        const html = await (await fetch(`${started.url}/`)).text();
        assert.ok(html.includes('Entity Profile'));
        assert.ok(html.includes('sovereign.entity-profile.v1'));
        assert.ok(html.includes('/api/entity-profile'));
        const api = await fetch(`${started.url}/api/entity-profile`);
        assert.equal(api.status, 200);
        const body = (await api.json()) as { loaded: boolean; profile: { einMasked: string; legalName: string }; autofill: { state: string } };
        assert.equal(body.loaded, true);
        assert.equal(body.profile.legalName, 'Bayou Fabrication LLC');
        assert.equal(body.profile.einMasked, '**-***4567');
        assert.equal(body.autofill.state, 'LA');
        assertNoSecrets(JSON.stringify(body));
        assertNoSecrets(html);
      } finally {
        await started.close();
      }

      const emptyDir = mkdtempSync(join(tmpdir(), 'stax-ep-empty-'));
      const empty = await startLocalUiServer({ dataDir: emptyDir, port: 0 });
      try {
        const missing = (await (await fetch(`${empty.url}/api/entity-profile`)).json()) as { loaded: boolean };
        assert.equal(missing.loaded, false);
      } finally {
        await empty.close();
        rmSync(emptyDir, { recursive: true, force: true });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('canonical sovereign.entity-profile.v1 checklist', () => {
  it('case 1: requires schemaVersion and accepts schema as a read alias', () => {
    assert.equal(parseEntityProfile({ schema: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'Alias Co' }).schemaVersion, ENTITY_PROFILE_SCHEMA_VERSION);
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'Canon Co' }).legalName, 'Canon Co');
    assert.throws(() => parseEntityProfile({ legalName: 'Missing Schema' }), /schema/);
    assert.throws(
      () => parseEntityProfile({ schema: ENTITY_PROFILE_SCHEMA_VERSION, schemaVersion: 'other', legalName: 'X' }),
      /must match/,
    );
  });

  it('case 2: requires legalName and accepts entityName / dba aliases', () => {
    const viaAlias = parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      entityName: 'Alias Legal LLC',
      dba: 'Alias DBA',
    });
    assert.equal(viaAlias.legalName, 'Alias Legal LLC');
    assert.equal(viaAlias.dbaName, 'Alias DBA');
    assert.throws(() => parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: '   ' }), /legalName is required/);
    assert.throws(() => parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION }), /legalName is required/);
  });

  it('case 3: preserves companyId and clientId and never rejects companyId as unknown', () => {
    const profile = parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Ids LLC',
      companyId: 'co-1',
      clientId: 'cl-1',
    });
    assert.equal(profile.companyId, 'co-1');
    assert.equal(profile.clientId, 'cl-1');
    const written = serializeEntityProfile(profile);
    assert.equal(written['companyId'], 'co-1');
    assert.equal(written['clientId'], 'cl-1');
  });

  it('case 4: normalizes entityType aliases in memory and fails closed on unknown values', () => {
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', entityType: 'LLC' }).entityType, 'smllc');
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', entityType: 'Single-Member LLC' }).entityType, 'smllc');
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', entityType: 's corporation' }).entityType, 's_corp');
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', entityType: 'estate' }).entityType, 'estate');
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', entityType: 'trust' }).entityType, 'trust');
    try {
      parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', entityType: 'not-a-type' });
      assert.fail('expected unknown entityType to throw');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.ok(msg.includes('not-a-type'));
    }
  });

  it('case 5: validates ein/tin, normalizes to XX-XXXXXXX, and masks invalid values in errors', () => {
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', ein: '123456789' }).ein, '12-3456789');
    assert.equal(parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', tin: '12-3456789' }).tin, '12-3456789');
    assert.equal(parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'A',
      taxIds: { ein: '72-1234567' },
    }).ein, '72-1234567');
    assert.equal(parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'A',
      taxIds: { ein: '721234567' },
    }).ein, '72-1234567');
    assert.throws(() => parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'A',
      ein: '72-1234567',
      taxIds: { ein: '98-7654321' },
    }), /must match/);
    try {
      parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', ein: '72-123456' });
      assert.fail('expected invalid EIN to throw');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.ok(msg.includes('**-***3456'));
      assert.equal(msg.includes('72-123456'), false);
    }
  });

  it('case 6: accepts object and string addresses, state aliases, fiscalYearStart, and hybrid books', () => {
    const objectAddr = parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Addr LLC',
      address: { street: '9 Oak', city: 'Lafayette', state: 'LA', zip: '70501' },
      filingState: 'LA',
      fiscalYearStart: '07-01',
      accountingBasis: 'hybrid',
      taxYear: 2026,
    });
    assert.equal(typeof objectAddr.address === 'object' && objectAddr.address !== null ? objectAddr.address.line1 : undefined, '9 Oak');
    assert.equal(objectAddr.state, 'LA');
    assert.equal(objectAddr.fiscalYearEnd, '06-30');
    assert.equal(objectAddr.fiscalYearStart, '07-01');
    assert.equal(objectAddr.accountingMethod, 'hybrid');
    assert.equal(objectAddr.taxYear, 2026);
    const stringAddr = parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'String Addr',
      address: '100 Main St, Lake Charles, LA 70601',
    });
    assert.equal(stringAddr.address, '100 Main St, Lake Charles, LA 70601');
    assert.equal(entityProfileAutofill(stringAddr).streetAddress, '100 Main St, Lake Charles, LA 70601');
    assert.throws(() => parseEntityProfile({ schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'A', address: 12 }), /address must be/);
  });

  it('case 7: preserves unknown root and nested keys and still fails closed on hostile input', () => {
    const profile = parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Preserve LLC',
      companyId: 'co-keep',
      payroll: { cadence: 'weekly' },
      salesTax: { parish: 'Calcasieu' },
      workpapers: { binder: 'A-1' },
      address: { line1: '1 Main', city: 'Lake Charles', state: 'LA', postalCode: '70601', suiteNote: 'rear' },
    });
    assert.deepEqual(profile['payroll'], { cadence: 'weekly' });
    assert.equal((profile.address as { suiteNote?: string }).suiteNote, 'rear');
    const written = serializeEntityProfile(profile);
    assert.deepEqual(written['workpapers'], { binder: 'A-1' });
    assert.equal(written['schemaVersion'], ENTITY_PROFILE_SCHEMA_VERSION);
    assert.throws(() => parseEntityProfile(null), /JSON object/);
    assert.throws(() => parseEntityProfile(['not', 'an', 'object']), /JSON object/);
    assert.throws(() => parseEntityProfileText('{'), /not valid JSON/);
    assert.throws(
      () => parseEntityProfile(JSON.parse(`{"schemaVersion":"${ENTITY_PROFILE_SCHEMA_VERSION}","legalName":"X","__proto__":{"polluted":true}}`) as unknown),
      /forbidden key|__proto__/,
    );
  });

  it('round-trips the golden fixture with object and string addresses without rewriting sibling namespaces', () => {
    for (const address of [
      { line1: '400 Lakeshore Dr', city: 'Lake Charles', state: 'LA', postalCode: '70601' },
      '400 Lakeshore Dr, Lake Charles, LA 70601',
    ]) {
      const golden = goldenFixture(address);
      const parsed = parseEntityProfile(golden);
      assert.equal(parsed.schemaVersion, ENTITY_PROFILE_SCHEMA_VERSION);
      assert.equal(parsed.companyId, 'co-bayou-fab');
      assert.equal(parsed.clientId, 'cl-bayou-fab');
      assert.equal(parsed.legalName, 'Bayou Fabrication LLC');
      assert.equal(parsed.dbaName, 'Bayou Fab');
      assert.equal(parsed.entityType, 'smllc');
      assert.equal(parsed.ein, GOLDEN_EIN);
      assert.equal(parsed.stateRegistrations?.[0]?.accountNumber, GOLDEN_SALES);
      assert.equal(parsed.stateRegistrations?.[1]?.accountNumber, GOLDEN_PAYROLL);
      const written = serializeEntityProfile(parsed);
      assert.equal(written['entityType'], 'smllc');
      assert.deepEqual(written['payroll'], golden['payroll']);
      assert.deepEqual(written['salesTax'], golden['salesTax']);
      assert.deepEqual(written['fixedAssets'], golden['fixedAssets']);
      assert.deepEqual(written['address'], address);
      const again = parseEntityProfile(written);
      assert.equal(again.ein, GOLDEN_EIN);
      const masked = maskEntityProfile(parsed);
      assert.equal(masked.einMasked, '**-***6789');
      assert.equal(masked.stateRegistrations?.[0]?.accountNumber, '****7766');
      assert.equal(masked.stateRegistrations?.[1]?.accountNumber, '****3322');
      assertNoSecrets(JSON.stringify(masked));
      assertNoSecrets(JSON.stringify(maskEntityProfileDocument(written)));
    }
  });

  it('does not rewrite another module entityType spelling unless the user edits that field', () => {
    const parsed = parseEntityProfile({
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Disk Spelling LLC',
      entityType: 'LLC',
      ein: '123456789',
    });
    assert.equal(parsed.entityType, 'smllc');
    const written = serializeEntityProfile(parsed);
    assert.equal(written['entityType'], 'LLC');
    assert.equal(written['ein'], '123456789');
    const dir = mkdtempSync(join(tmpdir(), 'stax-ep-rmw-'));
    try {
      const path = join(dir, 'entity-profile.json');
      writeEntityProfileFile(path, parsed);
      const disk = JSON.parse(readFileSync(path, 'utf8')) as { entityType: string; schemaVersion: string };
      assert.equal(disk.entityType, 'LLC');
      assert.equal(disk.schemaVersion, ENTITY_PROFILE_SCHEMA_VERSION);
      const edited = serializeEntityProfileEdit(parsed, { legalName: 'Edited LLC', entityType: 'smllc' });
      assert.equal(edited['legalName'], 'Edited LLC');
      assert.equal(edited['entityType'], 'smllc');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serializes a constructed in-memory profile and rejects oversized text', () => {
    const constructed = {
      schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Memory LLC',
      fiscalYearEnd: '12-31',
      accountingMethod: 'accrual' as const,
      ein: '12-3456789',
      entityType: 'smllc' as const,
      payroll: { keep: true },
    };
    const written = serializeEntityProfile(constructed);
    assert.equal(written['schemaVersion'], ENTITY_PROFILE_SCHEMA_VERSION);
    assert.equal(written['ein'], '12-3456789');
    assert.deepEqual(written['payroll'], { keep: true });
    assert.throws(
      () => parseEntityProfileText(`{"schemaVersion":"${ENTITY_PROFILE_SCHEMA_VERSION}","legalName":"${'x'.repeat(MAX_ENTITY_PROFILE_BYTES)}"}`),
      /exceeds/,
    );
  });

  it('maps stateTaxIds and payrollAccountIds into registrations and masks CLI JSON output', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ep-maps-'));
    try {
      const path = writeProfile(dir, {
        schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
        legalName: 'Maps LLC',
        ein: GOLDEN_EIN,
        stateTaxIds: { LA: GOLDEN_SALES },
        payrollAccountIds: { LA: GOLDEN_PAYROLL },
      });
      const parsed = readEntityProfileFile(path);
      assert.equal(parsed.stateRegistrations?.some((row) => row.accountNumber === GOLDEN_SALES), true);
      assert.equal(parsed.stateRegistrations?.some((row) => row.accountNumber === GOLDEN_PAYROLL), true);
      const imported = await run(['profile', 'import', path]);
      assert.equal(imported.code, 0);
      assertNoSecrets(imported.stdout);
      const json = JSON.parse(imported.stdout) as { stateTaxIds: { LA: string }; payrollAccountIds: { LA: string } };
      assert.equal(json.stateTaxIds.LA, '****7766');
      assert.equal(json.payrollAccountIds.LA, '****3322');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('sovereign.entity-profile.v1 adversarial fail-closed cases', () => {
  it('rejects unknown schema, invalid JSON, prototype pollution, and null roots', () => {
    assert.throws(() => parseEntityProfile({ schema: 'sovereign.entity-profile.v2', legalName: 'X' }), /Unsupported entity profile schema/);
    assert.throws(() => parseEntityProfileText('{'), /not valid JSON/);
    assert.throws(
      () => parseEntityProfile(JSON.parse(`{"schema":"${ENTITY_PROFILE_SCHEMA_VERSION}","legalName":"X","__proto__":{"polluted":true}}`) as unknown),
      /forbidden key|__proto__/,
    );
    assert.throws(
      () => parseEntityProfile({ schema: ENTITY_PROFILE_SCHEMA_VERSION, schemaVersion: 'other', legalName: 'X' }),
      /must match/,
    );
    assert.throws(() => parseEntityProfile(['not', 'an', 'object']), /JSON object/);
    assert.throws(() => parseEntityProfile(null), /JSON object/);
  });

  it('rejects invalid field values without echoing raw EIN or SSN digits in the error', () => {
    const badEin = '72-123456';
    try {
      parseEntityProfile(validProfile({ ein: badEin }));
      assert.fail('expected invalid EIN to throw');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.ok(msg.includes('**-***3456'));
      assert.equal(msg.includes(badEin), false);
      assert.equal(msg.includes('72123456'), false);
    }
    assert.throws(() => parseEntityProfile(validProfile({ entityType: 'not-a-type' })), /entityType/);
    assert.throws(() => parseEntityProfile(validProfile({ accountingMethod: 'weird' })), /cash, accrual, or hybrid/);
    assert.throws(() => parseEntityProfile(validProfile({ fiscalYearEnd: '13-40' })), /fiscalYearEnd/);
    assert.throws(() => parseEntityProfile(validProfile({ naicsCode: 'ABC' })), /naicsCode/);
    assert.throws(() => parseEntityProfile(validProfile({ email: 'not-an-email' })), /email/);
    assert.throws(() => parseEntityProfile(validProfile({ phone: 'nope' })), /phone/);
    assert.throws(() => parseEntityProfile(validProfile({ address: { state: 'ZZ' } })), /address.state/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: [{ name: 'A', tin: '12' }] })), /owners tin/);
    assert.throws(() => parseEntityProfile(validProfile({ legalName: '' })), /legalName is required/);
    assert.throws(() => parseEntityProfile(validProfile({ ein: 721234567 })), /ein must be a string/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: 'nope' })), /owners must be an array/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: [{ name: 'A', ownershipPercent: 140 }] })), /ownershipPercent/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: [{ name: 'A', tin: 123456789 }] })), /owners tin must be a string/);
    assert.throws(() => parseEntityProfile(validProfile({ stateRegistrations: 'LA' })), /stateRegistrations must be an array/);
    assert.throws(() => parseEntityProfile(validProfile({ stateRegistrations: [{ state: 'ZZ', accountType: 'x', accountNumber: '1' }] })), /stateRegistrations/);
    assert.throws(() => parseEntityProfile(validProfile({ dbaName: 12 })), /dbaName must be a string/);
    assert.throws(() => parseEntityProfile(validProfile({ legalName: 'x'.repeat(201) })), /exceeds/);
    const tooManyOwners = Array.from({ length: 51 }, (_, i) => ({ name: `Owner ${i}` }));
    assert.throws(() => parseEntityProfile(validProfile({ owners: tooManyOwners })), /owners exceeds/);
  });

  it('rejects missing files, directories, oversized files, and symlinks without chmod tricks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ep-hostile-'));
    try {
      assert.throws(() => readEntityProfileFile(join(dir, 'missing.json')), /not found/);
      assert.throws(() => readEntityProfileFile(''), /path is required/);
      const folder = join(dir, 'as-dir');
      mkdirSync(folder);
      assert.throws(() => readEntityProfileFile(folder), /regular file|could not be read|Expected regular file/);

      const huge = join(dir, 'huge.json');
      writeFileSync(huge, `{"pad":"${'x'.repeat(MAX_ENTITY_PROFILE_BYTES)}"}`);
      assert.throws(() => readEntityProfileFile(huge), /maxBytes|exceeds/);

      const target = writeProfile(dir, validProfile(), 'real.json');
      const link = join(dir, 'link.json');
      symlinkSync(target, link);
      assert.throws(() => readEntityProfileFile(link), /symbolic link|SYMLINK_REJECTED/);

      const cliMissing = await run(['profile', 'import', join(dir, 'nope.json')]);
      assert.equal(cliMissing.code, 1);
      assert.equal(cliMissing.stderr.includes(VALID_EIN), false);
      assert.throws(() => readEntityProfileIfPresent(join(dir, 'missing-explicit.json'), dir), /not found/);
      writeFileSync(join(dir, 'entity-profile.json'), '{');
      assert.throws(() => readEntityProfileIfPresent(undefined, dir), /not valid JSON/);
      const cliBadEin = writeProfile(dir, validProfile({ ein: '72-123456' }), 'bad-ein.json');
      const leaked = await run(['profile', 'import', cliBadEin]);
      assert.equal(leaked.code, 1);
      assert.equal(leaked.stderr.includes('72-123456'), false);
      assert.ok(leaked.stderr.includes('**-***3456'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails closed when the UI is started with a hostile entity-profile path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ep-ui-bad-'));
    try {
      const target = writeProfile(dir, validProfile(), 'real.json');
      const link = join(dir, 'entity-profile.json');
      symlinkSync(target, link);
      await assert.rejects(() => startLocalUiServer({ dataDir: dir, port: 0, entityProfilePath: link }), /symbolic link/);
      const cli = await run(['ui', '--data-dir', dir, '--entity-profile', link, '--port', '0', '--no-open']);
      assert.equal(cli.code, 1);
      assert.ok(cli.stderr.includes('symbolic link') || cli.stderr.includes('SYMLINK_REJECTED'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
