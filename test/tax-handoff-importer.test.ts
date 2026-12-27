import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runCli } from '../src/cli/main.ts';
import { computeReturnFromTaxHandoff } from '../src/handoff/handoff-compute.ts';
import {
  TAX_HANDOFF_SCHEMA_VERSION,
  importTaxHandoff,
  verifyTaxHandoffSeal,
} from '../src/handoff/import-tax-handoff.ts';
import { startLocalUiServer } from '../src/ui/server.ts';

function canon(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  const rec = value as Record<string, unknown>;
  return '{' + Object.keys(rec).sort().map((k) => JSON.stringify(k) + ':' + canon(rec[k])).join(',') + '}';
}

function buildSealedHandoff(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    tier: 'business',
    entity: { name: 'Pelican Marine Repair LLC', ein: '12-3456789' },
    taxYear: 2025,
    generatedAt: '2025-12-31T23:59:59Z',
    booksHeadHash: 'a'.repeat(64),
    sixColumnTrialBalance: {
      asOf: '2025-12-31',
      unadjustedBalanced: true,
      adjustedBalanced: true,
      taxBalanced: true,
      rows: [
        { account: '1010', name: 'Operating Cash', class: 'A', unadjusted: '95000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '95000.00', tax: '95000.00' },
        { account: '4000', name: 'Marine Repair Revenue', class: 'R', unadjusted: '-200000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-200000.00', tax: '-200000.00' },
        { account: '4050', name: 'Sales Returns & Allowances', class: 'R', unadjusted: '5000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '5000.00', tax: '5000.00' },
        { account: '5000', name: 'Cost of Goods Sold - Parts', class: 'X', unadjusted: '40000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '40000.00', tax: '40000.00' },
        { account: '6100', name: 'Wages & Salaries Expense', class: 'X', unadjusted: '50000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '50000.00', tax: '50000.00' },
        { account: '6500', name: 'Depreciation Expense', class: 'X', unadjusted: '10000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '10000.00', tax: '10000.00' },
      ],
    },
    bookToTaxBridge: {
      bookNetIncome: '95000.00',
      totalPermanent: '0.00',
      totalTemporary: '0.00',
      taxableIncome: '95000.00',
      permanentItems: [],
      temporaryItems: [],
    },
    taxLineMappings: [
      { account: '4000', taxLine: 'Schedule C Line 1 Gross Receipts' },
      { account: '5000', taxLine: 'Schedule C Line 4 Cost of Goods Sold' },
      { account: '6100', taxLine: 'Schedule C Line 26 Wages' },
      { account: '6500', taxLine: 'Schedule C Line 13 Depreciation' },
    ],
    vendor1099Summary: [],
    carryforwardParity: null,
    sourceProvenance: [],
    ...overrides,
  };
  const payloadSha256 = createHash('sha256').update(canon(body), 'utf8').digest('hex');
  return {
    ...body,
    integrity: { algorithm: 'rfc8785-sha256', payloadSha256 },
  };
}

describe('sealed sovereign.tax-handoff.v1 importer', () => {
  it('verifies seal and computes accurate Schedule C, Form 1040, and Louisiana IT-540', () => {
    const packet = buildSealedHandoff();
    assert.equal(verifyTaxHandoffSeal(packet), true);
    assert.equal(verifyTaxHandoffSeal(JSON.stringify(packet)), true);

    const imported = importTaxHandoff(packet, { filingStatus: 'single' });
    assert.equal(imported.schemaVersion, TAX_HANDOFF_SCHEMA_VERSION);
    assert.equal(imported.taxYear, 2025);
    assert.equal(imported.entityName, 'Pelican Marine Repair LLC');
    assert.equal(imported.scheduleCSummary.grossReceiptsCents, 20_000_000);
    assert.equal(imported.scheduleCSummary.returnsAndAllowancesCents, 500_000);
    assert.equal(imported.scheduleCSummary.costOfGoodsSoldCents, 4_000_000);
    assert.equal(imported.scheduleCSummary.operatingExpensesCents, 6_000_000);
    assert.equal(imported.scheduleCSummary.netProfitCents, 9_500_000);
    assert.equal(imported.scheduleCSummary.mappedLineCount, 4);

    const bundle = computeReturnFromTaxHandoff(packet, { filingStatus: 'single', stateCode: 'LA' });
    assert.equal(bundle.form, '1040');
    if (bundle.form !== '1040') throw new Error('expected Form 1040');
    assert.equal(bundle.federal.scheduleCNetProfitCents, 9_500_000);
    assert.ok(bundle.federal.totalTaxCents > 0);
    assert.ok(bundle.state !== null);
    assert.equal(bundle.state.stateCode, 'LA');
    assert.ok(bundle.state.stateTaxCents > 0);
    assert.equal(JSON.stringify(bundle).includes('123-45-6789'), false);
    assert.equal(JSON.stringify(bundle).includes('100 Harbor Blvd'), false);
  });

  it('rejects tampered payloads, invalid seals, unsupported schema versions, unbalanced TB, and prototype pollution', () => {
    const valid = buildSealedHandoff();
    const tampered = structuredClone(valid);
    const tb = tampered['sixColumnTrialBalance'] as { rows: { tax: string }[] };
    tb.rows[1]!.tax = '-200000.01'; // 1-cent tamper after sealing
    assert.equal(verifyTaxHandoffSeal(tampered), false);
    assert.throws(() => importTaxHandoff(tampered), /seal verification failed/);

    assert.throws(() => importTaxHandoff('{broken json'), /Malformed tax handoff JSON/);
    assert.throws(
      () => importTaxHandoff('{"schemaVersion":"sovereign.tax-handoff.v1","__proto__":{"evil":1}}'),
      /prototype pollution|forbidden|__proto__/i,
    );

    const wrongSchema = buildSealedHandoff({ schemaVersion: 'sovereign.tax-handoff.v99' });
    assert.equal(verifyTaxHandoffSeal(wrongSchema), false);
    assert.throws(() => importTaxHandoff(wrongSchema), /Unsupported tax handoff schemaVersion/);

    const unbalanced = buildSealedHandoff({
      sixColumnTrialBalance: {
        asOf: '2025-12-31',
        unadjustedBalanced: false,
        adjustedBalanced: false,
        taxBalanced: false,
        rows: [],
      },
    });
    assert.throws(() => importTaxHandoff(unbalanced), /not balanced/);

    const badYear = buildSealedHandoff({ taxYear: 2019 });
    assert.throws(() => importTaxHandoff(badYear), /Unsupported federal tax year/);

    const missingIntegrity = { ...valid };
    delete missingIntegrity['integrity'];
    assert.throws(() => importTaxHandoff(missingIntegrity), /missing integrity seal/);
  });

  it('wires CLI stax import-handoff and UI POST /api/import-handoff cleanly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-handoff-'));
    const validPath = join(dir, 'handoff.json');
    const tamperedPath = join(dir, 'tampered.json');
    const packet = buildSealedHandoff();
    writeFileSync(validPath, JSON.stringify(packet), 'utf8');
    const bad = structuredClone(packet);
    bad['taxYear'] = 2024; // tampered without re-sealing
    writeFileSync(tamperedPath, JSON.stringify(bad), 'utf8');

    try {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(
        ['import-handoff', validPath, '--state', 'LA', '--filing-status', 'single', '--json'],
        { stdout: (s) => { out.push(s); }, stderr: (s) => { err.push(s); }, interactive: false },
      );
      assert.equal(code, 0, err.join('\n'));
      const parsed = JSON.parse(out.join('\n')) as { federal: { scheduleCNetProfitCents: number }; state: { stateCode: string } };
      assert.equal(parsed.federal.scheduleCNetProfitCents, 9_500_000);
      assert.equal(parsed.state.stateCode, 'LA');

      const badErr: string[] = [];
      const badCode = await runCli(
        ['import-handoff', tamperedPath, '--state', 'LA'],
        { stdout: () => {}, stderr: (s) => { badErr.push(s); }, interactive: false },
      );
      assert.equal(badCode, 1);
      assert.match(badErr.join('\n'), /seal verification failed/);

      const srv = await startLocalUiServer({ dataDir: join(dir, 'ui-data'), port: 0 });
      try {
        const res = await fetch(`${srv.url}/api/import-handoff`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: srv.url },
          body: JSON.stringify({ handoff: packet, stateCode: 'LA', filingStatus: 'single' }),
        });
        assert.equal(res.status, 200);
        const body = (await res.json()) as { federal: { scheduleCNetProfitCents: number }; state: { stateCode: string } };
        assert.equal(body.federal.scheduleCNetProfitCents, 9_500_000);
        assert.equal(body.state.stateCode, 'LA');

        const resBad = await fetch(`${srv.url}/api/import-handoff`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: srv.url },
          body: JSON.stringify({ handoff: bad, stateCode: 'LA' }),
        });
        assert.equal(resBad.status, 400);
      } finally {
        await srv.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('covers all validation edge cases and optional Schedule C / state parameters', () => {
    const valid = buildSealedHandoff();
    // Unsupported integrity algorithm
    const badAlg = { ...valid, integrity: { algorithm: 'md5', payloadSha256: 'a'.repeat(64) } };
    assert.throws(() => importTaxHandoff(badAlg), /Unsupported integrity algorithm/);
    // Invalid hex digest format
    const badHex = { ...valid, integrity: { algorithm: 'rfc8785-sha256', payloadSha256: 'not-hex' } };
    assert.throws(() => importTaxHandoff(badHex), /64-char lowercase hex/);
    // Non-array rows
    const badRows = buildSealedHandoff({
      sixColumnTrialBalance: { asOf: '2025-12-31', unadjustedBalanced: true, adjustedBalanced: true, taxBalanced: true, rows: 'nope' },
    });
    assert.throws(() => importTaxHandoff(badRows), /rows must be an array/);
    // Empty entity name
    const badEnt = buildSealedHandoff({ entity: { name: '   ' } });
    assert.throws(() => importTaxHandoff(badEnt), /entity.name must be a non-empty string/);
    // Non-integer taxYear
    const badYr = buildSealedHandoff({ taxYear: '2025' });
    assert.throws(() => importTaxHandoff(badYr), /taxYear must be an integer/);
    // Invalid money string in row
    const badMoney = buildSealedHandoff({
      sixColumnTrialBalance: {
        asOf: '2025-12-31',
        unadjustedBalanced: true,
        adjustedBalanced: true,
        taxBalanced: true,
        rows: [
          { account: '4000', name: 'Rev', class: 'R', unadjusted: '0', aje: '0', rje: '0', tje: '0', adjusted: '0', tax: 'abc' },
        ],
      },
    });
    assert.throws(() => importTaxHandoff(badMoney), /Invalid decimal money string/);
    // Expense-class returns/allowances + no stateCode + optional w2s/isSstb/stateWithheldCents
    const withExpReturns = buildSealedHandoff({
      sixColumnTrialBalance: {
        asOf: '2025-12-31',
        unadjustedBalanced: true,
        adjustedBalanced: true,
        taxBalanced: true,
        rows: [
          { account: '4000', name: 'Service Revenue', class: 'R', unadjusted: '-100000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-100000.00', tax: '-100000.00' },
          { account: '6050', name: 'Customer Discounts & Allowances', class: 'X', unadjusted: '2000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '2000.00', tax: '2000.00' },
        ],
      },
    });
    const noState = computeReturnFromTaxHandoff(withExpReturns, {
      isSstb: true,
      principalBusinessCode: '541211',
      w2s: [],
    });
    assert.equal(noState.form, '1040');
    assert.equal(noState.state, null);
    assert.equal(noState.handoff.scheduleCSummary.returnsAndAllowancesCents, 200_000);
    const withWh = computeReturnFromTaxHandoff(withExpReturns, { stateCode: 'LA', stateWithheldCents: 100_000 });
    assert.ok(withWh.state !== null);
  });
});
