/** Synthetic property losses and reviewed corrections over consecutive filing years. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import type { Form1040Result } from '../src/federal/types.ts';
import {
  emptyReturnWorkspace, rollForwardWorkspace, saveSupportAmounts, upsertScheduleEProperty,
} from '../src/return-workspace/actions.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { openingBaseline } from '../src/return-workspace/opening-baseline.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { RENTAL_CLIENT } from '../src/ui/rental-client.ts';

const fresh = emptyReturnWorkspace('1040', 2025);
const loss = { propertyAddress: 'Blue', passive: true, activeParticipation: false, rents: '10', expenses: '110' };
const source = saveSupportAmounts(upsertScheduleEProperty(fresh, loss), { magi: '250000' });
const next = rollForwardWorkspace(source);
const former = { ...loss, originalAddress: 'Blue', propertyAddress: 'Indigo', passive: false, rents: '40', expenses: '0', participationReviewed: true };
const annual = upsertScheduleEProperty(next, former);
function result(ws: ReturnWorkspace) {
  const data = computeReturnWorkspace(ws);
  assert.ok(data.result, data.tieOut.checks[0]?.detail);
  return data.result as Form1040Result;
}
function amounts(ws: ReturnWorkspace) {
  return new Map(buildLiveGovernmentFormWorkstation(ws).boxes.filter(b => !b.unsupported).map(b => [b.boxId, b.columns.finalCents]));
}
function persist(ws: ReturnWorkspace): ReturnWorkspace {
  return JSON.parse(JSON.stringify(ws)) as ReturnWorkspace;
}
function updatePrior(ws: ReturnWorkspace, otherAmount: unknown, total: string) {
  return saveSupportAmounts(ws, {
    suspendedPal: total,
    priorActiveRentals: [{ propertyAddress: 'Blue', amount: '', otherAmount }],
  });
}

describe('property-level suspended rental loss continuity', () => {
  it('releases only own income before Part V, independently of address changes, and warns until annual review', () => {
    const review = (ws: ReturnWorkspace) => computeReturnWorkspace(ws).tieOut.checks.find(c => c.checkId === 'rental-participation');
    assert.equal(review(persist(next))?.passed, false);
    assert.equal(review(upsertScheduleEProperty(next, { ...former, participationReviewed: 'true' }))?.passed, false);
    assert.equal(review(annual), undefined);
    const property = annual.individual.scheduleEProperties[0]!;
    assert.equal(property.priorOtherRentalLossCents, 10000);
    assert.equal(property.rentalId, source.individual.scheduleEProperties[0]?.rentalId);
    const lines = amounts(persist(annual));
    assert.equal(lines.get('schE:26'), 0);
    assert.equal(lines.get('f8582:2a'), 0);
    assert.equal(lines.get('f8582:2c'), -6000);
    assert.equal(lines.get('f8582:3'), -6000);
    assert.equal(result(annual).form8582DisallowedLossCents, 6000);
    assert.equal(result(annual).form8582?.rentalAllocations[0]?.formerReleaseCents, 4000);
    const extra = { ...loss, propertyAddress: 'Yellow', rents: '80', expenses: '0' };
    const other = upsertScheduleEProperty(annual, { ...extra, passive: false });
    assert.equal(result(other).scheduleENetIncomeCents, 8000);
    assert.equal(result(other).form8582DisallowedLossCents, 6000);
    const passive = upsertScheduleEProperty(other, extra);
    assert.equal(result(passive).scheduleENetIncomeCents, 2000);
    assert.equal(result(passive).form8582DisallowedLossCents, 0);
    const tie = computeReturnWorkspace(passive).tieOut.rows.find(r => r.section === 'Schedule E');
    assert.equal(tie?.line, '41');
    assert.equal(tie?.amountCents, amounts(passive).get('schE:41'));
  });

  it('does not release rental losses against a new nonpassive loss or use excess own income twice', () => {
    const more = upsertScheduleEProperty(next, { ...former, rents: '140' });
    assert.equal(result(more).scheduleENetIncomeCents, 4000);
    assert.equal(result(more).form8582DisallowedLossCents, 0);
    const less = upsertScheduleEProperty(next, { ...former, expenses: '50' });
    assert.equal(result(less).scheduleENetIncomeCents, -1000);
    assert.equal(result(less).form8582DisallowedLossCents, 10000);
  });

  it('preserves loss-year origin across two rolls, separates Part IV and Part V and conserves every cent', () => {
    const previous = upsertScheduleEProperty(emptyReturnWorkspace('1040', 2024), { ...loss, activeParticipation: true });
    const first = rollForwardWorkspace(saveSupportAmounts(previous, { magi: '200000' }));
    const combined = upsertScheduleEProperty(first, { ...loss, rents: '0', expenses: '40' });
    const income = upsertScheduleEProperty(combined, { ...loss, propertyAddress: 'Second', rents: '35', expenses: '0' });
    const rolled = rollForwardWorkspace(persist(income));
    const property = rolled.individual.scheduleEProperties[0]!;
    assert.equal(property.priorActiveRentalLossCents, 7500);
    assert.equal(property.priorOtherRentalLossCents, 3000);
    assert.equal(rolled.individual.passiveActivityLossCarryforwardCents, 10500);
    const resumed = upsertScheduleEProperty(rolled, { ...loss, activeParticipation: true, expenses: '10' });
    const lines = amounts(resumed);
    assert.equal(lines.get('f8582:1c'), -7500);
    assert.equal(lines.get('f8582:2c'), -3000);
    assert.equal(lines.get('f8582:9'), 7500);
    assert.equal(lines.get('schE:26'), -7500);
    assert.equal(result(resumed).form8582DisallowedLossCents, 3000);
  });

  it('does not erase balances on blank or omitted fields and rejects stale, invalid and overallocated edits', () => {
    for (const value of [' ', undefined]) {
      assert.equal(updatePrior(next, value, '').individual.scheduleEProperties[0]?.priorOtherRentalLossCents, 10000);
    }
    assert.equal(updatePrior(next, '0', '0').individual.scheduleEProperties[0]?.priorOtherRentalLossCents, undefined);
    for (const value of ['-1', '101', null, {}, false]) assert.throws(() => updatePrior(next, value, '100'));
    assert.throws(() => saveSupportAmounts(next, { suspendedPal: null }), /clear/);
    const entry = { propertyAddress: 'Blue', amount: '0', otherAmount: '0', rentalId: 'wrong' };
    assert.throws(() => saveSupportAmounts(next, { priorActiveRentals: [entry] }), /link/);
    assert.throws(() => upsertScheduleEProperty(next, { ...former, rentalId: 'wrong' }), /again/);
    const unassigned = updatePrior(next, '0', '100');
    assert.equal(computeReturnWorkspace(unassigned).tieOut.checks.find(c => c.checkId === 'rental-opening')?.passed, false);
    const prop = next.individual.scheduleEProperties[0]!;
    const duplicate = { ...prop, propertyAddress: 'Another' };
    const invalid = { ...next, individual: { ...next.individual, scheduleEProperties: [prop, duplicate] } };
    assert.equal(computeReturnWorkspace(invalid).result, null);
    assert.throws(() => rollForwardWorkspace({ ...source, individual: invalid.individual }), /incomplete/);
  });

  it('checks actual calendar days, keeps annual evidence local to its year and never infers classification', () => {
    for (const bad of ['366', '7.5', '-1', '1e2', {}, false]) {
      assert.throws(() => upsertScheduleEProperty(fresh, { ...loss, rentalDays: bad }), /day/);
    }
    assert.throws(() => upsertScheduleEProperty(next, { ...former, rentalDays: '365', personalDays: '1' }), /day/);
    assert.throws(() => upsertScheduleEProperty(fresh, { ...loss, rentalDays: '7', stayCount: '8' }), /stays/);
    const prior = upsertScheduleEProperty(emptyReturnWorkspace('1040', 2024), {
      ...loss, rentalDays: '366', stayCount: '160', participationEvidence: 'Service log',
    });
    const p = prior.individual.scheduleEProperties[0]!;
    assert.deepEqual([p.passiveActivity, p.stayCount, p.participationEvidence], [true, 160, 'Service log']);
    const rolled = rollForwardWorkspace(persist(prior)).individual.scheduleEProperties[0]!;
    assert.deepEqual([rolled.stayCount, rolled.participationEvidence, rolled.participationReviewPending], [undefined, undefined, true]);
  });

  it('reconciles cent rounding for a large mixed portfolio identically after reopening', () => {
    const scheduleEProperties = Array.from({ length: 2048 }, (_, index) => ({
      propertyAddress: 'Unit ' + String(index + 1), passiveActivity: true, activeParticipation: index % 2 === 0,
      rentsReceivedCents: index % 4 === 0 ? 3 : 0, expensesCents: 1,
    }));
    const many = { ...source, individual: { ...source.individual, scheduleEProperties } };
    const calculated = result(many).form8582!;
    assert.equal(calculated.disallowedPassiveLossCents, 512);
    const rows = calculated.rentalCarryovers;
    assert.equal(rows.reduce((sum, row) => sum + row.activeLossCents + row.otherLossCents, 0), 512);
    assert.equal(new Set(rows.map(row => row.rentalId)).size, rows.length);
    assert.deepEqual(result(persist(many)).form8582?.rentalCarryovers, rows);
    const carried = rollForwardWorkspace(many).individual.scheduleEProperties;
    const amounts = carried.map(p => (p.priorActiveRentalLossCents ?? 0) + (p.priorOtherRentalLossCents ?? 0));
    assert.equal(amounts.reduce((a, b) => a + b, 0), 512);
  });
});

describe('prior property corrections', () => {
  const correction = upsertScheduleEProperty(source, { ...loss, expenses: '130' });
  it('reviews the new loss by key after a rename and retains this year’s participation and rents', () => {
    const later = upsertScheduleEProperty(annual, { ...loss, propertyAddress: 'Another' });
    const saved = JSON.stringify(later);
    const preview = previewOpeningRefresh(correction, later);
    assert.equal(preview.status, 'review', preview.message);
    assert.match(preview.changes.join(' '), /Indigo.*100.00 to .*120.00/);
    assert.equal(JSON.stringify(later), saved);
    const updated = applyOpeningRefresh(persist(correction), persist(later), preview.token!);
    const [first, second] = persist(updated).individual.scheduleEProperties;
    const expected = persist(later).individual.scheduleEProperties;
    assert.deepEqual(first, { ...expected[0], priorOtherRentalLossCents: 12000 });
    assert.deepEqual(second, expected[1]);
    assert.equal(updated.individual.passiveActivityLossCarryforwardCents, 12000);
    assert.equal(result(updated).form8582DisallowedLossCents, 18000);
    assert.equal(previewOpeningRefresh(correction, updated).status, 'current');
    assert.throws(() => applyOpeningRefresh(correction, updated, preview.token!), /changed/);
  });

  it('blocks independently adjusted prior amounts, missing properties and changes to unrelated opening fields', () => {
    const deleted = { ...next, individual: { ...next.individual, scheduleEProperties: [] } };
    for (const conflicting of [updatePrior(next, '90', '90'), deleted, updatePrior(next, '80', '100')]) {
      assert.equal(previewOpeningRefresh(correction, conflicting).status, 'blocked');
    }
    const other = { ...correction, individual: { ...correction.individual, filingStatus: 'hoh' as const } };
    assert.equal(previewOpeningRefresh(other, next).status, 'blocked');
  });

  it('requires a matching legacy opening before linking a previously unassigned loss', () => {
    const legacyRow = { propertyAddress: 'Blue', rentsReceivedCents: 0, expensesCents: 0, passiveActivity: true, activeParticipation: false };
    const old = { ...next, individual: { ...next.individual, scheduleEProperties: [legacyRow] } };
    const saved = persist({ ...old, investmentOpening: openingBaseline(old) });
    const preview = previewOpeningRefresh(source, saved);
    assert.equal(preview.status, 'review', preview.message);
    const repaired = applyOpeningRefresh(source, saved, preview.token!);
    assert.equal(repaired.individual.scheduleEProperties[0]?.priorOtherRentalLossCents, 10000);
    assert.equal(repaired.individual.scheduleEProperties[0]?.participationReviewPending, true);
    assert.equal(previewOpeningRefresh(correction, saved).status, 'blocked');
    assert.equal(previewOpeningRefresh(source, upsertScheduleEProperty(saved, former)).status, 'blocked');
  });

  it('renders Part V, prior use and Part VII from the same saved data without HTML injection', () => {
    const saved = upsertScheduleEProperty(next, { ...former, propertyAddress: '<Blue>' });
    const element = { innerHTML: '' };
    const script = new Script(RENTAL_CLIENT + '\nrwRentalAllocations(tie);');
    script.runInNewContext({
      tie: computeReturnWorkspace(saved).tieOut, document: { getElementById: () => element },
      esc: (s: string) => s.replaceAll('<', '&lt;'), gfMoney: (n: number) => '$' + (n / 100).toFixed(2),
    });
    assert.match(element.innerHTML, /&lt;Blue>.*Part V.*40\.00.*Part VII.*60\.00/);
    assert.doesNotMatch(element.innerHTML, /<Blue>/);
  });

  it('round-trips both prior-loss fields and rejects a stale assignment after the amounts change', () => {
    const script = new Script(RENTAL_CLIENT + '\nrwPassiveRows(ws, true); rwPassiveInput();');
    const fields = [{ value: '35.70' }, { value: '64.30' }];
    const controls = new Map(['rentals', 'apart', 'k1', 'review'].map(name => [
      'rw-pal-' + name, { dataset: {}, innerHTML: '', querySelectorAll: () => fields },
    ]));
    const entry = script.runInNewContext({
      ws: next, document: { getElementById: (id: string) => controls.get(id) },
      esc: String, gfMoney: (n: number) => '$' + (n / 100).toFixed(2),
      rwChecked: () => false, rwVal: (id: string) => id === 'rw-pal' ? '100' : '',
    }) as Parameters<typeof saveSupportAmounts>[1];
    const revised = saveSupportAmounts(next, entry);
    const row = revised.individual.scheduleEProperties[0]!;
    assert.deepEqual([row.priorActiveRentalLossCents, row.priorOtherRentalLossCents], [3570, 6430]);
    assert.throws(() => saveSupportAmounts(revised, entry), /prior amounts changed/);
    assert.match(controls.get('rw-pal-rentals')!.innerHTML, /Other prior loss.*100\.00/);
  });

  it('reopens the saved classification and evidence and disables an incompatible allowance selection', () => {
    const fields = new Map<string, { value?: string; checked?: boolean; hidden?: boolean; disabled?: boolean; onchange?: () => void }>();
    function control(id: string) {
      if (!fields.has(id)) fields.set(id, {});
      return fields.get(id)!;
    }
    const script = new Script(RENTAL_CLIENT + '\nrwLoadProperty(ws, address);');
    function select(ws: ReturnWorkspace, address: string) {
      script.runInNewContext({
        ws, address, document: { getElementById: control }, gfMoney: (n: number) => '$' + (n / 100).toFixed(2),
      });
    }
    select(next, 'Blue');
    assert.equal(control('rw-e-confirm').hidden, false);
    assert.equal(control('rw-e-reviewed').checked, false);
    const entered = upsertScheduleEProperty(next, { ...former, rentalDays: '100', stayCount: '28', participationEvidence: 'Service records' });
    select(persist(entered), 'Indigo');
    assert.equal(control('rw-e-id').value, source.individual.scheduleEProperties[0]?.rentalId);
    assert.equal(control('rw-e-confirm').hidden, true);
    assert.equal(control('rw-e-stays').value, '28');
    assert.equal(control('rw-e-evidence').value, 'Service records');
    assert.equal(control('rw-e-passive').checked, false);
    assert.equal(control('rw-e-active').disabled, true);
    control('rw-e-passive').checked = true;
    control('rw-e-passive').onchange!();
    assert.equal(control('rw-e-active').disabled, false);
  });
});
