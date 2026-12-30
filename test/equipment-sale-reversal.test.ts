/** Audited sale correction on a legacy real-property draft and ordinary equipment sales. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import {
  addAsset, addDisposition, emptyReturnWorkspace, reverseDisposition,
  rollForwardWorkspace, saveSection1231,
} from '../src/return-workspace/actions.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { buildLiveGovernmentFormWorkstation as build } from '../src/return-workspace/live-workstation.ts';
import { ASSET_CLIENT } from '../src/ui/asset-client.ts';
import { formatCentsAsDollars } from '../src/core/dollars-parse.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const press = { description: 'Press', dateSold: '2026-04-07', acquisitionDate: '2025-12-01', proceeds: '120', cost: '100', accumulated: '5' };
const sale = {
  assetId: 'asset-1', dispositionId: 'disp-1', description: 'Warehouse', dateSold: '2026-06-01',
  costCents: 5000000, accumulatedDepreciationCents: 150000, proceedsCents: 4000000,
};
const reversal = { confirmed: true, editDisposition: sale.dispositionId, expectedSale: sale };

function priorReturn() {
  const start = emptyReturnWorkspace('1040', 2025);
  const warehouse = addAsset(start, { description: 'Warehouse', cost: '50000', placedInService: '2025-01-01', recoveryYears: '39' });
  const losses = ['0', '0', '300', '', '50'].map((amount, i) => ({ year: 2020 + i, amount }));
  return saveSection1231(warehouse, { losses });
}

function legacy(ws: ReturnWorkspace): ReturnWorkspace {
  return {
    ...ws, assets: ws.assets.map(row => ({ ...row, dateSold: sale.dateSold, disposed: true })),
    dispositions: [sale, ...ws.dispositions],
  };
}

describe('Reversing an erroneous sale', () => {
  const next = rollForwardWorkspace(priorReturn());
  const draft = legacy(next);
  it('keeps the unsupported sale visible and the return in draft until an explicit correction', () => {
    const start = computeReturnWorkspace(draft);
    assert.equal(start.result, null);
    assert.match(start.tieOut.checks[0]?.detail ?? '', /1250/);
    assert.deepEqual(build(draft).boxes, []);
    assert.throws(() => reverseDisposition(draft, { ...reversal, confirmed: 'true' }), /Confirm/);
    assert.throws(() => reverseDisposition(draft, { ...reversal, confirmed: false }), /Confirm/);
    assert.throws(() => reverseDisposition(draft, { confirmed: true }), /selected sale/);
    assert.deepEqual(draft.dispositions, [sale]);
    assert.equal(draft.assets[0]?.disposed, true);
  });

  it('restores a carried asset and deductions while preserving annual loss evidence and a complete audit entry', () => {
    const fixed = reverseDisposition(draft, reversal);
    assert.deepEqual(fixed.assets, next.assets);
    assert.deepEqual(fixed.dispositions, []);
    assert.deepEqual(fixed.individual.section1231Losses, next.individual.section1231Losses);
    assert.deepEqual(fixed.investmentOpening, next.investmentOpening);
    assert.deepEqual(computeReturnWorkspace(fixed).result, computeReturnWorkspace(next).result);
    const reopened = JSON.parse(JSON.stringify(fixed)) as ReturnWorkspace;
    assert.equal(reopened.audit.at(-1)?.action, 'reverse-disposition');
    assert.deepEqual(reopened.audit.at(-1)?.reversedDisposition, sale);
    assert.throws(() => reverseDisposition(reopened, reversal), /selected sale/);
    const other = addDisposition(reopened, press);
    assert.notEqual(other.dispositions[0]?.dispositionId, sale.dispositionId);
    assert.throws(() => addDisposition(other, { assetId: sale.assetId, dateSold: sale.dateSold, proceeds: '40000' }), /1250/);
  });

  it('refuses a stale snapshot and ambiguous register links', () => {
    const changed = { ...sale, proceedsCents: 200 };
    assert.throws(() => reverseDisposition(draft, { ...reversal, expectedSale: changed }), /changed/);
    assert.throws(() => reverseDisposition({ ...draft, assets: [] }, reversal), /register/);
    assert.throws(() => reverseDisposition({ ...draft, dispositions: [sale, sale] }, reversal), /ambiguous/);
    const other = { ...sale, dispositionId: 'disp-2' };
    assert.throws(() => reverseDisposition({ ...draft, dispositions: [sale, other] }, reversal), /register/);
    const assets = draft.assets.map(row => ({ ...row, dateSold: '2026-04-03' }));
    assert.throws(() => reverseDisposition({ ...draft, assets }, reversal), /register/);
    const older = draft.assets.map(row => ({ ...row, dateSold: undefined }));
    assert.deepEqual(reverseDisposition({ ...draft, assets: older }, reversal).assets, next.assets);
  });

  it('leaves unrelated sales recorded and does not clear an actual real-property review', () => {
    const withPress = addDisposition(draft, press);
    const expectedSale = withPress.dispositions[1];
    assert.ok(expectedSale);
    const onlyReal = reverseDisposition(withPress, { confirmed: true, editDisposition: expectedSale.dispositionId, expectedSale });
    assert.deepEqual(onlyReal.dispositions, [sale]);
    assert.equal(computeReturnWorkspace(onlyReal).result, null);
    const onlyPress = reverseDisposition(withPress, reversal);
    assert.deepEqual(onlyPress.dispositions, [expectedSale]);
    assert.equal(build(onlyPress).boxes.find(row => row.boxId === 'sch1:4')?.columns.finalCents, 2500);
  });
});

function handlers() {
  let confirmed = false;
  const posts: unknown[] = [];
  const callbacks = new Map<string, () => void>();
  const fields = new Map<string, { savedSale?: typeof sale; value?: string; lossYear?: number }>();
  fields.set('rw-reverse-disp', { savedSale: sale });
  fields.set('rw-1231', {});
  for (let index = 0; index < 5; index++) {
    fields.set('rw-1231-' + String(index), {});
    fields.set('rw-1231-' + String(index) + '-label', {});
  }
  const context = {
    document: { getElementById: (id: string) => fields.get(id) },
    rwBind: (id: string, callback: () => void) => callbacks.set(id, callback),
    rwError() {}, rwContractDollars: formatCentsAsDollars, rwVal: () => sale.dispositionId,
    window: { confirm: () => confirmed }, gfMoney: formatCentsAsDollars,
    collect: (body: unknown) => posts.push(body),
  };
  const script = new Script(ASSET_CLIENT + '\nrwPostRegister = collect; rwBindAssets(); rwPaintLossHistory;');
  const paint = script.runInNewContext(context) as (ws: ReturnWorkspace) => void;
  return { posts, fields, paint, callbacks, confirm: () => { confirmed = true; } };
}

it('sends no reversal on cancellation and uses the selected original when confirmation is given', () => {
  const client = handlers();
  const click = client.callbacks.get('rw-reverse-disp');
  assert.ok(click);
  click();
  assert.equal(client.posts.length, 0);
  client.confirm();
  click();
  assert.deepEqual(JSON.parse(JSON.stringify(client.posts)), [{ ...reversal, action: 'reverse-disposition' }]);
});

it('repaints the five documented dollar years, including blank and zero, on return changes', () => {
  const client = handlers();
  const ws = priorReturn();
  client.paint(ws);
  const read = (n: number) => client.fields.get('rw-1231-' + String(n))?.value;
  assert.deepEqual([0, 1, 2, 3, 4].map(read), ['0.00', '0.00', '300.00', '', '50.00']);
  client.paint(rollForwardWorkspace(ws));
  assert.deepEqual([0, 1, 2, 3, 4].map(read), ['0.00', '300.00', '', '50.00', '0.00']);
  const click = client.callbacks.get('rw-save-1231');
  assert.ok(click);
  click();
  assert.match(JSON.stringify(client.posts), /"year":2022,"amount":"300.00"/);
  client.paint(emptyReturnWorkspace('1065', 2026));
  assert.deepEqual([0, 1, 2, 3, 4].map(read), ['', '', '', '', '']);
});
