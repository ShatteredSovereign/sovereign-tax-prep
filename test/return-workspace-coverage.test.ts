import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCsvTable } from '../src/activity/csv.ts';
import { detectActivityCsvKind } from '../src/activity/detect.ts';
import { parseActivityCsv } from '../src/activity/parse.ts';
import { formatCentsAsDollars, parseDollarAmountToCents } from '../src/core/dollars-parse.ts';
import { bonusRateBps, currentYearMacrsCents } from '../src/federal/macrs.ts';
import { sumForm4797OrdinaryCents } from '../src/federal/form-4797.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { applyWorkspaceField, addDisposition, upsertScheduleEProperty } from '../src/return-workspace/edits.ts';
import { addInvestmentIncome, addOpeningLot } from '../src/return-workspace/more-edits.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { applyPriorYearTakeover, rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { returnContext, loadReturnWorkspace } from '../src/return-workspace/store.ts';
import { startLocalUiServer } from '../src/ui/server.ts';

const FIX = join(import.meta.dirname, '../fixtures/synthetic');

describe('return workspace coverage', () => {
  it('covers remaining parsers, bonus rates, and field edits', () => {
    assert.equal(formatCentsAsDollars(-105), '-1.05');
    assert.equal(parseDollarAmountToCents(12.34), 1234);
    assert.equal(detectActivityCsvKind(parseCsvTable('a,b\n1,2\n')), 'unknown');
    assert.throws(() => parseActivityCsv({ text: 'a,b\n1,2\n', filename: 'x.csv', accountId: 'a', ira: false }));
    assert.equal(bonusRateBps(2024, '2024-06-01', false), 6000);
    assert.equal(bonusRateBps(2025, '2025-01-10', false), 4000);
    assert.equal(bonusRateBps(2025, '2025-03-01', true), 0);
    const real = currentYearMacrsCents({
      taxYear: 2025, placedInService: '2025-02-14', costCents: 3_250_000_00, recoveryYears: 27.5,
      section179Cents: 0, electOutOfBonus: true, midQuarter: false,
    });
    assert.ok(real.macrsCents > 0);
    assert.equal(sumForm4797OrdinaryCents([{ description: 'x', proceedsCents: 100, costCents: 400, accumulatedDepreciationCents: 100 }]) < 0, true);
  });

  it('edits identity, Schedule E, dispositions, lots, and investment income', () => {
    let ws = emptyReturnWorkspace('1040', 2025);
    ws = applyWorkspaceField(ws, 'individual.taxpayer.firstName', 'Jordan');
    ws = applyWorkspaceField(ws, 'individual.filingStatus', 'mfj');
    ws = applyWorkspaceField(ws, 'individual.otherIncomeCents', '100.00');
    ws = upsertScheduleEProperty(ws, { propertyAddress: '1 Main', rents: '12000', expenses: '4000', passive: true });
    ws = addDisposition(ws, { description: 'Van', dateSold: '2025-08-01', proceeds: '5000', cost: '8000', accumulated: '6000' });
    ws = addOpeningLot(ws, { accountId: 'taxable', symbol: 'ACME', quantity: '10', dateAcquired: '2024-01-02', cost: '200.00' });
    ws = addInvestmentIncome(ws, { stakingFmv: '50.00', stakingSymbol: 'ETH', rsuFmv: '10.00', rsuSymbol: 'CCLD', rsuShares: '5' });
    const computed = computeReturnWorkspace(ws);
    assert.equal(computed.tieOut.entityName.includes('Jordan'), true);
    assert.throws(() => applyWorkspaceField(ws, 'nope', '1'));
  });

  it('rolls a 1040 forward and takes over a business return', () => {
    const next = rollForwardWorkspace(emptyReturnWorkspace('1040', 2025));
    assert.equal(next.taxYear, 2026);
    const biz = applyPriorYearTakeover(emptyReturnWorkspace('1120-S', 2025), {
      sourceYear: 2024, notes: '', owners: [], assets: [],
      shortTermCapitalLossCarryforwardCents: 0, longTermCapitalLossCarryforwardCents: 0, passiveActivityLossCarryforwardCents: 0,
      scheduleL: { cashCents: 1000 }, scheduleM2: { beginningAaaCents: 2000 },
    });
    assert.equal(biz.business.scheduleLBeginning?.cashCents, 1000);
  });

  it('covers workspace HTTP error paths and remaining actions', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-rw-cov-'));
    const scoped = (body: object) => JSON.stringify({ ...body, context: returnContext(loadReturnWorkspace(dir)) });
    const server = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const missing = await fetch(`${server.url}/api/return-workspace/edit`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: scoped({ field: 'individual.taxpayer.firstName', value: 'A' }),
      });
      assert.equal(missing.status, 400);
      await fetch(`${server.url}/api/return-workspace/start`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: scoped({ form: '1065', taxYear: 2025 }),
      });
      const partial = await fetch(`${server.url}/api/return-workspace/action`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: scoped({ action: 'owner', name: 'Partner A', tin: '111-11-1111', ownershipPercent: '60', outsideBasis: '100' }),
      });
      assert.equal(partial.status, 200);
      const stillUp = await fetch(`${server.url}/api/return-workspace`);
      assert.equal(stillUp.status, 200);
      const gov = await fetch(`${server.url}/api/govform/workstation`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: scoped({}),
      });
      assert.equal(gov.status, 200);
      await fetch(`${server.url}/api/return-workspace/start`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: scoped({ form: '1120-S', taxYear: 2025 }),
      });
      const actions = [
        { action: 'schedule-c', businessName: 'X', grossReceipts: '1', returnsAndAllowances: '0', operatingExpenses: '0' },
        { action: 'schedule-e', propertyAddress: 'P', rents: '1', expenses: '0', passive: true },
        { action: 'asset', description: 'Desk', placedInService: '2025-05-01', cost: '1000', recoveryYears: '7', section179: '0', electOutOfBonus: true },
        { action: 'disposition', description: 'Desk', acquisitionDate: '2024-05-01', dateSold: '2025-08-01', proceeds: '100', cost: '1000', accumulated: '100' },
        { action: 'owner', name: 'Pat', tin: '111-11-1111', ownershipPercent: '100', stockBasis: '10' },
        { action: 'schedule-l', column: 'beginning', cash: '10', buildings: '0', accumDep: '0', land: '0', otherAssets: '0', accountsPayable: '0', otherCurrentLiabilities: '0', loansFromOwners: '0', mortgages: '0', capitalStock: '10', apic: '0', retainedEarnings: '0' },
        { action: 'support', section1256: '100', magi: '240000', suspendedPal: '0', beginningAaa: '0', aep: '0', distributions: '0', nondeductible: '0' },
        { action: 'lot', accountId: 't', symbol: 'ACME', quantity: '1', dateAcquired: '2024-01-01', cost: '10' },
        { action: 'invest', stakingFmv: '1', rsuFmv: '1' },
      ];
      for (const body of actions) {
        const res = await fetch(`${server.url}/api/return-workspace/action`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: scoped(body),
        });
        assert.equal(res.status, 200, body.action);
      }
      const bad = await fetch(`${server.url}/api/return-workspace/action`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: scoped({ action: 'nope' }),
      });
      assert.equal(bad.status, 400);
      const csv = await fetch(`${server.url}/api/return-workspace/import-csv`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: scoped({ text: readFileSync(join(FIX, 'crypto-exchange.csv'), 'utf8'), filename: 'crypto-exchange.csv', accountId: 'CB', ira: false }),
      });
      assert.equal(csv.status, 200);
      const rolled = await fetch(`${server.url}/api/return-workspace/roll-forward`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: scoped({}),
      });
      assert.equal(rolled.status, 200);
      const take = await fetch(`${server.url}/api/return-workspace/takeover`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: scoped({ sourceYear: 2025, aaa: '1', aep: '0', stLoss: '0', ltLoss: '0', pal: '0', cash: '1', retainedEarnings: '1' }),
      });
      assert.equal(take.status, 200);
      const got = await fetch(`${server.url}/api/return-workspace`);
      assert.equal(((await got.json()) as { loaded: boolean }).loaded, true);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
