/**
 * Fresh-buyer P1 regressions: profile taxIds.ein, handoff entityType routing,
 * and Form 1120-S Schedule L exact-cent balance for Bayou Fabrication LLC.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runCli } from '../src/cli/main.ts';
import { computeReturnFromTaxHandoff } from '../src/handoff/handoff-compute.ts';
import { buildHandoffScheduleL } from '../src/handoff/handoff-schedule-l.ts';
import { importTaxHandoff } from '../src/handoff/import-tax-handoff.ts';
import { parseEntityProfile } from '../src/profile/entity-profile.ts';
import { ENTITY_PROFILE_SCHEMA_VERSION } from '../src/profile/entity-profile-types.ts';

const BAYOU_EIN = '72-1234567';
const BAYOU_ASSETS_CENTS = 17_022_693;
const BAYOU_DISTRIBUTIONS_CENTS = 400_000;
const BAYOU_NI_CENTS = 332_693;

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

function tbRow(account: string, name: string, cls: string, tax: string): Record<string, string> {
  return { account, name, class: cls, unadjusted: tax, aje: '0.00', rje: '0.00', tje: '0.00', adjusted: tax, tax };
}

function bayouRows(): Record<string, string>[] {
  return [
    tbRow('1010', 'Operating Cash', 'A', '42000.00'),
    tbRow('1200', 'Accounts Receivable', 'A', '28226.93'),
    tbRow('1500', 'Equipment', 'A', '120000.00'),
    tbRow('1590', 'Accumulated Depreciation', 'A', '-20000.00'),
    tbRow('2000', 'Accounts Payable', 'L', '-18900.00'),
    tbRow('2500', 'Notes Payable', 'L', '-50000.00'),
    tbRow('3000', 'Capital Stock', 'Q', '-10000.00'),
    tbRow('3100', 'Retained Earnings', 'Q', '-92000.00'),
    tbRow('3200', 'Shareholder Distributions', 'Q', '4000.00'),
    tbRow('4000', 'Fabrication Revenue', 'R', '-180000.00'),
    tbRow('6100', 'Operating Expenses', 'X', '176673.07'),
  ];
}

function bayouHandoff(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return seal({
    schemaVersion: 'sovereign.tax-handoff.v1',
    tier: 'business',
    entity: { name: 'Bayou Fabrication LLC' },
    taxYear: 2025,
    generatedAt: '2025-12-31T23:59:59Z',
    booksHeadHash: 'c'.repeat(64),
    sixColumnTrialBalance: {
      asOf: '2025-12-31',
      unadjustedBalanced: true,
      adjustedBalanced: true,
      taxBalanced: true,
      rows: bayouRows(),
    },
    taxLineMappings: [],
    ...overrides,
  });
}

function taxIdsProfile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
    legalName: 'Bayou Fabrication LLC',
    taxIds: { ein: BAYOU_EIN },
    entityType: 's_corp',
    domicile: 'LA',
    address: { line1: '400 Cypress St', city: 'Houma', state: 'LA', postalCode: '70360' },
    ...overrides,
  };
}

async function run(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

describe('fresh-buyer P1 handoff EIN, entityType, and Schedule L', () => {
  it('reads taxIds.ein from sovereign.entity-profile.v1 and never fabricates a missing EIN', async () => {
    const parsed = parseEntityProfile(taxIdsProfile());
    assert.equal(parsed.ein, BAYOU_EIN);
    assert.equal(parsed.entityType, 's_corp');

    const dir = mkdtempSync(join(tmpdir(), 'stax-p1-ein-'));
    try {
      const handoffPath = join(dir, 'handoff.json');
      const profilePath = join(dir, 'entity-profile.json');
      writeFileSync(handoffPath, JSON.stringify(bayouHandoff({ entityType: 's_corp' })));
      writeFileSync(profilePath, JSON.stringify(taxIdsProfile()));
      const imported = await run(['import-handoff', handoffPath, '--entity-profile', profilePath, '--json']);
      assert.equal(imported.code, 0, imported.stderr);
      const parsedCli = JSON.parse(imported.stdout) as { form: string; input: { ein: string }; missingFields: string[] };
      assert.equal(parsedCli.form, '1120-S');
      assert.equal(parsedCli.input.ein, BAYOU_EIN);
      assert.equal(parsedCli.missingFields.includes('ein'), false);

      const blankProfile = join(dir, 'blank-profile.json');
      writeFileSync(blankProfile, JSON.stringify({
        schemaVersion: ENTITY_PROFILE_SCHEMA_VERSION,
        legalName: 'Bayou Fabrication LLC',
        entityType: 's_corp',
      }));
      const missing = await run(['import-handoff', handoffPath, '--entity-profile', blankProfile, '--json']);
      assert.equal(missing.code, 0, missing.stderr);
      const missingCli = JSON.parse(missing.stdout) as { input: { ein: string }; missingFields: string[] };
      assert.equal(missingCli.input.ein, '');
      assert.ok(missingCli.missingFields.includes('ein'));
      assert.equal(missing.stdout.includes('72-1234567'), false);
      assert.equal(missing.stdout.includes('00-0000000'), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('routes S-Corp handoffs to Form 1120-S from nested entityType without --entity-profile', async () => {
    const nestedProfile = computeReturnFromTaxHandoff(bayouHandoff({
      profile: { entityType: 's_corp', legalName: 'Bayou Fabrication LLC' },
    }));
    assert.equal(nestedProfile.form, '1120-S');
    assert.equal(nestedProfile.entityType, 's_corp');
    assert.equal(nestedProfile.selfEmploymentTaxCents, 0);

    const nestedEntity = computeReturnFromTaxHandoff(bayouHandoff({
      entity: { name: 'Bayou Fabrication LLC', entityType: 's_corp' },
    }));
    assert.equal(nestedEntity.form, '1120-S');

    const topLevel = importTaxHandoff(bayouHandoff({ entityType: 's_corp' }));
    assert.equal(topLevel.form, '1120-S');
    assert.equal(topLevel.form1040Input, undefined);

    const cCorp = computeReturnFromTaxHandoff(bayouHandoff({ profile: { entityType: 'c_corp' } }));
    assert.equal(cCorp.form, '1120');
    const partnership = computeReturnFromTaxHandoff(bayouHandoff({ entity: { name: 'Bayou Fabrication LLC', entityType: 'partnership' } }));
    assert.equal(partnership.form, '1065');

    const dir = mkdtempSync(join(tmpdir(), 'stax-p1-route-'));
    try {
      const handoffPath = join(dir, 'handoff.json');
      writeFileSync(handoffPath, JSON.stringify(bayouHandoff({
        profile: { entityType: 's_corp' },
      })));
      const cli = await run(['import-handoff', handoffPath, '--json']);
      assert.equal(cli.code, 0, cli.stderr);
      const parsed = JSON.parse(cli.stdout) as { form: string; selfEmploymentTaxCents: number; federal: { form: string } };
      assert.equal(parsed.form, '1120-S');
      assert.equal(parsed.federal.form, '1120-S');
      assert.equal(parsed.selfEmploymentTaxCents, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('balances Bayou Fabrication Schedule L to $170,226.93 after distributions and current-year NI', () => {
    const scheduleL = buildHandoffScheduleL(
      bayouRows().map((row) => ({ account: row['account']!, name: row['name']!, class: row['class']!, tax: row['tax']! })),
      BAYOU_NI_CENTS,
    );
    assert.equal(scheduleL.totalAssetsCents, BAYOU_ASSETS_CENTS);
    assert.equal(scheduleL.distributionsCents, BAYOU_DISTRIBUTIONS_CENTS);
    assert.equal(scheduleL.currentYearNetIncomeCents, BAYOU_NI_CENTS);
    assert.equal(scheduleL.retainedEarningsCents, 9_532_693);
    assert.equal(scheduleL.totalEquityCents, 10_132_693);
    assert.equal(scheduleL.totalLiabilitiesCents, 6_890_000);
    assert.equal(scheduleL.liabilitiesAndEquityCents, BAYOU_ASSETS_CENTS);
    assert.equal(scheduleL.totalAssetsCents, scheduleL.liabilitiesAndEquityCents);
    assert.equal(scheduleL.balanced, true);

    const bundle = computeReturnFromTaxHandoff(bayouHandoff({ entityType: 's_corp', taxIds: { ein: BAYOU_EIN } }));
    assert.equal(bundle.form, '1120-S');
    if (bundle.form !== '1120-S') throw new Error('expected Form 1120-S');
    assert.equal(bundle.federal.ordinaryBusinessIncomeCents, BAYOU_NI_CENTS);
    assert.equal(bundle.federal.ein, BAYOU_EIN);
    assert.equal(bundle.selfEmploymentTaxCents, 0);
    assert.equal(bundle.scheduleL.totalAssetsCents, BAYOU_ASSETS_CENTS);
    assert.equal(bundle.scheduleL.liabilitiesAndEquityCents, BAYOU_ASSETS_CENTS);
    assert.equal(bundle.scheduleL.distributionsCents, BAYOU_DISTRIBUTIONS_CENTS);
    assert.equal(bundle.scheduleL.currentYearNetIncomeCents, BAYOU_NI_CENTS);
    assert.equal(bundle.scheduleL.balanced, true);
  });

  it('does not double-count current-year income when the trial balance is already closed', () => {
    const closed = buildHandoffScheduleL([
      { account: '1010', name: 'Operating Cash', class: 'A', tax: '170226.93' },
      { account: '2000', name: 'Accounts Payable', class: 'L', tax: '-68900.00' },
      { account: '3000', name: 'Capital Stock', class: 'Q', tax: '-10000.00' },
      { account: '3100', name: 'Retained Earnings', class: 'Q', tax: '-95326.93' },
      { account: '3200', name: 'Shareholder Distributions', class: 'Q', tax: '4000.00' },
      { account: '4000', name: 'Fabrication Revenue', class: 'R', tax: '0.00' },
      { account: '6100', name: 'Operating Expenses', class: 'X', tax: '0.00' },
    ], BAYOU_NI_CENTS);
    assert.equal(closed.currentYearNetIncomeCents, 0);
    assert.equal(closed.retainedEarningsCents, 9_532_693);
    assert.equal(closed.totalAssetsCents, BAYOU_ASSETS_CENTS);
    assert.equal(closed.liabilitiesAndEquityCents, BAYOU_ASSETS_CENTS);
    assert.equal(closed.balanced, true);
  });

  it('fails closed when Schedule L assets do not equal liabilities plus equity', () => {
    assert.throws(() => buildHandoffScheduleL([
      { account: '1010', name: 'Operating Cash', class: 'A', tax: '100.00' },
      { account: '3000', name: 'Capital Stock', class: 'Q', tax: '-50.00' },
    ], 0), /Schedule L is out of balance/);
  });
});
