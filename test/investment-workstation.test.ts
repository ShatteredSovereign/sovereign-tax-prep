import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { describe, it } from 'node:test';
import { parseActivityCsv } from '../src/activity/parse.ts';
import { newActivityRows, reconcileSales } from '../src/activity/statements.ts';
import { dispositionRows, reportingBox } from '../src/federal/dispositions.ts';
import type { Form1099B } from '../src/federal/types.ts';
import { addInvestmentIncome, addOpeningLot, emptyReturnWorkspace, rollForwardWorkspace } from '../src/return-workspace/actions.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { changeReturnYear, openSavedYear, saveReturnWorkspace, loadReturnWorkspace } from '../src/return-workspace/store.ts';
import type { ReturnWorkspace, WorkspaceActivity } from '../src/return-workspace/types.ts';
import { renderClientScript } from '../src/ui/client-script.ts';

const start = emptyReturnWorkspace('1040', 2025);
const base: Form1099B = {
  saleTxnId: 'sale', dateAcquired: '2025-02-01', dateSold: '2025-05-02',
  description: 'XYZ', proceedsCents: 1200, costBasisCents: 900, term: 'short',
  quantity: 1, basisReportedToIrs: false, statement: 'none',
};
const form: Form1099B = { ...base, statement: '1099-B', basisReportedToIrs: true };
function activity(txnId: string, date: string, action: string, proceedsCents: number): WorkspaceActivity {
  return { txnId, date, accountId: 'A', symbol: 'XYZ', action, quantity: '1',
    proceedsCents, costCents: 0, feeCents: 0, ira: false, sourceFile: 'example.csv' };
}
function columns(ws: ReturnWorkspace) {
  const live = buildLiveGovernmentFormWorkstation(ws);
  return new Map(live.boxes.map((box) => [box.boxId, box.columns.finalCents]));
}

