import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveBusinessAmounts, selectOwner } from '../src/return-workspace/business-fields.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOwner, saveScheduleL, saveSupportAmounts } from '../src/return-workspace/more-edits.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { returnContext, loadReturnWorkspace, saveReturnWorkspace } from '../src/return-workspace/store.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { ownerFields } from '../src/ui/business-workpapers.ts';
import { returnWorkspaceRoutes } from '../src/ui/return-workspace-routes.ts';

async function takeover(ws: ReturnWorkspace, body: Record<string, unknown>): Promise<ReturnWorkspace> {
  const dir = mkdtempSync(join(tmpdir(), 'stax-opening-'));
  const routes = new Map(returnWorkspaceRoutes({
    readBodyJson: () => Promise.resolve({ ...body, context: returnContext(ws) }),
    sendJson: (_res, status) => assert.equal(status, 200),
  }));
  const req = new IncomingMessage(new Socket());
  try {
    saveReturnWorkspace(dir, ws);
    const endpoint = routes.get('POST /api/return-workspace/takeover');
    assert.ok(endpoint);
    await endpoint(req, new ServerResponse(req), dir);
    const saved = loadReturnWorkspace(dir);
    assert.ok(saved);
    return saved;
  } finally {
    req.destroy();
    rmSync(dir, { recursive: true, force: true });
  }
}

function amounts(ws: ReturnWorkspace, ...lines: string[]) {
  const { boxes } = buildLiveGovernmentFormWorkstation(ws);
  return lines.map(id => boxes.find(b => b.boxId === id && !b.unsupported)?.columns.finalCents);
}

const partnerRows = ['partnerBasis:6', 'partnerBasis:7', 'partnerBasis:9', 'partnerBasis:10', 'partnerBasis:11'];

describe('Partner basis worksheet lines 12–16', () => {
  it('reduces basis for expenses separately from losses and carries each unused amount independently', () => {
    const business = saveBusinessAmounts(emptyReturnWorkspace('1065', 2025), { nd: '40', other: '5' });
    const first = addOwner(business, { name: 'Morgan', ownershipPercent: '100', outsideBasis: '30', suspendedLoss: '3' });
    assert.deepEqual(amounts(first, 'f1065K:18c', ...partnerRows), [4000, 3000, 0, 0, 800, 1000]);
    const rolled = rollForwardWorkspace(first);
    assert.equal(rolled.business.owners[0]?.priorNondeductibleCents, 1000);
    assert.equal(rolled.business.owners[0]?.priorYearSuspendedLossCents, 800);
    const second = saveBusinessAmounts(rolled, { gross: '14' });
    assert.deepEqual(amounts(second, 'f1065K:18c', ...partnerRows), [0, 1000, 400, 0, 400, 0]);
  });

  it('accepts a prior nondeductible carry for one partner and preserves ownership allocations', () => {
    assert.match(ownerFields(), /data-dollar="priorNondeductibleCents" name="priorNondeductible"/);
    const business = saveBusinessAmounts(emptyReturnWorkspace('1065', 2025), { nd: '20', gross: '100' });
    const partial = addOwner(business, { name: 'A', ownershipPercent: '60', outsideBasis: '0', priorNondeductible: '5' });
    const both = addOwner(partial, { name: 'B', ownershipPercent: '40', outsideBasis: '0', distributions: '10' });
    assert.deepEqual(amounts(both, ...partnerRows), [800, 0, 2200, 0, 0]);
    assert.deepEqual(amounts(selectOwner(both, { index: 0 }), ...partnerRows), [1700, 0, 4300, 0, 0]);
    assert.throws(() => addOwner(business, { name: 'A', ownershipPercent: '100', priorNondeductible: '-2' }), /negative/);
  });
});

