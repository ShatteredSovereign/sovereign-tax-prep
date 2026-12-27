/**
 * Fresh-buyer end-to-end: UI tabs, CPA Quick Compute card, 1120-S CLI, and accounting handoff import.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dollars, renderWebUiHtml, runCli, startLocalUiServer } from '../src/index.ts';
import { EMBEDDED_LICENSE_PUBLIC_KEY } from '../src/support/license-public-key.ts';

function canon(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  const rec = value as Record<string, unknown>;
  return '{' + Object.keys(rec).sort().map((k) => JSON.stringify(k) + ':' + canon(rec[k])).join(',') + '}';
}

function seal(body: Record<string, unknown>): Record<string, unknown> {
  const payloadSha256 = createHash('sha256').update(canon(body), 'utf8').digest('hex');
  return { ...body, integrity: { algorithm: 'rfc8785-sha256', payloadSha256 } };
}

function accountingHandoff(includeSchema: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    ...(includeSchema ? { schemaVersion: 'sovereign.tax-handoff.v1' } : {}),
    tier: 'business',
    entity: { name: 'Pelican Marine Repair LLC', einLast4: '6789' },
    taxYear: 2025,
    generatedAt: '2025-12-31T23:59:59Z',
    booksHeadHash: 'a'.repeat(64),
    sixColumnTrialBalance: {
      asOf: '2025-12-31',
      unadjustedBalanced: true,
      adjustedBalanced: true,
      taxBalanced: true,
      rows: [
        { account: '4000', accountCode: '4000', name: 'Marine Repair Revenue', class: 'R', unadjusted: '-200000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-200000.00', tax: '-200000.00', unadjustedCents: -20_000_000, adjustedCents: -20_000_000, taxCents: -20_000_000 },
        { account: '6100', accountCode: '6100', name: 'Wages Expense', class: 'X', unadjusted: '50000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '50000.00', tax: '50000.00', unadjustedCents: 5_000_000, adjustedCents: 5_000_000, taxCents: 5_000_000 },
      ],
    },
    trialBalance: [
      { accountCode: '4000', name: 'Marine Repair Revenue', class: 'R', debitCents: 0, creditCents: 20_000_000, balanceCents: -20_000_000 },
      { accountCode: '6100', name: 'Wages Expense', class: 'X', debitCents: 5_000_000, creditCents: 0, balanceCents: 5_000_000 },
    ],
    taxLineMappings: [{ account: '4000', taxLine: 'Schedule C Line 1 Gross Receipts' }],
  };
  return seal(body);
}

describe('Fresh-buyer UI tabs, Quick Compute card, 1120-S CLI, and handoff import', () => {
  it('renders Delivery Package, What-If, Quarterly Estimates tabs and a CPA Quick Compute card shell', () => {
    const html = renderWebUiHtml();
    for (const token of [
      'data-tab="package"',
      'data-tab="whatif"',
      'data-tab="estimates"',
      'id="panel-package"',
      'id="panel-whatif"',
      'id="panel-estimates"',
      'One-Click Print / Save PDF',
      'window.print()',
      'id="compute-summary"',
      'Inspect JSON / audit trace',
      'CPA Return Summary',
    ]) {
      assert.ok(html.includes(token), token);
    }
    assert.equal(EMBEDDED_LICENSE_PUBLIC_KEY, '_iYZmfKxGXABBr_iJ0CnDiTjaQaJOW7SZn9J50yg6LQ');
  });

  it('serves non-blank planning APIs and a structured Quick Compute summary', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-fresh-ui-'));
    const started = await startLocalUiServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
    try {
      const html = await (await fetch(`${started.url}/`)).text();
      assert.ok(html.includes('id="panel-package"'));
      assert.ok(html.includes('id="pkg-print-btn"'));
      assert.ok(html.includes('id="wi-cards"'));
      assert.ok(html.includes('id="es-vouchers"'));

      const calc = await fetch(`${started.url}/api/quick-compute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxYear: 2025, filingMode: 'cpa', filingStatus: 'single', stateCode: 'LA', wagesDollars: 90_000, fedWithheldDollars: 13_000, stateWithheldDollars: 2_500 }),
      });
      assert.equal(calc.status, 200);
      const calcJson = (await calc.json()) as { summary: { filingStatus: string; agiCents: number; federalTaxCents: number; effectiveRateBps: number } };
      assert.equal(calcJson.summary.filingStatus, 'single');
      assert.ok(calcJson.summary.agiCents > 0);
      assert.ok(calcJson.summary.federalTaxCents > 0);
      assert.ok(calcJson.summary.effectiveRateBps > 0);

      const pkg = await fetch(`${started.url}/api/delivery-package`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ packageType: 'client', taxYear: 2025, filingStatus: 'single', stateCode: 'LA', wagesDollars: 90_000, fedWithheldDollars: 13_000, stateWithheldDollars: 2_500, taxpayerName: 'Jordan Mercer' }),
      });
      assert.equal(pkg.status, 200);
      const pkgJson = (await pkg.json()) as { html: string; sectionOrder: string[] };
      assert.ok(pkgJson.html.includes('window.print()'));
      assert.ok(pkgJson.html.includes('page-section'));
      assert.ok(pkgJson.html.includes('@media print'));
      assert.ok(pkgJson.sectionOrder.length > 0);

      for (const kind of ['exit', 'roth', 'entity', 'flow-through']) {
        const plan = await fetch(`${started.url}/api/plan/what-if`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind, taxYear: 2025, filingStatus: 'mfj', stateCode: 'LA', wagesDollars: 180_000, salePriceDollars: 1_000_000, basisDollars: 500_000, iraBalanceDollars: 250_000, profitDollars: 200_000, officerSalaryDollars: 80_000 }),
        });
        assert.equal(plan.status, 200, kind);
        const planJson = (await plan.json()) as { cards: { name: string; totalTaxCents: number; deltaTaxBps: number | null }[] };
        assert.ok(planJson.cards.length >= 2, kind);
        assert.ok(planJson.cards[0]?.name);
        assert.equal(typeof planJson.cards[1]?.deltaTaxBps, 'number', kind);
      }

      const est = await fetch(`${started.url}/api/estimates`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taxYear: 2025, filingStatus: 'single', stateCode: 'LA',
          priorYearAgiDollars: 120_000, priorYearTaxDollars: 18_000, currentYearProjectedTaxDollars: 22_000,
          projectedWithholdingDollars: 8_000, statePriorYearTaxDollars: 3_200, stateCurrentYearTaxDollars: 3_600,
          q1PaidDollars: 1_000, annualizedQ1IncomeDollars: 25_000,
        }),
      });
      assert.equal(est.status, 200);
      const estJson = (await est.json()) as { installments: { quarter: number; dueDate: string }[]; selectedMethod: string };
      assert.equal(estJson.installments.length, 4);
      assert.ok(estJson.installments[0]?.dueDate);
      assert.ok(estJson.selectedMethod);
    } finally {
      await started.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wires stax 1120-s and compute --form 1120-S and documents both in --help', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-1120s-'));
    const inputPath = join(dir, 'scorp.json');
    writeFileSync(inputPath, JSON.stringify({
      taxYear: 2025,
      entityName: 'Infinite Systems S-Corp',
      ein: '88-1234567',
      grossReceiptsCents: dollars(500_000),
      officerCompensationCents: dollars(120_000),
      otherDeductionsCents: dollars(80_000),
      owners: [
        { name: 'Tyler Tolbert', tin: '123-45-6789', ownershipBps: 7000 },
        { name: 'Partner Two', tin: '234-56-7890', ownershipBps: 3000 },
      ],
    }));
    try {
      const run = async (argv: string[]) => {
        const out: string[] = [];
        const err: string[] = [];
        const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
        return { code, stdout: out.join('\n'), stderr: err.join('\n') };
      };
      const help = await run(['--help']);
      assert.equal(help.code, 0);
      assert.ok(help.stdout.includes('1120-s <input.json>'));
      assert.ok(help.stdout.includes('--form 1040|1120-S'));

      const direct = await run(['1120-s', inputPath]);
      assert.equal(direct.code, 0, direct.stderr);
      const parsed = JSON.parse(direct.stdout) as { form: string; ordinaryBusinessIncomeCents: number; k1s: { ordinaryBusinessIncomeCents: number }[] };
      assert.equal(parsed.form, '1120-S');
      assert.equal(parsed.ordinaryBusinessIncomeCents, dollars(300_000));
      assert.equal(parsed.k1s[0]?.ordinaryBusinessIncomeCents, dollars(210_000));

      const viaCompute = await run(['compute', '--form', '1120-S', inputPath]);
      assert.equal(viaCompute.code, 0, viaCompute.stderr);
      assert.equal(JSON.parse(viaCompute.stdout).form, '1120-S');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('imports sovereign-accounting v1, structured rows, envelopes, and legacy missing schemaVersion', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-handoff-live-'));
    try {
      const run = async (file: string) => {
        const out: string[] = [];
        const err: string[] = [];
        const code = await runCli(['import-handoff', file, '--state', 'LA'], { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
        return { code, stdout: out.join('\n'), stderr: err.join('\n') };
      };

      const currentPath = join(dir, 'current.json');
      writeFileSync(currentPath, JSON.stringify(accountingHandoff(true)));
      const current = await run(currentPath);
      assert.equal(current.code, 0, current.stderr);
      assert.equal(JSON.parse(current.stdout).federal.scheduleCNetProfitCents, dollars(150_000));

      const legacyPath = join(dir, 'legacy.json');
      writeFileSync(legacyPath, JSON.stringify(accountingHandoff(false)));
      const legacy = await run(legacyPath);
      assert.equal(legacy.code, 0, legacy.stderr);

      const envelopePath = join(dir, 'envelope.json');
      writeFileSync(envelopePath, JSON.stringify({
        schemaVersion: 'sovereign.tax-handoff.v1',
        recordCount: 2,
        content: JSON.stringify(accountingHandoff(true)),
      }));
      const envelope = await run(envelopePath);
      assert.equal(envelope.code, 0, envelope.stderr);

      const structuredOnly = accountingHandoff(true);
      delete structuredOnly['sixColumnTrialBalance'];
      const resealed = seal(Object.fromEntries(Object.entries(structuredOnly).filter(([k]) => k !== 'integrity')));
      const structuredPath = join(dir, 'structured.json');
      writeFileSync(structuredPath, JSON.stringify(resealed));
      const structured = await run(structuredPath);
      assert.equal(structured.code, 0, structured.stderr);

      const summaryBody = {
        schemaVersion: '1.0',
        entity: { name: 'Pelican Marine Repair LLC', einLast4: '6789' },
        taxYear: 2025,
        period: { startDate: '2025-01-01', endDate: '2025-12-31' },
        currency: 'USD',
        balanced: true,
        totals: { netIncomeCents: '15000000' },
        rollups: [
          { category: 'income_statement.revenue', accountClass: 'R', netBalanceCents: '-20000000' },
          { category: 'income_statement.expenses', accountClass: 'X', netBalanceCents: '5000000' },
        ],
        ajeSummary: { count: 0, totalDebitCents: '0', totalCreditCents: '0', entries: [] },
      };
      const summaryPath = join(dir, 'summary.json');
      writeFileSync(summaryPath, JSON.stringify({
        ...summaryBody,
        integrity: { algorithm: 'sha256', canonicalization: 'rfc8785', sha256: createHash('sha256').update(canon(summaryBody), 'utf8').digest('hex') },
      }));
      const summary = await run(summaryPath);
      assert.equal(summary.code, 0, summary.stderr);
      assert.equal(JSON.parse(summary.stdout).federal.scheduleCNetProfitCents, dollars(150_000));

      const statusPath = join(dir, 'status.json');
      writeFileSync(statusPath, JSON.stringify({ schemaVersion: 'sovereign.tax-handoff.v1', recordCount: 2, outPath: 'handoff.json' }));
      const status = await run(statusPath);
      assert.equal(status.code, 1);
      assert.match(status.stderr, /CLI status envelope/);

      const badPath = join(dir, 'bad.json');
      writeFileSync(badPath, JSON.stringify({ hello: 'world' }));
      const bad = await run(badPath);
      assert.equal(bad.code, 1);
      assert.match(bad.stderr, /sa tax-handoff --out handoff.json/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