describe('statement evidence and Form 8949', () => {
  it('keeps all twelve reporting categories and all adjusted gain on the correct lines', () => {
    const lots: Form1099B[] = [];
    for (const digitalAsset of [false, true]) {
      for (const term of ['short','long'] as const) {
        const common = { ...base, term, digitalAsset };
        const statement = digitalAsset ? '1099-DA' : '1099-B';
        lots.push({ ...common, statement, basisReportedToIrs: true }, { ...common, statement }, common);
      }
    }
    assert.equal(lots.map(reportingBox).join(''), 'ABCDEFGHIJKL');
    const values = columns({ ...start, individual: { ...start.individual, forms1099B: lots } });
    for (const line of ['1b','2','3','8b','9','10']) assert.equal(values.get('schD:' + line), 600);
    assert.equal(values.get('schD:16'), 3600);
    assert.equal(values.get('schD:21'), 0);
    assert.equal(values.get('f8949:gain'), 3600);
  });
  it('uses statement basis in e if covered, corrects in g, and retains both noncovered slices', () => {
    const input = workspaceToForm1040Input(start);
    const joined = reconcileSales([base], [{ ...form, costBasisCents: 300 }]);
    const [row] = dispositionRows({ ...input, forms1099B: joined });
    assert.equal(row?.costBasisCents, 300);
    assert.equal(row?.code, 'B');
    assert.equal(row?.adjustmentCents, -600);
    assert.equal(row?.gainOrLossCents, 300);
    const missing = { ...form, basisReportedToIrs: false, costBasisCents: 0 };
    const sales = reconcileSales([base, base], [missing, { ...missing, dateAcquired: 'UNKNOWN' }]);
    assert.deepEqual(sales.map((r) => [r.adjustmentCode, r.costBasisCents]), [['B',900],['B',900]]);
    assert.equal(reconcileSales([], [form]).length, 1);
    assert.throws(() => reconcileSales([], [{ ...missing, dateAcquired: 'UNKNOWN' }]), /opening lots/);
    assert.throws(() => reconcileSales([base], [{ ...form, statement: '1099-DA' }]), /1099-DA/);
    assert.throws(() => reconcileSales([base], [{ ...form, quantity: 0 }]), /units/);
    assert.throws(() => reconcileSales([base], [{ ...form, proceedsCents: 1 }]), /disagree/);
    assert.throws(() => reconcileSales([], [{ ...form, saleTxnId: '' }]), /transaction ID/);
  });
  it('uses a single report on split FIFO lots, conserving all proceeds, adjustments and basis', () => {
    const a = { ...base, quantity: 2, proceedsCents: 2400, costBasisCents: 1800 };
    const one = { ...form, quantity: 3, proceedsCents: 3600, costBasisCents: 2701, washSaleDisallowedCents: 10 };
    const sales = reconcileSales([base, a], [one]);
    assert.deepEqual(sales.map((r) => r.costBasisCents), [900,1801]);
    assert.deepEqual(sales.map((r) => r.washSaleDisallowedCents), [3,7]);
    const mixed = reconcileSales([base,a], [form,{ ...a, statement:'1099-B' }]);
    assert.deepEqual(mixed.map(reportingBox), ['A','B']);
    assert.throws(() => reconcileSales([a], [form,form]), /split sale/);
  });
  it('deduplicates whole split reports across files and rejects conflicts', () => {
    const csv = ['sale_txn_id,digital_asset,units_sold,date_acquired,date_sold,holding_period,basis_reported_to_irs,net_proceeds_box_1f,cost_basis_box_1g',
      'batch,COIN,0.4,2025-01-02,2025-07-01,SHORT_TERM,NO,12.50,0.00',
      'batch,COIN,0.4,2025-01-02,2025-07-01,SHORT_TERM,NO,12.50,0.00'].join('\n');
    const parsed = parseActivityCsv({ text:csv, filename:'sample.csv', accountId:'broker', ira:false });
    const saved = newActivityRows(start, parsed);
    assert.equal(saved.lots.length, 2);
    const ws = { ...start, individual:{ ...start.individual, forms1099B: saved.lots } };
    assert.deepEqual(newActivityRows(ws, parsed).lots, []);
    assert.throws(() => newActivityRows(ws, { ...parsed, lots: parsed.lots.slice(1) }), /different statement/);
    const trade = activity('id','2025-01-01','BUY',-100);
    const books = { ...ws, activity:[trade] };
    assert.deepEqual(newActivityRows(books, { ...parsed, activity:[{ ...trade, sourceFile:'b.csv' }] }).activity, []);
    assert.throws(() => newActivityRows(books, { ...parsed, activity:[{ ...trade, proceedsCents:-1 }] }), /changed/);
  });
  it('carries deferred basis on the January purchase exactly once, excluding retirement income', () => {
    const ws = addOpeningLot(start, { accountId:'A', symbol:'XYZ', quantity:'1', cost:'6000', dateAcquired:'2025-09-01' });
    const current = addInvestmentIncome({ ...ws, activity:[
      activity('s','2025-12-24','SELL',400000), activity('b','2026-01-03','BUY',-410000),
      activity('s2','2026-07-10','SELL',650000), activity('i','2025-02-01','INTEREST_CREDIT',210),
      activity('d','2025-04-01','CASH_DIVIDEND',425), { ...activity('i2','2025-05-01','INTEREST',900), ira:true },
    ] }, { section1256:'-5000', stakingFmv:'15.30' });
    const result = columns(current);
    assert.equal(result.get('f8949:I-2g'), 200000);
    assert.equal(result.get('f8949:I-2h'), 0);
    assert.equal(result.get('schD:16'), -500000);
    assert.equal(result.get('1040:2b'), 210);
    assert.equal(result.get('1040:3b'), 425);
    assert.equal(result.get('1040:8'), 1530);
    const next = rollForwardWorkspace(current);
    assert.equal(next.lots.length, 0);
    assert.equal(next.individual.longTermCapitalLossCarryforwardCents, 200000);
    assert.equal(columns(next).get('f8949:I-2h'), 40000);
    assert.equal(columns(next).get('schD:16'), -160000);
    assert.throws(() => rollForwardWorkspace(next), /not available/);
  });
  it('reopens both years without changing the saved facts or accepting an arbitrary path', () => {
    const dir = mkdtempSync(join(tmpdir(),'saved-returns-'));
    try {
      const later = changeReturnYear(dir, start, rollForwardWorkspace(start));
      const edited = addInvestmentIncome(later, {section1256:'7.25'});
      saveReturnWorkspace(dir, edited);
      const original = openSavedYear(dir, loadReturnWorkspace(dir)!, 2025);
      assert.equal(original.individual.form6781, undefined);
      assert.equal(openSavedYear(dir, original, 2026).individual.form6781?.section1256GainLossCents, 725);
      assert.throws(() => openSavedYear(dir, start, 2024), /no saved/);
      assert.throws(() => openSavedYear(dir, { ...start, savedYears:[{taxYear:2024,snapshotId:'../other'}] }, 2024), /reference/);
    } finally {
      rmSync(dir, { recursive:true, force:true });
    }
  });
  it('keeps valid browser bindings when review scripts are composed', () => {
    assert.doesNotThrow(() => new Script(renderClientScript([])));
  });
});
