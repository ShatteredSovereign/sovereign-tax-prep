/** Synthetic checks for the Form 8582 workpaper, Schedule E and reviewable carryovers. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { buildPhase4TieOuts } from '../src/benchmarks/phase4-tieout.ts';
import { computeForm8582, form8582MagiCents } from '../src/federal/form-8582.ts';
import type { Form1040Result } from '../src/federal/types.ts';
import {
  addW2, applyWorkspaceField, emptyReturnWorkspace, rollForwardWorkspace, saveSupportAmounts, upsertScheduleEProperty,
} from '../src/return-workspace/actions.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { RENTAL_CLIENT } from '../src/ui/rental-client.ts';

const fresh = emptyReturnWorkspace('1040', 2025);
const wages = { employerName: 'Sample', wages: '130600', federalWithheld: '0' };
const first = { propertyAddress: 'First', rents: '0', expenses: '12000', passive: true, activeParticipation: true };
const prior = { suspendedPal: '18000', priorActiveRentals: [{ propertyAddress: 'First', amount: '18000' }] };
const base = upsertScheduleEProperty(addW2(fresh, wages), first);
const example = saveSupportAmounts(base, prior);
function result(ws: ReturnWorkspace) {
  const computed = computeReturnWorkspace(ws);
  assert.ok(computed.result, computed.tieOut.checks[0]?.detail);
  return computed.result as Form1040Result;
}
function lines(ws: ReturnWorkspace) {
  const live = buildLiveGovernmentFormWorkstation(ws);
  return new Map(live.boxes.filter(b => !b.unsupported).map(b => [b.boxId, b.columns.finalCents]));
}

describe('Form 8582 on the return and the workpaper', () => {
  it('uses pre-loss MAGI from the engine and never recalculates the allowance from reduced AGI', () => {
    const calculated = result(example);
    assert.equal(calculated.agiCents, 12090000);
    assert.equal(calculated.scheduleENetIncomeCents, -970000);
    assert.equal(calculated.form8582DisallowedLossCents, 2030000);
    const amounts = lines(example);
    for (const [key, expected] of Object.entries({
      '1a': 0, '1b': -1200000, '1c': -1800000, '1d': -3000000,
      '2a': 0, '2b': 0, '2c': 0, '2d': 0, '3': -3000000, '4': 3000000,
      '5': 15000000, '6': 13060000, '7': 1940000, '8': 970000, '9': 970000, '10': 0, '11': 970000,
    })) assert.equal(amounts.get('f8582:' + key), expected, key);
    assert.equal(amounts.get('schE:21'), -1200000);
    assert.equal(amounts.get('schE:26'), -970000);
    assert.equal(amounts.get('sch1:5'), -970000);
  });

  it('keeps unattributed PAL in Part V and limits the allowance to the net eligible rental loss', () => {
    const low = saveSupportAmounts(base, { magi: '80000', suspendedPal: '18000' });
    const amounts = lines(low);
    assert.equal(amounts.get('f8582:2c'), -1800000);
    assert.equal(amounts.get('f8582:9'), 1200000);
    assert.equal(result(low).form8582DisallowedLossCents, 1800000);
    const qualified = saveSupportAmounts(low, prior);
    assert.equal(result(qualified).form8582DisallowedLossCents, 500000);
    const changed = upsertScheduleEProperty(qualified, { ...first, activeParticipation: false });
    assert.equal(result(changed).form8582DisallowedLossCents, 3000000);
    assert.equal(lines(changed).has('f8582:9'), false);
  });

  it('carries the suspended active loss but requires current participation to release it', () => {
    const next = addW2(rollForwardWorkspace(example), { ...wages, wages: '50000' });
    assert.equal(next.individual.scheduleEProperties[0]?.priorActiveRentalLossCents, 2030000);
    assert.equal(result(next).form8582DisallowedLossCents, 2030000);
    const approved = upsertScheduleEProperty(next, { ...first, originalAddress: 'First', propertyAddress: 'Updated', expenses: '0' });
    const corrected = result(approved);
    assert.equal(corrected.scheduleENetIncomeCents, -2030000);
    assert.equal(corrected.agiCents, 2970000);
    assert.equal(corrected.form8582DisallowedLossCents, 0);
    assert.equal(lines(approved).get('f8582:1c'), -2030000);
    const former = upsertScheduleEProperty(next, { ...first, passive: false, rents: '14000' });
    assert.equal(result(former).scheduleENetIncomeCents, 0);
    assert.equal(result(former).form8582DisallowedLossCents, 1830000);
  });

  it('nets eligible rental income first and allocates only remaining losses in Parts VI and VII', () => {
    const a = upsertScheduleEProperty(fresh, { ...first, expenses: '5000' });
    const b = upsertScheduleEProperty(a, { ...first, propertyAddress: 'Other', expenses: '7000', activeParticipation: false });
    const c = upsertScheduleEProperty(b, { ...first, propertyAddress: 'Income', expenses: '0', rents: '1000' });
    const review = result(c).form8582!;
    assert.equal(review.eligibleLossCents, 400000);
    assert.equal(review.specialAllowanceCents, 400000);
    assert.equal(review.allowedPassiveLossCents, 500000);
    assert.equal(review.disallowedPassiveLossCents, 700000);
    assert.deepEqual(review.rentalCarryovers, [
      { rentalId: 'rental-2025-1', propertyAddress: 'First', activeLossCents: 87500, otherLossCents: 0 },
      { rentalId: 'rental-2025-2', propertyAddress: 'Other', activeLossCents: 0, otherLossCents: 612500 },
    ]);
    assert.equal(rollForwardWorkspace(c).individual.scheduleEProperties[0]?.priorActiveRentalLossCents, 87500);
  });

  it('separates nonpassive activity from passive rental losses at a high MAGI and keeps a zero opening', () => {
    const a = upsertScheduleEProperty(fresh, { ...first, passive: false });
    const b = upsertScheduleEProperty(a, { ...first, propertyAddress: 'Other', expenses: '9000' });
    const high = saveSupportAmounts(b, { magi: '185000', suspendedPal: '0' });
    assert.equal(result(high).scheduleENetIncomeCents, -1200000);
    assert.equal(result(high).form8582DisallowedLossCents, 900000);
    const amounts = lines(high);
    assert.equal(amounts.get('f8582:6'), 18500000);
    assert.equal(amounts.has('f8582:7'), false);
    assert.equal(amounts.get('f8582:9'), 0);
    const next = saveSupportAmounts(rollForwardWorkspace(high), { magi: '185000', suspendedPal: '' });
    const income = upsertScheduleEProperty(next, { ...first, rents: '20000', expenses: '0', activeParticipation: false });
    assert.equal(result(income).scheduleENetIncomeCents, 1100000);
    assert.equal(lines(income).has('f8582:11'), false);
  });

  it('requires separate filers to confirm living apart, supports negative MAGI and the year-specific SE rule', () => {
    const separate = applyWorkspaceField(example, 'individual.filingStatus', 'mfs');
    assert.equal(result(separate).form8582?.activeRentals.netCents, 0);
    const approved = saveSupportAmounts(separate, { magi: '-7.50', livedApart: true });
    assert.equal(approved.individual.form8582?.magiCents, -750);
    const amounts = lines(approved);
    assert.equal(amounts.get('f8582:5'), 7500000);
    assert.equal(amounts.get('f8582:6'), 0);
    assert.equal(amounts.get('f8582:9'), 1250000);
    const mapped = workspaceToForm1040Input(fresh);
    assert.equal(form8582MagiCents(mapped, 2000, 200), 2200);
    assert.equal(form8582MagiCents({ ...mapped, taxYear: 2026 }, 2000, 200), 2000);
  });
});

describe('prior PAL source review', () => {
  it('checks the Schedule 1 remainder and the raw Schedule E plus net change in suspended losses independently', () => {
    const mapped = workspaceToForm1040Input(example);
    const actual = result(example);
    function checks(changes: Partial<Form1040Result>) {
      return buildPhase4TieOuts(mapped, { ...actual, ...changes }).filter(row => row.name.startsWith('schedule-e-')).map(row => row.ok);
    }
    assert.deepEqual(checks({}), [true, true]);
    assert.deepEqual(checks({ schedule1AdditionalIncomeCents: 1 }), [false, true]);
    assert.deepEqual(checks({ form8582DisallowedLossCents: 1 }), [true, false]);
  });

  it('rejects stale, incomplete and overallocated entries and invalid loss or MAGI amounts', () => {
    for (const priorActiveRentals of [{}, [], [null], [{ propertyAddress: 'First' }], [{ propertyAddress: 'Old', amount: '1' }]]) {
      assert.throws(() => saveSupportAmounts(example, { priorActiveRentals }));
    }
    assert.throws(() => saveSupportAmounts(example, { suspendedPal: '10' }), /exceed/);
    assert.throws(() => saveSupportAmounts(example, { priorK1Pal: '1' }), /exceed/);
    assert.throws(() => saveSupportAmounts(example, { magi: '-' }), /signed/);
    assert.throws(() => saveSupportAmounts(example, { suspendedPal: '$' }), /suspended/);
    const mapped = workspaceToForm1040Input(example);
    const bad = { ...mapped, form8582: { priorK1LossCents: -1 } };
    assert.throws(() => computeForm8582(bad, 0), /positive/);
    assert.throws(() => computeForm8582({ ...mapped, form8582: { priorK1LossCents: 1 } }, 0), /exceed/);
    const properties = mapped.scheduleEProperties!.map(p => ({ ...p, priorActiveRentalLossCents: -1 }));
    assert.throws(() => computeForm8582({ ...mapped, scheduleEProperties: properties }, 0), /positive/);
  });

  it('separates K-1 business and rental activity without double counting prior K-1 losses', () => {
    const k1 = { entityType: '1065' as const, entityName: 'Example', entityEin: '12-3456789',
      ordinaryBusinessIncomeCents: 500000, netRentalIncomeCents: -200000, passiveActivity: false, rentalPassiveActivity: true };
    const mapped = workspaceToForm1040Input(saveSupportAmounts(fresh, { suspendedPal: '1000', priorK1Pal: '1000' }));
    const loss = computeForm8582({ ...mapped, scheduleK1s: [k1] }, 0)!;
    assert.equal(loss.k1AdjustmentCents, 200000);
    assert.equal(loss.k1TrustAdjustmentCents, 0);
    const trust = computeForm8582({ ...mapped, scheduleK1s: [{ ...k1, entityType: '1041' }] }, 0)!;
    assert.equal(trust.k1TrustAdjustmentCents, 200000);
    assert.equal(loss.k1CarryforwardCents, 300000);
    assert.equal(loss.rentalAdjustmentCents, 0);
    const gain = computeForm8582({ ...mapped, scheduleK1s: [{ ...k1, passiveActivity: true, rentalPassiveActivity: false }] }, 0)!;
    assert.equal(gain.k1AdjustmentCents, -100000);
    assert.equal(gain.k1PassiveAllowedCents, 400000);
    assert.equal(gain.k1CarryforwardCents, 0);
  });

  it('loads assignment amounts and labels the loss-year and current-year eligibility independently', () => {
    const script = new Script(RENTAL_CLIENT + '\nrwPassiveRows(ws, true)');
    const controls = new Map<string, { innerHTML: string; dataset: object }>();
    for (const id of ['rentals', 'apart', 'k1', 'review']) controls.set('rw-pal-' + id, { innerHTML: '', dataset: {} });
    function paint(ws: ReturnWorkspace) {
      script.runInNewContext({
        ws, document: { getElementById: (id: string) => controls.get(id) },
        esc: String, gfMoney: (n: number) => '$' + (n / 100).toFixed(2),
      });
    }
    paint(example);
    assert.match(controls.get('rw-pal-rentals')!.innerHTML, /First.*18000\.00/);
    assert.match(controls.get('rw-pal-review')!.innerHTML, /Part IV/);
    paint(rollForwardWorkspace(example));
    assert.match(controls.get('rw-pal-review')!.innerHTML, /Part V.*Review current participation/);
    paint(fresh);
    assert.equal(controls.get('rw-pal-rentals')!.innerHTML, '');
  });
});
