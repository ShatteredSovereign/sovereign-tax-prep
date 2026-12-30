import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runFifoLots } from '../src/activity/fifo.ts';
import { detectWashSales } from '../src/federal/wash-sales.ts';
import { addOpeningLot, applyOpeningRefresh, emptyReturnWorkspace, previewOpeningRefresh, rollForwardWorkspace } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import type { ReturnWorkspace, WorkspaceActivity } from '../src/return-workspace/types.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { RETURN_WORKSPACE_CLIENT_SCRIPT } from '../src/ui/return-workspace-client.ts';

const start = emptyReturnWorkspace('1040', 2025);
const ira = { accountId: 'Retirement', dateAcquired: '2024-12-30', symbol: 'ABC', quantity: '4', ira: true };
const saved = addOpeningLot(start, { ...ira, cost: '' });
const taxable = { accountId: 'Taxable', dateAcquired: '2023-04-02', symbol: 'ABC', quantity: '4', cost: '40' };
const sale: WorkspaceActivity = {
  accountId: 'Taxable', txnId: 'sell', date: '2025-01-03', action: 'SELL', symbol: 'ABC', quantity: '4',
  costCents: 0, proceedsCents: 2800, feeCents: 0, ira: false, sourceFile: 'example.csv',
};
const withdrawal = { ...sale, accountId: 'Retirement', txnId: 'retired', date: '2025-01-02', quantity: '-1.5', ira: true };
const both = addOpeningLot(saved, taxable);

function match(workspace: ReturnWorkspace) {
  const input = workspaceToForm1040Input(workspace);
  return detectWashSales(input.forms1099B, input.openSecurityLots, input.retirementSales);
}

function persisted(workspace: ReturnWorkspace): ReturnWorkspace {
  return JSON.parse(JSON.stringify(workspace)) as ReturnWorkspace;
}

