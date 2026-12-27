/**
 * Shared sovereign.entity-profile.v1 reader, CLI import, compute overlay, and UI autofill.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ENTITY_PROFILE_SCHEMA_VERSION,
  MAX_ENTITY_PROFILE_BYTES,
  dollars,
  entityProfileAutofill,
  maskEntityProfile,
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
  startLocalUiServer,
  type Form1040Input,
} from '../src/index.ts';
import { renderEntityProfilePanelHtml } from '../src/ui/entity-profile-panel.ts';

const VALID_EIN = '72-1234567';
const VALID_SSN = '123-45-6789';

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
    stateRegistrations: [{ state: 'LA', registrationId: 'LDR-100' }, 'TX'],
    owners: [{ name: 'Catherine Dupuis', tin: VALID_SSN, ownershipPercent: 60, role: 'member' }],
    ...overrides,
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

describe('sovereign.entity-profile.v1 reader and importer', () => {
  it('parses a complete profile, masks TINs, and builds UI autofill fields', () => {
    const profile = parseEntityProfile(validProfile());
    assert.equal(profile.legalName, 'Bayou Fabrication LLC');
    assert.equal(profile.ein, '72-1234567');
    assert.equal(profile.entityType, 'llc_multi');
    assert.equal(profile.accountingMethod, 'accrual');
    assert.equal(profile.address?.state, 'LA');
    assert.equal(profile.owners?.[0]?.tin, '123456789');
    assert.equal(profile.stateRegistrations?.[1]?.state, 'TX');

    const masked = maskEntityProfile(profile);
    assert.equal(masked.einMasked, '**-***4567');
    assert.equal(masked.owners?.[0]?.tinMasked, '**-***6789');
    assert.equal(JSON.stringify(masked).includes(VALID_EIN), false);
    assert.equal(JSON.stringify(masked).includes('123456789'), false);

    const fill = entityProfileAutofill(profile);
    assert.equal(fill.streetAddress, '100 Main St, Suite 4');
    assert.equal(fill.state, 'LA');
    assert.equal(fill.einMasked, '**-***4567');
    assert.equal(maskEntityTin('12'), '**-***XXXX');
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
    assert.ok(renderEntityProfilePanelHtml({ schema: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'X', dbaName: '' }).includes('EIN (masked)'));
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
    const minimal = parseEntityProfileText(JSON.stringify({
      schema: ENTITY_PROFILE_SCHEMA_VERSION,
      legalName: 'Minimal Co',
    }));
    assert.equal(minimal.ein, undefined);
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
      assert.equal(imported.stdout.includes(VALID_EIN), false);
      assert.equal(imported.stdout.includes(VALID_SSN), false);
      assert.equal(imported.stdout.includes('123456789'), false);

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
        assert.equal(JSON.stringify(body).includes(VALID_EIN), false);
        assert.equal(JSON.stringify(body).includes(VALID_SSN), false);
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

describe('sovereign.entity-profile.v1 adversarial fail-closed cases', () => {
  it('rejects unknown schema, invalid JSON, prototype pollution, and unknown fields', () => {
    assert.throws(() => parseEntityProfile({ schema: 'sovereign.entity-profile.v2', legalName: 'X' }), /Unsupported entity profile schema/);
    assert.throws(() => parseEntityProfileText('{'), /not valid JSON/);
    assert.throws(() => parseEntityProfile({ schema: ENTITY_PROFILE_SCHEMA_VERSION, legalName: 'X', extra: true }), /unknown field/);
    assert.throws(
      () => parseEntityProfile(JSON.parse(`{"schema":"${ENTITY_PROFILE_SCHEMA_VERSION}","legalName":"X","__proto__":{"polluted":true}}`) as unknown),
      /forbidden key|__proto__/,
    );
    assert.throws(
      () => parseEntityProfile({ schema: ENTITY_PROFILE_SCHEMA_VERSION, schemaVersion: 'other', legalName: 'X' }),
      /must match/,
    );
    assert.throws(() => parseEntityProfile(['not', 'an', 'object']), /JSON object/);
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
    assert.throws(() => parseEntityProfile(validProfile({ entityType: 'trust' })), /entityType/);
    assert.throws(() => parseEntityProfile(validProfile({ accountingMethod: 'hybrid' })), /cash or accrual/);
    assert.throws(() => parseEntityProfile(validProfile({ fiscalYearEnd: '13-40' })), /fiscalYearEnd/);
    assert.throws(() => parseEntityProfile(validProfile({ naicsCode: 'ABC' })), /naicsCode/);
    assert.throws(() => parseEntityProfile(validProfile({ email: 'not-an-email' })), /email/);
    assert.throws(() => parseEntityProfile(validProfile({ phone: 'nope' })), /phone/);
    assert.throws(() => parseEntityProfile(validProfile({ address: { state: 'ZZ' } })), /address.state/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: [{ name: 'A', tin: '12' }] })), /owners tin/);
    assert.throws(() => parseEntityProfile(validProfile({ legalName: '' })), /legalName is required/);
    assert.throws(() => parseEntityProfile(validProfile({ ein: 721234567 })), /ein must be a 9-digit/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: 'nope' })), /owners must be an array/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: [{ name: 'A', ownershipPercent: 140 }] })), /ownershipPercent/);
    assert.throws(() => parseEntityProfile(validProfile({ owners: [{ name: 'A', tin: 123456789 }] })), /owners tin must be a string/);
    assert.throws(() => parseEntityProfile(validProfile({ stateRegistrations: 'LA' })), /stateRegistrations must be an array/);
    assert.throws(() => parseEntityProfile(validProfile({ stateRegistrations: ['ZZ'] })), /stateRegistrations/);
    assert.throws(() => parseEntityProfile(validProfile({ address: { line1: '1', extra: true } })), /unknown field/);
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