describe('Prior-year takeover', () => {
  it('retains untouched detail and checks both Schedule L columns after a partial update', async () => {
    const draft = saveBusinessAmounts(emptyReturnWorkspace('1120-S', 2025), { aaa: '100', aep: '30' });
    const beginning = saveScheduleL(draft, 'beginning', {
      cash: '100', buildings: '500', accumDep: '100', capitalStock: '450', loansFromOwners: '50',
    });
    const complete = saveScheduleL(beginning, 'ending', { cash: '75', capitalStock: '75' });
    const changed = await takeover(complete, { sourceYear: '2024', cash: '110', aaa: '-90', aep: ' ', retainedEarnings: '' });
    assert.equal(changed.business.scheduleM2?.accumulatedEarningsAndProfitsCents, 3000);
    assert.equal(changed.business.scheduleM2?.beginningAaaCents, -9000);
    const screen = buildLiveGovernmentFormWorkstation(changed);
    const beginningAmounts = ['1', '10a', '10b', '15', '19', '22', '27'].map(line =>
      screen.boxes.find(b => b.boxId === 'f1120sL:' + line)?.columns.pyCents);
    assert.deepEqual(beginningAmounts, [11000, 50000, 10000, 51000, 5000, 45000, 50000]);
    const check = screen.tieOut.checks.find(c => c.checkId === 'schedule-l-beginning');
    assert.equal(check?.passed, false);
    assert.equal(check?.differenceCents, 1000);
    assert.equal(screen.tieOut.checks.find(c => c.checkId === 'schedule-l')?.passed, true);
    const adjusted = await takeover(changed, { retainedEarnings: '10', aep: '0', aaa: '', cash: '' });
    assert.equal(adjusted.business.scheduleM2?.accumulatedEarningsAndProfitsCents, 0);
    assert.equal(adjusted.business.scheduleM2?.beginningAaaCents, -9000);
    const after = buildLiveGovernmentFormWorkstation(adjusted);
    assert.equal(after.tieOut.checks.find(c => c.checkId === 'schedule-l-beginning')?.passed, true);
    assert.equal(after.boxes.find(b => b.boxId === 'f1120sL:27')?.columns.pyCents, 51000);
  });

  it('rejects the wrong source year, preserves blank columns, and uses the partnership capital line', async () => {
    const draft = emptyReturnWorkspace('1065', 2026);
    await assert.rejects(takeover(draft, { sourceYear: 2024 }), /2025 ending balances/);
    await assert.rejects(takeover(draft, { sourceYear: '2026' }), /2025 ending balances/);
    await assert.rejects(takeover(draft, { sourceYear: 2027 }), /2025 ending balances/);
    await assert.rejects(takeover(draft, { cash: '-' }), /dollar amount/);
    const blank = await takeover(draft, { sourceYear: '', cash: '', retainedEarnings: '' });
    assert.equal(blank.takeover?.sourceYear, 2025);
    assert.equal(blank.business.scheduleLBeginning, undefined);
    const adjusted = await takeover(blank, { cash: '13', retainedEarnings: '13' });
    assert.equal(adjusted.business.scheduleLBeginning?.partnersCapitalCents, 1300);
    assert.equal(adjusted.business.scheduleLBeginning?.retainedEarningsCents, undefined);
  });

  it('does not erase unrelated 1040 loss carryovers or MAGI when updating only one field', async () => {
    const base = saveSupportAmounts(emptyReturnWorkspace('1040', 2025), { suspendedPal: '7', magi: '12000' });
    const prior = await takeover(base, { sourceYear: '2024', stLoss: '3', ltLoss: '6', pal: '' });
    const next = await takeover(prior, { stLoss: '0', ltLoss: ' ' });
    assert.equal(next.individual.shortTermCapitalLossCarryforwardCents, 0);
    assert.equal(next.individual.longTermCapitalLossCarryforwardCents, 600);
    assert.equal(next.individual.passiveActivityLossCarryforwardCents, 700);
    assert.equal(next.individual.form8582?.priorYearSuspendedLossCents, 700);
    assert.equal(next.individual.form8582?.magiCents, 1200000);
  });
});