describe('retirement positions with missing security costs', () => {
  it('distinguishes a missing statement cost from an intentional zero and keeps the choice editable', () => {
    assert.equal(saved.lots[0]?.costCents, null);
    assert.deepEqual(addOpeningLot(start, ira).lots, saved.lots);
    assert.deepEqual(addOpeningLot(start, { ...ira, cost: '  ' }).lots, saved.lots);
    assert.throws(() => addOpeningLot(saved, ira), /duplicate/);
    const corrected = addOpeningLot(persisted(saved), { ...ira, cost: '0', editLot: 'lot-1' });
    assert.equal(corrected.lots.length, 1);
    assert.equal(corrected.lots[0]?.costCents, 0);
    const restored = addOpeningLot(corrected, { ...ira, cost: '', editLot: 'lot-1' });
    assert.deepEqual(restored.lots, saved.lots);
    assert.match(renderIrsBusinessAndInvestmentHtml(), /IRA or Roth.+leave cost basis blank/);
    assert.match(RETURN_WORKSPACE_CLIENT_SCRIPT, /r\.costCents === null \? 'Basis unknown'/);
  });

  it('does not silently accept malformed retirement costs or blank taxable costs', () => {
    for (const cost of [null, {}, false, '-', '$', '-1', '1.234', 'NaN']) {
      assert.throws(() => addOpeningLot(start, { ...ira, cost }));
    }
    for (const cost of [undefined, '', ' ']) {
      assert.throws(() => addOpeningLot(start, { ...taxable, cost }), /cost basis/);
    }
    assert.throws(() => addOpeningLot(saved, { ...ira, ira: false, cost: '', editLot: 'lot-1' }), /cost basis/);
    const tampered = saved.lots.map((lot) => ({ ...lot, ira: false }));
    assert.throws(() => runFifoLots(tampered, []), /taxable/);
    const open = runFifoLots(saved.lots, []).openLots;
    assert.throws(() => detectWashSales([], open.map((lot) => ({ ...lot, ira: false }))), /taxable/);
  });

  it('splits units without inventing a cost or letting taxable sales consume retirement lots', () => {
    const partial = runFifoLots(saved.lots, [withdrawal]);
    assert.deepEqual(partial.dispositions, []);
    assert.equal(partial.remainingLots[0]?.quantity, '2.5');
    assert.equal(partial.remainingLots[0]?.costCents, null);
    assert.equal(partial.openLots[0]?.costBasisCents, null);
    assert.throws(() => runFifoLots(saved.lots, [{ ...withdrawal, ira: false }]), /too few/);
    assert.throws(() => runFifoLots(saved.lots, [{ ...withdrawal, quantity: '4.1' }]), /too few/);
    const sameName = addOpeningLot(saved, { ...taxable, accountId: ira.accountId, dateAcquired: '2024-12-31' });
    const separate = runFifoLots(sameName.lots, [{ ...sale, accountId: ira.accountId }]);
    assert.equal(separate.dispositions[0]?.costBasisCents, 4000);
    assert.equal(separate.openLots[0]?.costBasisCents, null);
    assert.equal(separate.openLots[0]?.ira, true);
  });

  it('counts only the replacement units held at the loss, without adding any amount to the retirement basis', () => {
    const workspace = persisted({ ...both, activity: [withdrawal, sale] });
    const input = workspaceToForm1040Input(workspace);
    const wash = detectWashSales(input.forms1099B, input.openSecurityLots, input.retirementSales);
    assert.equal(wash.totalDisallowedCents, 750);
    assert.equal(wash.rows[0]?.gainOrLossCents, -450);
    assert.equal(wash.openLots[0]?.costBasisCents, null);
    const form = buildLiveGovernmentFormWorkstation(workspace);
    assert.equal(form.dispositions.length, 1);
    assert.equal(form.dispositions[0]?.code, 'W');
    assert.equal(form.dispositions[0]?.adjustmentCents, 750);
    const rolled = persisted(rollForwardWorkspace(workspace));
    assert.equal(rolled.lots[0]?.costCents, null);
    assert.equal(rolled.lots[0]?.quantity, '2.5');
    assert.deepEqual(rolled.replacementBasis, []);
    const closing = { ...withdrawal, quantity: '2.5', date: '2026-01-05' };
    const closed = workspaceToForm1040Input({ ...rolled, activity: [closing] });
    assert.deepEqual(closed.forms1099B, []);
    assert.deepEqual(closed.openSecurityLots, []);
  });

  it('distinguishes known zero from unknown when a reviewed rollover is corrected', () => {
    const rolled = persisted(rollForwardWorkspace(saved));
    const corrected = addOpeningLot(saved, { ...ira, editLot: 'lot-1', cost: 0 });
    const preview = previewOpeningRefresh(corrected, rolled);
    assert.equal(preview.status, 'review');
    assert.ok(preview.token);
    const updated = applyOpeningRefresh(corrected, rolled, preview.token);
    assert.equal(updated.lots[0]?.costCents, 0);
    assert.equal(rolled.lots[0]?.costCents, null);
    assert.equal(updated.lots.length, 1);
  });
});

