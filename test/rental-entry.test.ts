/** Synthetic controls for the rental property editor. All values are dollars until saved. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  emptyReturnWorkspace, rollForwardWorkspace, saveRentalQuestions, upsertScheduleEProperty,
} from '../src/return-workspace/actions.ts';
import { rentalEvidence } from '../src/return-workspace/rental-expenses.ts';
import { propertyAmounts } from '../src/return-workspace/rental-entry.ts';

const start = emptyReturnWorkspace('1040', 2026);
const address = { street: '12 Example St', unit: '4', city: 'Test', state: 'ca', zip: '90001' };
const items = [
  { line: '12', shared: '110', direct: '2' },
  { line: '9', shared: '11' }, { line: '16', shared: '22' },
  { line: '13a', direct: '13' }, { line: '13b', shared: '11' },
  { line: '7', direct: '5' }, { line: '14', shared: '11' },
  { line: '19', label: 'Permits', shared: '11', direct: '4' },
  { line: '19', label: 'Fees', shared: '11' },
];
const paper = { year: 2026, address, propertyType: '1', qjv: 'no', reviewed: true, items };
const base = { propertyAddress: '12 Example St #4, Test CA 90001', rents: '800', expenses: '', passive: true };
const detailed = {
  ...base, expenses: '44', taxesInsurance: '33', directExpenses: '24', mortgageInterest: '110',
  depreciation: '11', draws: '-25', rentalDays: '100', personalDays: '10', rentalPaper: paper,
};
const property = propertyAmounts(detailed, 2026);
const older = { year: 2025, items: [{ line: '13', shared: '50' }], propertyType: '8', typeDescription: 'Studio', qjv: 'yes' };

describe('annual Schedule E line allocation', () => {
  it('allocates shared amounts once, preserves direct amounts and separates vehicle and other interest', () => {
    const evidence = rentalEvidence(JSON.parse(JSON.stringify(property)) as typeof property, 2026);
    assert.deepEqual(evidence.issues, []);
    assert.equal(evidence.complete, true);
    assert.equal(evidence.qjv, false);
    assert.equal(evidence.address?.state, 'CA');
    assert.equal(evidence.rentsCents, 80000);
    assert.equal(evidence.manualDepreciationCents, 1100);
    assert.equal(evidence.lines.has('13'), false);
    assert.equal(evidence.lines.has('18'), false);
    assert.deepEqual(Object.fromEntries(evidence.lines), {
      '5': 0, '6': 0, '7': 500, '8': 0, '9': 1000, '10': 0, '11': 0, '12': 10200,
      '13a': 1300, '13b': 1000, '14': 1000, '15': 0, '16': 2000, '17': 0, '19': 2400,
    });
    assert.deepEqual(evidence.otherItems, [{ label: 'Permits', amountCents: 1400 }, { label: 'Fees', amountCents: 1000 }]);
    assert.equal(property.expensesCents, 20400);
    assert.equal(property.cashExpenses?.drawsCents, -2500);
    const inferred = propertyAmounts({ ...base, rentalPaper: paper, rentalDays: 100, personalDays: 10 }, 2026);
    assert.equal(inferred.expensesCents, 19400);
    assert.equal(inferred.rentalPaper?.totals.directCents, undefined);
  });

  it('reconciles fractional pennies across categories and multiple line 19 items at scale', () => {
    for (let n = 1; n <= 1000; n++) {
      const shared = String(n / 100);
      const lines = ['12', '9', '16', '5', '7', '19', '19'].map(line => ({
        line, shared, label: line === '19' ? 'Supplement' : '', direct: '0.01',
      }));
      const p = propertyAmounts({ ...base, rentalDays: '63', personalDays: '8', rentalPaper: { ...paper, items: lines } }, 2026);
      const e = rentalEvidence(p, 2026);
      assert.equal([...e.lines.values()].reduce<number>((sum, v) => sum + Number(v), 0), p.expensesCents);
      assert.equal(p.expensesCents, Math.round(n * 7 * 63 / 71) + 7);
      assert.equal(e.otherItems.reduce((sum, row) => sum + row.amountCents, 0), e.lines.get('19'));
    }
  });

});

describe('reviewed totals and unknowns', () => {
  it('holds back only affected splits and rejects review of a one-cent mismatch', () => {
    const changed = { ...detailed, taxesInsurance: '33.01' };
    assert.throws(() => propertyAmounts(changed, 2026), /taxes and insurance/);
    const unreviewed = propertyAmounts({ ...changed, rentalPaper: { ...paper, reviewed: false } }, 2026);
    const result = rentalEvidence(unreviewed, 2026);
    assert.equal(result.lines.get('9'), undefined);
    assert.equal(result.lines.get('16'), undefined);
    assert.equal(result.lines.get('12'), 10200);
    assert.equal(result.lines.get('13a'), 1300);
    assert.match(result.issues.join(' '), /reconcile.*taxes and insurance/i);
    const absent = propertyAmounts({ ...base, directExpenses: '200' }, 2026);
    assert.equal(absent.expensesCents, 20000);
    assert.equal(rentalEvidence(absent, 2026).lines.get('19'), undefined);
    const withGap = propertyAmounts({ ...base, expenses: '99', rentalPaper: { ...paper, reviewed: false } }, 2026);
    assert.equal(rentalEvidence(withGap, 2026).lines.get('13a'), 1300);
    assert.equal(rentalEvidence(withGap, 2026).lines.get('13b'), undefined);
  });

  it('never substitutes zero for absent days, rent, manual depreciation, direct costs or a missing answer', () => {
    const empty = rentalEvidence(propertyAmounts({ ...base, rents: '' }, 2026), 2026);
    assert.deepEqual([empty.rentalDays, empty.personalDays, empty.rentsCents, empty.manualDepreciationCents, empty.qjv],
      [undefined, undefined, undefined, undefined, undefined]);
    assert.equal(empty.lines.get('16'), undefined);
    const zero = propertyAmounts({
      ...base, rentalDays: '0', personalDays: '0', rents: '0', depreciation: '0', directExpenses: '0',
      rentalPaper: { year: 2026, items: [{ line: '16', shared: '0' }, { line: '15', shared: '' }] },
    }, 2026);
    const result = rentalEvidence(zero, 2026);
    assert.deepEqual([result.rentalDays, result.personalDays, result.rentsCents, result.manualDepreciationCents], [0, 0, 0, 0]);
    assert.equal(result.lines.get('16'), 0);
    assert.equal(result.lines.get('15'), undefined);
    assert.equal(zero.rentalPaper?.totals.directCents, 0);
    assert.match(result.issues.join(' '), /street/);
  });

});

describe('stored Schedule E source and carry boundaries', () => {
  it('invalidates stale support, leaving legacy nonzero amounts and linked property identity intact', () => {
    const changes = [
      { personalDays: 9 }, { rentalDays: 110 }, { rentsReceivedCents: 0 }, { expensesCents: 0 },
      { cashExpenses: undefined }, { cashExpenses: { ...property.cashExpenses!, sharedCents: 1 } },
    ];
    for (const change of changes) {
      const result = rentalEvidence({ ...property, ...change }, 2026);
      assert.match(result.issues.join(' '), /does not match/);
      assert.equal(result.lines.get('13a'), undefined);
    }
    const legacy = rentalEvidence({ ...property, rentalPaper: undefined }, 2026);
    assert.equal(legacy.manualDepreciationCents, 1100);
    assert.equal(legacy.lines.get('12'), undefined);
    assert.equal(rentalEvidence(property, 2025).lines.get('13'), undefined);
    assert.match(rentalEvidence({ ...property, propertyAddress: 'Other' }, 2026).issues.join(' '), /Compare/);
    const saved = upsertScheduleEProperty(start, detailed);
    assert.throws(() => upsertScheduleEProperty(saved, base), /annual details/);
    assert.throws(() => upsertScheduleEProperty(emptyReturnWorkspace('1065', 2026), detailed), /1040/);
  });

  it('continues to accept legacy aggregate-only rental edits on an entity workspace', () => {
    const entity = emptyReturnWorkspace('1120-S', 2025);
    const changed = upsertScheduleEProperty(entity, { propertyAddress: 'P', rents: '1', expenses: '0', passive: true });
    assert.equal(changed.individual.scheduleEProperties[0]?.rentsReceivedCents, 100);
    assert.deepEqual(changed.business, entity.business);
    assert.equal(changed.form, entity.form);
  });

  it('keeps questions annual and independent, including conditional B, and drops annual property evidence on roll', () => {
    const ws = emptyReturnWorkspace('1040', 2025);
    const saved = upsertScheduleEProperty(ws, { ...base, rentalPaper: older });
    const answered = saveRentalQuestions(saved, { required1099: 'yes', filed1099: 'no' });
    assert.equal(answered.audit.at(-1)?.detail, 'Schedule E questions A and B');
    assert.deepEqual(answered.individual.scheduleEQuestions, { required1099: true, filed1099: false });
    const current = answered.individual.scheduleEProperties[0]!;
    const evidence = rentalEvidence(current, 2025);
    assert.equal(evidence.lines.get('13'), 5000);
    assert.equal(evidence.lines.has('13a'), false);
    assert.equal(evidence.typeDescription, 'Studio');
    assert.match(evidence.issues.join(' '), /QJV/);
    const next = rollForwardWorkspace(answered);
    assert.equal(next.individual.scheduleEQuestions, undefined);
    assert.equal(next.individual.scheduleEProperties[0]?.rentalId, current.rentalId);
    assert.equal(next.individual.scheduleEProperties[0]?.rentalPaper, undefined);
    const no = saveRentalQuestions(answered, { required1099: 'no', filed1099: '' });
    assert.equal(no.individual.scheduleEQuestions?.filed1099, undefined);
    assert.throws(() => saveRentalQuestions(saved, { required1099: 'no', filed1099: 'yes' }), /only when/);
    assert.throws(() => saveRentalQuestions(saved, { required1099: 'true', filed1099: '' }), /Choose/);
    assert.throws(() => saveRentalQuestions(saved, {}), /questions/);
  });

});

describe('annual expense input protection', () => {
  it('withholds malformed stored items even when they bypassed the current dollar parser', () => {
    const saved = property.rentalPaper!;
    const damaged = [
      { ...saved, reviewed: 'yes' }, { ...saved, items: {} }, { ...saved, totals: undefined },
      { ...saved, items: [{ line: '13a', sharedCents: 100 }] },
      { ...saved, items: [{ line: '19', label: ' ', directCents: 100 }] },
      { ...saved, items: [{ line: '16', sharedCents: -50 }] },
      { ...saved, items: [{ line: 'invalid', directCents: 100 }] },
      { ...saved, items: [saved.items[0], saved.items[0]] },
    ];
    for (const bad of damaged) {
      const evidence = rentalEvidence({ ...property, rentalPaper: bad as typeof saved }, 2026);
      assert.equal(evidence.complete, false);
      assert.equal(evidence.lines.get('16'), undefined);
    }
  });

  it('rejects malformed or ambiguous annual details before they can affect any amount', () => {
    const invalid = [
      null, [], older, { ...paper, propertyType: '6' }, { ...paper, propertyType: '8' },
      { ...paper, propertyType: '2', typeDescription: 'Something' }, { ...paper, qjv: 'true' },
      { ...paper, address: { state: 'C12' } }, { ...paper, address: { zip: '1234' } },
      { ...paper, items: Array(201).fill({ line: '19' }) }, { ...paper, items: {} },
      JSON.parse('{"year":2026,"__proto__":{"unsafe":true}}'),
    ];
    for (const rentalPaper of invalid) assert.throws(() => propertyAmounts({ ...base, rentalPaper }, 2026));
    assert.throws(() => propertyAmounts({ ...base, rentalPaper: { ...older, address } }, 2025), /full address/);
    const rows = [
      [{ line: '13' }], [{ line: '18' }], [{ line: '13a', shared: '0' }], [{ line: 'constructor' }],
      [{ line: '9' }, { line: '9' }], [{ line: '19', direct: '3' }], [{ line: '19', label: 'Item' }],
      [{ line: '19', label: 'x'.repeat(201), direct: '1' }], [{ line: '6', label: 'Duplicate', shared: '3' }],
      ...['$', '-', null, true, -1, 0.005, '1\u200B2', '4.555', '1'.repeat(100000)].map(shared => [{ line: '5', shared }]),
    ];
    for (const items of rows) assert.throws(() => propertyAmounts({ ...base, rentalPaper: { year: 2026, items } }, 2026));
    assert.throws(() => propertyAmounts({ ...base, personalDays: '9.5' }, 2026), /whole/);
    assert.equal(Object.hasOwn({}, 'unsafe'), false);
  });
});
