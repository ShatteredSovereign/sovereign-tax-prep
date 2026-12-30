/** Synthetic Schedule E activity identities, cash controls and independent income reconciliation. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeForm1040 } from '../src/federal/form1040.ts';
import { addAsset, emptyReturnWorkspace, rollForwardWorkspace, saveIndividualK1, saveSupportAmounts } from '../src/return-workspace/actions.ts';
import { saveRentalQuestions, upsertScheduleEProperty } from '../src/return-workspace/edits.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { scheduleEChecks } from '../src/return-workspace/schedule-e-checks.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const year = 2025;
const blank = emptyReturnWorkspace('1040', year);
const paper = { year, propertyType: '1', qjv: 'no', reviewed: true };
const home = {
  propertyAddress: 'First', passive: false, rentalDays: '200', personalDays: '0', rents: '1200',
  expenses: '', depreciation: '100', draws: '150', rentalPaper: { ...paper, items: [
    { line: '9', shared: '50' }, { line: '12', shared: '100' }, { line: '16', shared: '100' },
    { line: '19', direct: '20', label: 'Delivery' }, { line: '19', shared: '30', label: 'Dues' },
  ] },
};
const other = { ...home, propertyAddress: 'Second', rents: '100', depreciation: '0',
  rentalPaper: { ...paper, items: [{ line: '14', direct: '600' }] } };
const rentals = upsertScheduleEProperty(upsertScheduleEProperty(blank, home), other);
const issuer = {
  entryId: '', entityName: 'Example issuer', entityType: '1065', entityEin: '', businessActivity: 'active', rentalActivity: 'passive',
  ordinary: '400', rents: '75', interest: '60', exempt: '', dividends: '2', qualified: '', exemptDividends: '',
  shortTerm: '', longTerm: '', se: '', qbi: '',
};

function amounts(ws: ReturnWorkspace) {
  const data = buildLiveGovernmentFormWorkstation(ws);
  assert.ok(data.boxes.length, data.tieOut.checks[0]?.detail);
  const boxes = new Map(data.boxes.map(b => [b.boxId, b]));
  assert.equal(boxes.size, data.boxes.length);
  const value = (line: string) => {
    const b = boxes.get('schE:' + line);
    assert.ok(b, 'Missing Schedule E line ' + line);
    return b.unsupported ? b.pending ?? (b.notApplicable ? 'skip' : 'unsupported') : b.columns.finalCents;
  };
  return { data, boxes, values: (...lines: string[]) => lines.map(value) };
}

function review(ws: ReturnWorkspace) {
  const input = workspaceToForm1040Input(ws);
  return scheduleEChecks(input, computeForm1040(input, { allowIncompleteIdentity: true }));
}

describe('Schedule E rental columns', () => {
  it('combines each property exactly once, preserving gross profit and allowed loss before netting', () => {
    const ws = saveRentalQuestions(rentals, { required1099: 'yes', filed1099: 'no' });
    const { values, data } = amounts(ws);
    assert.deepEqual(values('9-P1', '12-P1', '16-P1', '18-P1', '19-P1'), [5000, 10000, 10000, 10000, 5000]);
    assert.equal(data.scheduleE?.properties[0]?.items.length, 2);
    assert.deepEqual(values('20-P1', '21-P1', '22-P1', '20-P2', '21-P2', '22-P2'), [40000, 80000, 'skip', 60000, -50000, -50000]);
    assert.deepEqual(values('23a', '23b', '23c', '23d', '23e'), [130000, 'unsupported', 10000, 10000, 100000]);
    assert.deepEqual(values('24', '25', '26', '41'), [80000, -50000, 30000, 30000]);
    assert.equal(data.scheduleE?.filed, false);
    assert.deepEqual(review(ws).map(c => c.differenceCents), [0, 0, 0]);
    assert.equal(review(rentals)[0]?.checkId, 'schedule-e-1099');
    assert.equal(review(blank).length, 0);
    assert.deepEqual(amounts(blank).values('41'), ['skip']);
  });

  it('keeps unclassified costs, missing rent and rolled amounts distinct from confirmed zero', () => {
    const partial = upsertScheduleEProperty(blank, { ...home, rents: '', taxesInsurance: '145', depreciation: '',
      rentalPaper: { ...paper, reviewed: false, items: [{ line: '11', direct: '0' }] } });
    const { values, boxes } = amounts(partial);
    assert.deepEqual(values('3-P1', '9-P1', '11-P1', '16-P1', '18-P1', '19-P1'), ['Review', 'Review', 0, 'Review', 'Review', 'Review']);
    assert.deepEqual(values('20-P1', '23a', '23d', '26'), [14500, 'Review', 'Review', -14500]);
    assert.equal(boxes.get('schE:26')?.estimate, true);
    assert.match(boxes.get('schE:3-P1')?.provisionalReason ?? '', /rents received/);
    assert.match(boxes.get('schE:12-P1')?.provisionalReason ?? '', /financial institutions/);
    assert.ok(review(partial).some(row => row.checkId === 'schedule-e-property-1'));
    assert.deepEqual(amounts(rollForwardWorkspace(rentals)).values('3-P1', '20-P1', '21-P1', '41'), ['Review', 'Review', 'Review', 'Review']);
    const zero = upsertScheduleEProperty(blank, { ...home, rents: '0', depreciation: '0', rentalPaper: paper });
    assert.deepEqual(amounts(zero).values('3-P1', '5-P1', '18-P1', '20-P1', '21-P1'), [0, 0, 0, 0, 0]);
  });

  it('retains known depreciation in a partial total until the second property reports zero', () => {
    const first = upsertScheduleEProperty(blank, { ...home, depreciation: '' });
    const linked = addAsset(first, { activity: 'schedule-e', propertyId: 'First', description: 'Cabinet', cost: '5000',
      placedInService: '2025-02-01', recoveryYears: '5', electOutOfBonus: true });
    const partial = upsertScheduleEProperty(linked, { ...other, depreciation: '' });
    const { values, boxes } = amounts(partial);
    assert.deepEqual(values('18-P1', '18-P2', '18', '23d'), [100000, 'Review', 100000, 100000]);
    assert.equal(boxes.get('schE:18')?.estimate, true);
    assert.equal(boxes.get('schE:23d')?.estimate, true);
    assert.equal(boxes.get('schE:20-P2')?.estimate, true);
    assert.equal(boxes.get('schE:26')?.estimate, true);
    assert.match(boxes.get('schE:23d')?.provisionalReason ?? '', /reported depreciation/);
    assert.ok(review(partial).some(row => row.checkId === 'schedule-e-property-2' && row.detail.includes('line 18')));
    const confirmed = amounts(upsertScheduleEProperty(partial, { ...other, originalAddress: 'Second' }));
    assert.deepEqual(confirmed.values('18-P2', '23d'), [0, 100000]);
    assert.equal(confirmed.boxes.get('schE:23d')?.estimate, undefined);
  });

  it('uses allocated register costs once and preserves split-year interest and direct costs', () => {
    const initial = upsertScheduleEProperty(emptyReturnWorkspace('1040', 2026), {
      ...home, rentalDays: '90', personalDays: '10', depreciation: '',
      rentalPaper: { ...paper, year: 2026, items: [{ line: '13a', direct: '50' }, { line: '13b', shared: '100' }] },
    });
    const current = addAsset(initial, { activity: 'schedule-e', propertyId: 'First', description: 'Cabinet', cost: '5000',
      placedInService: '2026-02-01', recoveryYears: '5', electOutOfBonus: true });
    const { values } = amounts(current);
    assert.deepEqual(values('13a-P1', '13b-P1', '13-P1', '18-P1', '20-P1', '21-P1'), [5000, 9000, 14000, 90000, 104000, 16000]);
  });

  it('shows prior losses allowed on line 22 even alongside positive line 21, including the same former activity', () => {
    const first = upsertScheduleEProperty(blank, { ...home, rents: '300', depreciation: '0', rentalPaper: paper });
    const resumed = saveSupportAmounts(first, { suspendedPal: '200', priorActiveRentals: [{ propertyAddress: 'First', amount: '', otherAmount: '200' }] });
    assert.deepEqual(amounts(resumed).values('21-P1', '22-P1', '24', '25', '26'), [30000, -20000, 30000, -20000, 10000]);
    const passive = upsertScheduleEProperty(blank, { ...home, rents: '300', depreciation: '0', rentalPaper: paper, passive: true });
    const split = saveSupportAmounts(passive, { suspendedPal: '200', priorActiveRentals: [{ propertyAddress: 'First', amount: '130', otherAmount: '70' }] });
    assert.deepEqual(amounts(split).values('22-P1', '26'), [-20000, 10000]);
  });
});

describe('Schedule E pass-through parts', () => {
  it('separates K-1 rental rows from ordinary and portfolio amounts in the same and different entities', () => {
    const first = saveIndividualK1(rentals, issuer);
    const all = saveIndividualK1(first, { ...issuer, entityType: '1041', ordinary: '-50', rents: '' });
    const { values, boxes, data } = amounts(all);
    assert.deepEqual(values('28k-K1', '28h-R1', '28g-R1', '28j-K1', '29a-h', '29a-k'), [40000, 7500, 'skip', 'unsupported', 7500, 40000]);
    assert.deepEqual(values('30', '31', '32', '33e-K2', '34b-e', '35', '36', '37', '41'), [47500, 0, 47500, -5000, -5000, 0, -5000, -5000, 72500]);
    assert.equal(boxes.get('sch1:5')?.columns.finalCents, 72500);
    assert.equal(boxes.get('1040:2b')?.columns.finalCents, 12000);
    assert.equal(data.workpapers.find(w => w.workpaperId === 'wp:schE:32')?.rows[0]?.columns.autoFlowCents, 47500);
    assert.deepEqual(values('38c', '38d', '38e', '39', '40', '42', '43'), Array(7).fill('unsupported'));
  });

  it('uses actual 8582 shares for each passive loss and never assigns pooled prior loss to a specific issuer', () => {
    const first = saveIndividualK1(blank, { ...issuer, businessActivity: 'passive', ordinary: '-100', rents: '60' });
    const second = saveIndividualK1(first, { ...issuer, businessActivity: 'passive', entityType: '1041', ordinary: '-200', rents: '' });
    assert.deepEqual(amounts(second).values('28g-K1', '28h-R1', '33c-K2', '32', '37', '41'), [-2000, 6000, -4000, 4000, -4000, 0]);
    const prior = saveSupportAmounts(saveIndividualK1(blank, issuer), { suspendedPal: '50', priorK1Pal: '50' });
    const { values, data } = amounts(prior);
    assert.deepEqual(values('32', '41'), [47500, 42500]);
    assert.equal(data.scheduleE?.unattributed, -5000);
    assert.ok(review(prior).some(c => c.checkId === 'schedule-e-prior' && !c.passed));
    assert.equal(review(prior).find(c => c.checkId === 'schedule-e-41')?.differenceCents, 5000);
  });

  it('does not assert missing K-1 amounts or legacy zeros and keeps explicit zero decisions', () => {
    const empty = saveIndividualK1(blank, { ...issuer, ordinary: '', rents: '' });
    assert.deepEqual(amounts(empty).values('28k-K1', '32', '41'), ['Review', 'Review', 'Review']);
    assert.match(amounts(empty).boxes.get('schE:28k-K1')?.provisionalReason ?? '', /received K-1/);
    const source = amounts(empty).data.sources.find(s => s.kind === 'k1');
    assert.equal(source?.fields[0]?.value, 'Not provided');
    const zero = saveIndividualK1(blank, { ...issuer, ordinary: '0', rents: '0' });
    assert.deepEqual(amounts(zero).values('28k-K1', '28h-R1', '32'), [0, 0, 0]);
    assert.match(amounts(zero).data.sources.find(s => s.kind === 'k1')?.fields[0]?.value ?? '', /0\.00/);
    const legacy = { ...zero.individual.scheduleK1s![0]!, ordinaryReported: undefined, rentalReported: undefined };
    assert.deepEqual(amounts({ ...zero, individual: { ...zero.individual, scheduleK1s: [legacy] } }).values('28k-K1', '32'), ['Review', 'Review']);
  });
});
