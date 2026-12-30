/** Synthetic Schedule C/E workpapers, independent of taxpayer files and installed-app checks. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { formatCentsAsDollars } from '../src/core/dollars-parse.ts';
import {
  addAsset, emptyReturnWorkspace, individualSummary, rollForwardWorkspace, saveRentalDraws, saveSupportAmounts,
  upsertScheduleC, upsertScheduleEProperty,
} from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { RENTAL_CLIENT } from '../src/ui/rental-client.ts';

const start = emptyReturnWorkspace('1040', 2025);
const shop = {
  businessName: 'Print shop', grossReceipts: '1000', returnsAndAllowances: '50', meals: '20', gifts: '10',
  interest: '5', rent: '15', operatingExpenses: '100', estimatedPayments: '100', nondeductible: '45', draws: '75',
};
const north = {
  propertyAddress: 'North', rents: '2000', mortgageInterest: '1000', taxesInsurance: '500', expenses: '400',
  directExpenses: '200', rentalDays: '180', personalDays: '10', passive: true, activeParticipation: false, draws: '50',
};
const south = { propertyAddress: 'South', rents: '500', expenses: '300', passive: true };
const machine = { description: 'Machine', placedInService: '2025-02-15', cost: '5000', recoveryYears: '5', electOutOfBonus: true };
function rentals() {
  const first = upsertScheduleEProperty(start, north);
  const both = upsertScheduleEProperty(first, south);
  const linked = addAsset(both, { ...machine, activity: 'schedule-e', propertyId: north.propertyAddress });
  return saveSupportAmounts(linked, { magi: '200000', suspendedPal: '0' });
}
function amounts(ws: ReturnWorkspace) {
  return new Map(buildLiveGovernmentFormWorkstation(ws).boxes.map(b => [b.boxId, b.columns.finalCents]));
}

class Control {
  value = '';
  checked = false;
  innerHTML = '';
  textContent = '';
  dataset: Record<string, string> = {};
  options: string[] = [];
  onchange?: () => void;
  replaceChildren(option: { value: string }) { this.options = [option.value]; }
  add(option: { value: string }) { this.options.push(option.value); }
}

function controls() {
  const html = renderIrsBusinessAndInvestmentHtml();
  const elements = new Map([...html.matchAll(/id="(rw-[^"]+)"/g)].map(m => [m[1]!, new Control()]));
  const get = (id: string) => elements.get(id)!;
  const context = {
    document: { getElementById: get },
    Option: class {
      value: string;
      constructor(_name: string, value: string) { this.value = value; }
    },
    esc: (value: string) => value.replaceAll('<', '&lt;'),
    gfMoney: (n: number) => '$' + formatCentsAsDollars(n),
    rwError: (id: string, text: string) => { get(id).textContent = text; },
  };
  function paint(ws: ReturnWorkspace, switched: boolean, draft = false) {
    const script = new Script(RENTAL_CLIENT + '\nif (switched) rwLoadIndividualPapers(ws); rwPaintIndividualSummary(ws);');
    script.runInNewContext({ ...context, switched, ws: { ...ws, individualSummary: draft ? undefined : individualSummary(ws) } });
  }
  return { get, paint };
}

describe('individual expense workpapers', () => {
  it('separates a portfolio statement from property allocations, including unknown and explicit zero', () => {
    const ws = rentals();
    const withTotal = saveRentalDraws(ws, {total:'$90.16'});
    assert.deepEqual(individualSummary(withTotal)?.rentalDraws, { total:9016, assigned:5000, unassigned:4016 });
    assert.deepEqual(amounts(withTotal), amounts(ws));
    const { get, paint } = controls();
    paint(withTotal, true);
    assert.equal(get('rw-e-total').value, '90.16');
    const summary = () => get('rw-e-summary').innerHTML;
    assert.match(summary(), /Unassigned to a property.*\$40\.16/);
    assert.match(summary(), /South.*Owner draws and personal charges<\/span><strong>Not entered/);
    const southZero = upsertScheduleEProperty(withTotal, { ...south, draws:'0' });
    paint(southZero, true);
    assert.match(summary(), /South.*Owner draws and personal charges<\/span><strong>\$0\.00/);
    paint(saveRentalDraws(southZero, {total:'41'}), true);
    assert.match(summary(), /Difference to review.*\$-9\.00/);
    paint(saveRentalDraws(withTotal, {total:''}), true);
    assert.match(summary(), /Statement total<\/span><strong>Not entered/);
    const next = rollForwardWorkspace(withTotal);
    paint(next, true);
    assert.equal(get('rw-e-total').value, '');
    assert.deepEqual(individualSummary(next)?.rentalDraws, {total:undefined, assigned:0, unassigned:undefined});
  });

  it('rejects malformed draw amounts without modifying a previous statement', () => {
    const ws = saveRentalDraws(rentals(), {total:'250'});
    for (const total of [null, undefined, false, {}, '$', '-', '5.123', '2,00', '8'.repeat(400)]) {
      assert.throws(() => saveRentalDraws(ws, {total}));
      if (total !== undefined) assert.throws(() => upsertScheduleEProperty(ws, {...north, draws:total}));
    }
    assert.equal(ws.individual.rentalDrawsTotalCents, 25000);
    assert.throws(() => saveRentalDraws(emptyReturnWorkspace('1065', 2025), {total:'1'}));
  });

  it('keeps all cash categories, excludes draws, estimates and register-only assets from expense', () => {
    const entered = upsertScheduleC(start, shop);
    const ws = addAsset(entered, { ...machine, deferDepreciation: true });
    const lines = amounts(ws);
    assert.equal(lines.get('schC:13'), 0);
    assert.equal(lines.get('schC:24b'), 2000);
    assert.equal(lines.get('schC:28'), 15000);
    assert.equal(lines.get('schC:31'), 80000);
    assert.equal(lines.get('1040:26'), 10000);
    const info = individualSummary(ws)!;
    assert.equal(info.beforeDepreciationCents, 80000);
    assert.equal(info.register.costCents, 500000);
    assert.equal(info.register.deductionCents, 0);
    const next = rollForwardWorkspace(ws);
    assert.deepEqual(next.individual.scheduleC, [{ businessName: 'Print shop', principalBusinessCode: '999999', grossReceiptsCents: 0, operatingExpensesCents: 0 }]);
    assert.equal(next.individual.estimatedTaxPaymentsCents, 0);
    assert.equal(individualSummary(next)?.register.costCents, 500000);
    assert.equal(individualSummary(emptyReturnWorkspace('1065', 2025)), undefined);
  });

  it('ties each rent, shared cost, direct expense and allocated deduction to its pre-limit amount', () => {
    const ws = rentals();
    const info = individualSummary(ws)!;
    const p = info.properties[0]!;
    assert.equal(p.rentsCents, 200000);
    assert.equal(p.cashDeductionCents, 200000);
    assert.equal(p.cash?.personalUseCents, 10000);
    assert.equal(p.depreciationCents, 94737);
    assert.equal(p.netCents, -94737);
    assert.equal(info.properties[1]?.netCents, 20000);
    assert.deepEqual(info.cashTotals, {
      mortgageInterestCents: 94737, taxesInsuranceCents: 47368, otherCents: 87895, personalUseCents: 10000, drawsCents: 5000,
    });
    const lines = amounts(ws);
    assert.equal(lines.get('schE:18'), 94737);
    assert.equal(lines.get('schE:21'), -74737);
    assert.equal(lines.get('schE:26'), 0);
    assert.equal(lines.get('f4562:22'), 94737);
    const next = rollForwardWorkspace(ws);
    assert.equal(next.individual.passiveActivityLossCarryforwardCents, 74737);
    assert.equal(next.individual.scheduleEProperties[0]?.cashExpenses, undefined);
    const withMagi = saveSupportAmounts(next, { magi: '200000', suspendedPal: '' });
    assert.equal(withMagi.individual.form8582?.priorYearSuspendedLossCents, 74737);
  });

  it('preserves property order and linked assets on correction, rejects collisions and duplicate depreciation', () => {
    const ws = rentals();
    const edit = { ...north, originalAddress: 'North', propertyAddress: 'East', passive: false };
    const changed = upsertScheduleEProperty(ws, edit);
    assert.deepEqual(changed.individual.scheduleEProperties.map(p => p.propertyAddress), ['East', 'South']);
    assert.equal(changed.assets[0]?.propertyId, 'East');
    assert.equal(individualSummary(changed)?.properties[0]?.netCents, -94737);
    assert.throws(() => upsertScheduleEProperty(ws, { ...edit, propertyAddress: 'South' }), /already in use/);
    assert.throws(() => upsertScheduleEProperty(ws, { ...edit, originalAddress: 'Unknown' }), /again/);
    assert.throws(() => upsertScheduleEProperty(ws, { ...edit, propertyAddress: ' ' }), /address/);
    assert.throws(() => upsertScheduleEProperty(ws, { ...edit, depreciation: '1' }), /depreciation/);
    assert.throws(() => upsertScheduleEProperty(ws, { ...north, originalAddress: '' }), /already in use/);
  });

  it('keeps the carried loss on whitespace, preserves omitted MAGI and rejects a signed prior loss', () => {
    const ws = saveSupportAmounts(rentals(), { suspendedPal: '320' });
    assert.equal(ws.individual.form8582?.magiCents, 20000000);
    const changed = saveSupportAmounts(ws, { suspendedPal: ' ', magi: '' });
    assert.equal(changed.individual.form8582?.priorYearSuspendedLossCents, 32000);
    assert.equal(changed.individual.form8582?.magiCents, undefined);
    assert.throws(() => saveSupportAmounts(changed, { suspendedPal: '-3' }), /positive amount/);
    assert.equal(saveSupportAmounts(changed, { suspendedPal: '0' }).individual.passiveActivityLossCarryforwardCents, 0);
  });

  it('labels older combined costs instead of inventing a category allocation', () => {
    const ws = upsertScheduleC(rentals(), shop);
    const legacy = { ...ws, individual: { ...ws.individual,
      scheduleC: ws.individual.scheduleC.map(b => ({ ...b, expenseDetail: undefined })),
      scheduleEProperties: ws.individual.scheduleEProperties.map(p => ({ ...p, cashExpenses: undefined })),
    } };
    const { get, paint } = controls();
    paint(legacy, true);
    assert.equal(get('rw-c-exp').value, '150.00');
    assert.match(get('rw-c-summary').innerHTML, /Only a total/);
    assert.equal(individualSummary(legacy)?.cashTotals, undefined);
    const picker = get('rw-e-edit');
    picker.value = 'North';
    picker.onchange!();
    assert.match(get('rw-e-note').textContent, /deductible total/);
    assert.equal(get('rw-e-direct').value, '2000.00');
    assert.equal(get('rw-e-mort').value, '');
    picker.value = '';
    picker.onchange!();
    assert.equal(get('rw-e-direct').value, '');
  });

  it('handles penny rounding without assigning manual depreciation to personal cash expenses', () => {
    const ws = upsertScheduleEProperty(start, {
      ...north, mortgageInterest: '0.01', taxesInsurance: '0.01', expenses: '0.01', directExpenses: '1.00',
      depreciation: '0.03', rentalDays: '10', personalDays: '10',
    });
    const p = individualSummary(ws)!.properties[0]!;
    assert.equal(p.cashDeductionCents, 102);
    assert.equal(p.cash?.personalUseCents, 1);
    assert.equal(p.depreciationCents, 2);
    assert.equal(amounts(ws).get('schE:20'), 104);
    assert.equal(amounts(ws).get('schE:18'), 2);
    assert.throws(() => upsertScheduleC(start, { ...shop, meals: '90071992547409.91' }), /safe integer/);
  });

  it('restores saved controls, respects typing on refresh and replaces stale zero with the next year carry', () => {
    const ws = upsertScheduleC(rentals(), shop);
    const { get, paint } = controls();
    paint(ws, true);
    assert.equal(get('rw-c-rent').value, '15.00');
    assert.equal(get('rw-c-gifts').value, '10.00');
    assert.equal(get('rw-c-nondeductible').value, '45.00');
    assert.equal(get('rw-c-draws').value, '75.00');
    assert.equal(get('rw-c-est').value, '100.00');
    assert.equal(get('rw-pal').value, '0.00');
    assert.equal(get('rw-magi').value, '200000.00');
    assert.match(get('rw-c-summary').innerHTML, /\$800\.00/);
    assert.match(get('rw-e-summary').innerHTML, /\$947\.37/);
    assert.match(get('rw-asset-summary').innerHTML, /\$5000\.00/);
    const picker = get('rw-e-edit');
    assert.deepEqual(picker.options, ['', 'North', 'South']);
    picker.value = 'North';
    picker.onchange!();
    assert.equal(get('rw-e-mort').value, '1000.00');
    assert.equal(get('rw-e-direct').value, '200.00');
    assert.equal(get('rw-e-days').value, '180');
    assert.equal(get('rw-e-personal').value, '10');
    get('rw-e-direct').value = '123';
    paint(ws, false);
    assert.equal(get('rw-e-direct').value, '123');
    paint(rollForwardWorkspace(ws), true);
    assert.equal(get('rw-pal').value, '747.37');
    assert.equal(get('rw-magi').value, '');
    assert.equal(get('rw-e-direct').value, '');
    assert.equal(get('rw-c-rent').value, '');
    paint(ws, true, true);
    assert.equal(get('rw-e-summary').innerHTML, '');
    assert.equal(get('rw-asset-summary').innerHTML, '');
    assert.equal(get('rw-c-summary').innerHTML, '');
  });
});