describe('retirement purchases closed before year end', () => {
  const exit = { ...withdrawal, date: '2025-07-03', quantity: '4' };
  const buy = { ...withdrawal, txnId: 'buy', action: 'BUY', quantity: '4', date: '2025-01-10', proceedsCents: -3300 };

  it('retains a pre-loss IRA position sold later, without a second taxable sale or new opening lot', () => {
    const ws = { ...both, activity: [exit, sale, exit] };
    const input = workspaceToForm1040Input(ws);
    assert.deepEqual(input.openSecurityLots, []);
    assert.equal(input.retirementSales?.length, 1);
    assert.equal(input.retirementSales?.[0]?.costBasisCents, null);
    assert.equal(input.retirementSales?.[0]?.dateAcquired, ira.dateAcquired);
    const form = buildLiveGovernmentFormWorkstation(ws);
    assert.equal(form.dispositions.length, 1);
    assert.equal(form.dispositions[0]?.washSaleDisallowedCents, 1200);
    assert.equal(form.dispositions[0]?.gainOrLossCents, 0);
    assert.equal(form.boxes.find(b => b.boxId === 'schD:16')?.columns.finalCents, 0);
    const rolled = rollForwardWorkspace(ws);
    assert.deepEqual(rolled.lots, []);
    assert.deepEqual(rolled.activity, []);
    assert.deepEqual(rolled.replacementBasis, []);
  });

  it('uses actual retirement purchases within 30 days even if sold afterward, never their exit as a new purchase', () => {
    const ws = addOpeningLot(start, taxable);
    for (const [date, expected] of [['2025-02-02', 1200], ['2025-02-03', 0], ['2024-11-20', 0]] as const) {
      const row = { ...buy, date };
      assert.equal(match({ ...ws, activity: [sale, row, row, exit] }).totalDisallowedCents, expected);
    }
    const earlier = { ...exit, date: '2025-01-02' };
    assert.equal(match({ ...both, activity: [earlier, sale] }).totalDisallowedCents, 0);
    assert.equal(match({ ...both, activity: [{ ...earlier, date: sale.date }, sale] }).totalDisallowedCents, 0);
  });

  it('matches only residual units after an earlier exit, including a later partial exit and a held remainder', () => {
    const later = { ...exit, txnId: 'later', quantity: '1.25' };
    const ws = { ...both, activity: [withdrawal, sale, later] };
    const wash = match(ws);
    assert.equal(wash.totalDisallowedCents, 750);
    assert.equal(wash.rows[0]?.gainOrLossCents, -450);
    assert.equal(wash.openLots.length, 1);
    assert.equal(wash.openLots[0]?.quantity, 1.25);
    assert.equal(wash.openLots[0]?.costBasisCents, null);
    const rolled = rollForwardWorkspace(ws);
    assert.deepEqual(rolled.lots.map(r => [r.quantity, r.costCents]), [['1.25', null]]);
  });

  it('deduplicates repeated closed slices without losing distinct exits or repeated purchases', () => {
    const extra = addOpeningLot(both, { ...ira, allowDuplicate: true });
    const wide = addOpeningLot(extra, { ...taxable, quantity: '12', cost: '120', editLot: 'lot-2' });
    const first = { ...exit, quantity: '6' };
    const second = { ...exit, quantity: '2', txnId: 'exit-2' };
    const activity = [{ ...sale, quantity: '12', proceedsCents: 8400 }, first, second];
    const input = workspaceToForm1040Input({ ...wide, activity });
    const closed = input.retirementSales ?? [];
    assert.equal(closed.length, 3);
    const shares = [...closed, ...closed];
    assert.equal(detectWashSales(input.forms1099B, [], shares).totalDisallowedCents, 2400);
    const slice = closed[0]!;
    assert.throws(() => detectWashSales([], [], [...closed, { ...slice, quantity: 2 }]), /Conflicting/);
    assert.throws(() => detectWashSales([], [], [{ ...slice, saleTxnId: '' }]), /retirement/);
    assert.throws(() => detectWashSales([], [], [{ ...slice, dateSold: '2024-01-01' }]), /precedes/);
    assert.throws(() => detectWashSales([], [], [{ ...slice, dateSold: '2025-02-30' }]), /calendar/);
  });

  it('never reuses closed shares for a second loss and keeps transfer dates out of the matching window', () => {
    const twice = addOpeningLot(saved, { ...taxable, cost: '80', quantity: '8' });
    const second = { ...sale, txnId: 'sale2', date: '2025-01-04' };
    const wash = match({ ...twice, activity: [sale, second, exit] });
    assert.deepEqual(wash.rows.map(r => r.washSaleDisallowedCents), [1200, 0]);
    const old = addOpeningLot(addOpeningLot(start, taxable), { ...ira, dateAcquired: '2023-05-01' });
    const sent = { ...withdrawal, action: 'OUTBOUND_TRANSFER', quantity: '-4', proceedsCents: 0 };
    const received = { ...sent, txnId: 'received', action: 'SELF_CUSTODY_DEPOSIT', quantity: '4', accountId: 'Other IRA' };
    const moved = { ...old, activity: [sent, received, sale] };
    assert.deepEqual(workspaceToForm1040Input(moved).retirementSales, []);
    assert.equal(match(moved).totalDisallowedCents, 0);
  });

  it('carries a January retirement purchase as activity without increasing basis or reporting retirement proceeds', () => {
    const ws = addOpeningLot(start, taxable);
    const activity = [{ ...sale, date: '2025-12-20' }, { ...buy, date: '2026-01-10' }, { ...exit, date: '2026-01-15' }];
    const current = { ...ws, activity };
    assert.equal(match(current).totalDisallowedCents, 1200);
    const next = rollForwardWorkspace(current);
    assert.deepEqual(next.lots, []);
    assert.deepEqual(next.replacementBasis, []);
    const later = workspaceToForm1040Input(next);
    assert.equal(later.retirementSales?.[0]?.costBasisCents, 3300);
    assert.deepEqual(later.forms1099B, []);
    assert.deepEqual(later.openSecurityLots, []);
  });
});
