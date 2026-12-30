import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseDollarAmountToCents } from '../src/core/dollars-parse.ts';
import { parseActivityCsv } from '../src/activity/parse.ts';
import { runFifoLots } from '../src/activity/fifo.ts';
import { currentYearMacrsCents, midQuarterApplies } from '../src/federal/macrs.ts';
import { computeForm4797Disposition } from '../src/federal/form-4797.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { upsertScheduleC, addW2, addAsset } from '../src/return-workspace/edits.ts';
import { addOwner, saveScheduleL, saveSupportAmounts } from '../src/return-workspace/more-edits.ts';
import { applyPriorYearTakeover, rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { returnContext, loadReturnWorkspace, saveReturnWorkspace } from '../src/return-workspace/store.ts';
import { startLocalUiServer } from '../src/ui/server.ts';
import { renderWebUiHtml } from '../src/ui/html.ts';

const FIX = join(import.meta.dirname, '../fixtures/synthetic');

describe('dollar parsing and activity import', () => {
  it('parses ordinary dollar strings and rejects junk', () => {
    assert.equal(parseDollarAmountToCents('1,234.56'), 123456);
    assert.equal(parseDollarAmountToCents('$10.5'), 1050);
    assert.equal(parseDollarAmountToCents('-12.00'), -1200);
    assert.throws(() => parseDollarAmountToCents('12.345'));
    assert.throws(() => parseDollarAmountToCents('abc'));
  });

  it('imports synthetic brokerage and crypto CSVs and runs FIFO', () => {
    const broker = parseActivityCsv({
      text: readFileSync(join(FIX, 'broker-activity.csv'), 'utf8'),
      filename: 'broker-activity.csv',
      accountId: '*1001',
      ira: false,
    });
    assert.equal(broker.kind, 'broker-activity');
    const fifo = runFifoLots([], broker.activity);
    assert.equal(fifo.dispositions.length, 1);
    assert.equal(fifo.dispositions[0]?.proceedsCents, 24900);
    const lots = parseActivityCsv({
      text: readFileSync(join(FIX, 'broker-1099b.csv'), 'utf8'),
      filename: 'broker-1099b.csv',
      accountId: '*1001',
      ira: false,
    });
    assert.equal(lots.lots.length, 1);
    const crypto = parseActivityCsv({
      text: readFileSync(join(FIX, 'crypto-exchange.csv'), 'utf8'),
      filename: 'crypto-exchange.csv',
      accountId: 'CB01',
      ira: false,
    });
    assert.equal(runFifoLots([], crypto.activity).dispositions.length, 1);
  });
});

describe('MACRS, 4797, workspace compute, rollover', () => {
  it('computes half-year MACRS and mid-quarter trigger', () => {
    const macrs = currentYearMacrsCents({
      taxYear: 2025,
      placedInService: '2025-03-01',
      costCents: 1_000_000,
      recoveryYears: 5,
      section179Cents: 0,
      electOutOfBonus: true,
      midQuarter: false,
    });
    assert.equal(macrs.macrsCents, 200_000);
    assert.equal(midQuarterApplies([
      { placedInService: '2025-11-01', costCents: 500_000, recoveryYears: 5 },
      { placedInService: '2025-02-01', costCents: 400_000, recoveryYears: 5 },
    ], 2025), true);
  });

  it('computes 1245 recapture and honest 1040 checks', () => {
    const sale = computeForm4797Disposition({
      description: 'Truck',
      proceedsCents: 800_000,
      costCents: 1_000_000,
      accumulatedDepreciationCents: 700_000,
    });
    assert.equal(sale.ordinaryRecaptureCents, 500_000);
    let ws = emptyReturnWorkspace('1040', 2025);
    ws = addW2(ws, { employerName: 'Northwind LLC', wages: '80000.00', federalWithheld: '9000.00' });
    ws = upsertScheduleC(ws, { businessName: 'Print Shop', grossReceipts: '50000', returnsAndAllowances: '0', operatingExpenses: '20000' });
    const computed = computeReturnWorkspace(ws);
    assert.equal(computed.tieOut.form, '1040');
    const schL = computed.tieOut.checks.find((c) => c.checkId === 'schedule-l');
    assert.equal(schL?.applies, false);
    assert.equal(schL?.passed, null);
    assert.ok(!computed.tieOut.checks.some((c) => c.applies && c.passed === true && c.detail.includes('hardcoded')));
  });

  it('computes 1120-S Schedule L internal check and rolls basis forward', () => {
    let ws = emptyReturnWorkspace('1120-S', 2025);
    ws = {
      ...ws,
      business: { ...ws.business, entityName: 'Northwind Tools Inc.', ein: '12-3456789', grossReceiptsCents: 10_000_000, otherDeductionsCents: 4_000_000 },
    };
    ws = addOwner(ws, { name: 'Alex Owner', tin: '111-11-1111', ownershipPercent: '100', stockBasis: '50000', debtBasis: '0' });
    ws = saveScheduleL(ws, 'ending', {
      cash: '20000', buildings: '0', accumDep: '0', land: '0', otherAssets: '0',
      accountsPayable: '0', otherCurrentLiabilities: '0', loansFromOwners: '0', mortgages: '0',
      capitalStock: '10000', apic: '0', retainedEarnings: '10000',
    });
    ws = saveSupportAmounts(ws, { beginningAaa: '10000', aep: '0', distributions: '0', nondeductible: '0', section1256: '0', magi: '0', suspendedPal: '0' });
    const computed = computeReturnWorkspace(ws);
    const schL = computed.tieOut.checks.find((c) => c.checkId === 'schedule-l');
    assert.equal(schL?.applies, true);
    assert.equal(schL?.passed, true);
    const next = rollForwardWorkspace(ws);
    assert.equal(next.taxYear, 2026);
    assert.equal(next.business.owners[0]?.beginningStockBasisCents !== undefined, true);
  });

  it('applies prior-year takeover carryovers', () => {
    const ws = applyPriorYearTakeover(emptyReturnWorkspace('1040', 2025), {
      sourceYear: 2024,
      notes: 'takeover',
      owners: [],
      assets: [],
      shortTermCapitalLossCarryforwardCents: 150_000,
      longTermCapitalLossCarryforwardCents: 50_000,
      passiveActivityLossCarryforwardCents: 25_000,
    });
    assert.equal(ws.individual.shortTermCapitalLossCarryforwardCents, 150_000);
  });
});

describe('return workspace UI routes', () => {
  it('removes raw JSON entry and starts a dollar return from the UI API', async () => {
    const html = renderWebUiHtml();
    assert.equal(html.includes('cr-payload'), false);
    assert.equal(html.includes('Return Input Workpaper (JSON)'), false);
    assert.ok(html.includes('id="cr-start-btn"'));
    assert.ok(html.includes('Form 1120-S'));
    assert.ok(html.includes('Brokerage / crypto'));
    const dir = mkdtempSync(join(tmpdir(), 'stax-rw-'));
    const server = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const started = await fetch(`${server.url}/api/return-workspace/start`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ form: '1040', taxYear: 2025 }),
      });
      assert.equal(started.status, 200);
      const context = returnContext(loadReturnWorkspace(dir));
      const w2 = await fetch(`${server.url}/api/return-workspace/action`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ context, action: 'w2', employerName: 'Northwind LLC', wages: '80,000.00', federalWithheld: '9,000.00' }),
      });
      const body = await w2.json() as { tieOut: { rows: { line: string; amountCents: number }[] } };
      assert.equal(body.tieOut.rows.find((r) => r.line === '1a')?.amountCents, 8_000_000);
      const csv = await fetch(`${server.url}/api/return-workspace/import-csv`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          context, text: readFileSync(join(FIX, 'broker-activity.csv'), 'utf8'),
          filename: 'broker-activity.csv',
          accountId: '*1001',
          ira: false,
        }),
      });
      assert.equal(csv.status, 200);
      const live = await fetch(`${server.url}/api/govform/workstation`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      });
      const gov = await live.json() as { liveReturn: boolean };
      assert.equal(gov.liveReturn, true);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists the working return atomically', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-rw-store-'));
    try {
      const ws = addAsset(emptyReturnWorkspace('1040', 2025), {
        description: 'Laptop', placedInService: '2025-04-01', cost: '2000', recoveryYears: '5', section179: '0', electOutOfBonus: true,
      });
      saveReturnWorkspace(dir, ws);
      assert.equal(loadReturnWorkspace(dir)?.assets.length, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
