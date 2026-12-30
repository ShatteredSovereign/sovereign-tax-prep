/** Synthetic workpaper-to-form checks for ownership, asset sales and manual deductions. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addAsset, addDisposition } from '../src/return-workspace/edits.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { saveBusinessAmounts, selectOwner } from '../src/return-workspace/business-fields.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOwner, saveScheduleL } from '../src/return-workspace/more-edits.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const corp = emptyReturnWorkspace('1120-S', 2025);
const partnership = emptyReturnWorkspace('1065', 2025);
const person = { name: 'River', ownershipPercent: '100' };
const machine = { description: 'Printer', recoveryYears: '5', placedInService: '2025-01-03', cost: '500', electOutOfBonus: true };
const press = { description: 'Press', acquisitionDate: '2024-03-15', dateSold: '2025-03-15', proceeds: '600', cost: '500', accumulated: '100' };

function values(ws: ReturnWorkspace, form: string, ...lines: string[]) {
  const boxes = new Map(buildLiveGovernmentFormWorkstation(ws).boxes.map(box => [box.boxId, box]));
  return lines.map(line => {
    const box = boxes.get(form + ':' + line);
    assert.ok(box, 'Missing ' + form + ' line ' + line);
    return box.unsupported ? null : box.columns.finalCents;
  });
}

function review(ws: ReturnWorkspace, checkId: string) {
  return buildLiveGovernmentFormWorkstation(ws).tieOut.checks.find(c => c.checkId === checkId);
}

describe('Basis and owner-specific K-1 amounts', () => {
  it('keeps blank book income unresolved while preserving an explicit zero or book loss', () => {
    for (const [start, form] of [[corp, 'f1120sM1'], [partnership, 'f1065M1']] as const) {
      assert.deepEqual(values(start, form, '1'), [null]);
      const zero = saveBusinessAmounts(start, { book: '0' });
      assert.deepEqual(values(saveBusinessAmounts(zero, { nd: '10' }), form, '1'), [0]);
      assert.deepEqual(values(saveBusinessAmounts(zero, { book: '' }), form, '1'), [null]);
      assert.deepEqual(values(saveBusinessAmounts(zero, { book: '-10' }), form, '1'), [-1000]);
      assert.throws(() => saveBusinessAmounts(start, { book: '-' }), /books/);
    }
  });

  it('keeps incomplete basis out of calculations, preserves K-1 amounts and honors explicit zero', () => {
    for (const [start, k1, basis, end] of [[corp, 'f1120sK1', 'f7203', '15'], [partnership, 'f1065K1', 'partnerBasis', '9']] as const) {
      const missing = addOwner(saveBusinessAmounts(start, { gross: '100' }), { ...person, stockBasis: ' ', outsideBasis: '' });
      assert.deepEqual(values(missing, k1, '1'), [10000]);
      assert.deepEqual(values(missing, basis, '1', end), [null, null]);
      assert.equal(review(missing, 'missing-basis')?.passed, false);
      assert.throws(() => rollForwardWorkspace(missing), /owner opening basis/);
      const fixed = addOwner(missing, { ...person, index: 0, stockBasis: '0', outsideBasis: '0' });
      assert.deepEqual(values(fixed, basis, '1', end), [0, 10000]);
      assert.deepEqual(values(rollForwardWorkspace(fixed), basis, '1'), [10000]);
      assert.equal(review(fixed, 'missing-basis'), undefined);
    }
  });

  it('requires opening debt basis when principal is outstanding and validates the open-account limit', () => {
    const owner = { ...person, stockBasis: '5', loanPrincipal: '200', loanRepayments: '10' };
    const pending = addOwner(corp, owner);
    assert.deepEqual(values(pending, 'f7203', '1', '19', '34'), [null, null, null]);
    assert.deepEqual(values(pending, 'f1120sK', '16e'), [1000]);
    const fixed = addOwner(pending, { ...owner, index: '0', debtBasis: '0' });
    assert.deepEqual(values(fixed, 'f7203', '1', '19', '34'), [500, 1000, 1000]);
    assert.throws(() => addOwner(corp, { ...owner, openAccount: true, loanPrincipal: '25000.01' }), /formal note/);
    assert.throws(() => addOwner(corp, { ...person, stockBasis: '-' }), /dollar amount/);
  });

  it('reports gross repayments separately from open-account net activity and splits basis codes', () => {
    const w = saveBusinessAmounts(corp, {
      gross: '90', 'exempt-int': '8', exempt: '7', nd: '6', foreign: '4', investment: '3', '59e': '2', charity: '1',
    });
    const both = addOwner(addOwner(w, {
      name: 'Blue', ownershipPercent: '60', stockBasis: '10', distributions: '15',
      loanPrincipal: '100', debtBasis: '100', openAccount: true, loanAdvances: '35', loanRepayments: '40',
    }), { name: 'Teal', ownershipPercent: '40', distributions: '4', stockBasis: '20' });
    assert.deepEqual(values(both, 'f1120sK', '16c', '16d', '16e'), [600, 1900, 4000]);
    assert.deepEqual(values(both, 'f1120sK1', '16C', '16D', '16E'), [240, 400, 0]);
    const first = selectOwner(both, { index: 0 });
    assert.deepEqual(values(first, 'f1120sK1', '16A', '16B', '16C', '16D', '16E', '16F'), [480, 420, 360, 1500, 4000, 240]);
    assert.deepEqual(values(first, 'f1120sK1', '12-cash', '12H', '12J'), [60, 180, 120]);
    assert.deepEqual(values(first, 'f7203', '8a', '17', '19', '20'), [360, 0, 500, 9500]);
    const wrong = saveScheduleL(first, 'ending', { cash: '90', loansFromOwners: '90' });
    assert.equal(review(wrong, 'shareholder-loans')?.differenceCents, -500);
    const right = saveScheduleL(wrong, 'ending', { cash: '95', loansFromOwners: '95' });
    assert.equal(review(right, 'shareholder-loans'), undefined);
  });

  it('counts medical insurance once within service payments and separates payments for capital', () => {
    const money = saveBusinessAmounts(partnership, { gross: '500', nd: '20', 'exempt-int': '4', exempt: '6', dist: '400' });
    const owner = { ...person, outsideBasis: '0', guaranteedPayments: '100', guaranteedCapital: '10', medicalInsurance: '15', distributions: '420' };
    const w = addOwner(money, owner);
    assert.deepEqual(values(w, 'f1065', '10', '23'), [11000, 39000]);
    for (const id of ['f1065K', 'f1065K1']) assert.deepEqual(values(w, id, '4a', '4b', '4c'), [10000, 1000, 11000]);
    assert.deepEqual(values(w, 'f1065K1', '13M', '18A', '18B', '18C', '19A'), [1500, 400, 600, 2000, 42000]);
    assert.deepEqual(values(w, 'partnerBasis', '4', '5', '9', '12'), [40000, 42000, 0, 2000]);
    assert.equal(review(w, 'owner-draws')?.differenceCents, -2000);
    assert.throws(() => addOwner(money, { ...owner, medicalInsurance: '101' }), /medical insurance/);
  });

  it('flags excess partner liability shares and rejects negative unsigned fields on save', () => {
    const owner = addOwner(partnership, { ...person, outsideBasis: '8', recourse: '100', nonrecourse: '40', qualifiedNonrecourse: '10' });
    const wrong = saveScheduleL(owner, 'ending', { cash: '90', accountsPayable: '90' });
    assert.equal(review(wrong, 'partner-liabilities')?.differenceCents, 6000);
    for (const field of ['dist', 'nd', 'dep', 'elsewhere', '179', 'charity']) {
      assert.throws(() => saveBusinessAmounts(partnership, { [field]: '-1' }), /negative/);
    }
  });
});

describe('Manual depreciation and business-property holding period', () => {
  it('shows manual totals without inferring register details or adding Section 179 to line 22', () => {
    const entered = saveBusinessAmounts(partnership, { dep: '250', elsewhere: '30', '179': '50' });
    assert.deepEqual(values(entered, 'f1065', '16a', '16b', '16c'), [28000, 3000, 25000]);
    assert.deepEqual(values(entered, 'f1065K', '12'), [5000]);
    assert.deepEqual(values(entered, 'f4562', '6', '8', '12', '14', '17', '19b', '22'), [null, null, 5000, null, null, null, 28000]);
    const combined = addAsset(saveBusinessAmounts(corp, { '179': '50' }), { ...machine, section179: '100' });
    assert.deepEqual(values(combined, 'f4562', '12', '19b', '22'), [15000, 8000, 8000]);
    const zero = saveBusinessAmounts(combined, { dep: '0' });
    assert.deepEqual(values(zero, 'f4562', '12', '19b', '22'), [15000, null, 0]);
    assert.deepEqual(values(saveBusinessAmounts(zero, { dep: '' }), 'f4562', '19b', '22'), [8000, 8000]);
  });

  it('treats a linked sale in the acquisition year as ordinary, with no depreciation or recapture', () => {
    const purchase = addAsset(corp, { ...machine, acquisitionDate: machine.placedInService });
    const sold = addDisposition(purchase, { assetId: 'asset-1', dateSold: '2025-12-01', proceeds: '620' });
    assert.deepEqual(values(sold, 'f4797', '7', '10', '13', '17', '30', '31', '32'), [0, 12000, 0, 12000, 0, 0, 0]);
    assert.deepEqual(values(sold, 'f1120s', '4', '14', '22'), [12000, 0, 12000]);
    assert.deepEqual(values(sold, 'f1120sK', '9'), [0]);
    const older = addAsset(corp, { ...machine, acquisitionDate: '2023-12-20' });
    const held = addDisposition(older, { assetId: 'asset-1', dateSold: '2025-12-01', proceeds: '620' });
    assert.deepEqual(values(held, 'f4797', '7', '10', '17', '32'), [12000, 0, 0, 12000]);
  });

  it('splits equipment sales by calendar anniversary and passes long-held losses to Schedule K', () => {
    const short = addDisposition(partnership, press);
    assert.deepEqual(values(short, 'f4797', '7', '10', '13', '17'), [0, 20000, 0, 20000]);
    const longer = addDisposition(short, { ...press, dateSold: '2025-03-16' });
    assert.deepEqual(values(longer, 'f4797', '6', '7', '10', '13', '17', '30', '31', '32'), [10000, 10000, 20000, 10000, 30000, 20000, 10000, 10000]);
    const loss = addDisposition(longer, { ...press, dateSold: '2025-03-16', proceeds: '250' });
    assert.deepEqual(values(loss, 'f4797', '2', '6', '7', '17', '32'), [-15000, 10000, -5000, 30000, 10000]);
    assert.deepEqual(values(loss, 'f1065K', '10'), [-5000]);
    assert.deepEqual(values(loss, 'f1065', '6'), [30000]);
  });

  it('rejects unclassifiable manual sales and reviews legacy records without a purchase date', () => {
    for (const acquired of ['', '2025-03-16', '2024-02-30']) {
      assert.throws(() => addDisposition(corp, { ...press, acquisitionDate: acquired }), /acquisition date/);
    }
    assert.throws(() => addDisposition(corp, { ...press, proceeds: '-1' }), /negative/);
    assert.throws(() => addDisposition(corp, { ...press, accumulated: '501' }), /exceeds/);
    const saved = addDisposition(corp, press);
    const old = { ...saved, dispositions: saved.dispositions.map(row => ({ ...row, acquisitionDate: undefined })) };
    // Above-cost proceeds require a holding period for both the ordinary and section 1231 totals.
    assert.match(review(old, 'draft')?.detail ?? '', /acquisition date/);
  });
});
