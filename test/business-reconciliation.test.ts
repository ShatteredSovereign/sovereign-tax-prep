/** Synthetic return-to-workpaper checks for M-1, M-2 and partner capital. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveBusinessAmounts, selectOwner } from '../src/return-workspace/business-fields.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOwner, saveScheduleL } from '../src/return-workspace/more-edits.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { renderFullBusinessFormsHtml } from '../src/ui/irs-full-forms-html.ts';

const corporation = emptyReturnWorkspace('1120-S', 2025);
const partnership = emptyReturnWorkspace('1065', 2025);
const single = { name: 'Aster', ownershipPercent: '100' };

function lines(ws: ReturnWorkspace, form: string, ...rows: string[]) {
  const boxes = new Map(buildLiveGovernmentFormWorkstation(ws).boxes.map(row => [row.boxId, row]));
  return rows.map(line => {
    const box = boxes.get(form + ':' + line);
    assert.ok(box, form + ' line ' + line);
    return box.unsupported ? null : box.columns.finalCents;
  });
}

function internal(ws: ReturnWorkspace, id: string) {
  const result = buildLiveGovernmentFormWorkstation(ws).tieOut.checks.find(check => check.checkId === id);
  assert.ok(result, id);
  return result;
}

function twoPartners() {
  const income = saveBusinessAmounts(partnership, {
    gross: '500', sint: '10', sdiv: '4', '179': '20', charity: '4', nd: '20', 'exempt-int': '8', exempt: '2',
    book: '370', 'book-travel': '20', 'book-exempt': '8', 'book-income': '2', bookReviewed: true, taxBasis: true,
  });
  const first = addOwner(income, {
    name: 'Aspen', ownershipPercent: '60', openingCapital: '150', outsideBasis: '200',
    guaranteedPayments: '100', medicalInsurance: '15', guaranteedCapital: '10',
    beginningRecourse: '140', recourse: '100', contributions: '20', propertyIn: '100', propertyOut: '30',
    capitalIncrease: '5', capitalDecrease: '3', capitalExplanation: 'Opening interest adjustment',
    distributions: '50', serviceDistributions: true,
  });
  return addOwner(first, { name: 'Pine', ownershipPercent: '40', openingCapital: '-40', outsideBasis: '35', distributions: '20' });
}

describe('Book income and independent tax-income reconciliation', () => {
  it('requires book income and reviewed differences before calculating the M-1 result', () => {
    const book = saveBusinessAmounts(corporation, {
      gross: '100', sint: '4', sdiv: '2', lt: '-3', '179': '7', book: '100', 'tax-income': '8',
      'book-dep': '3', 'book-travel': '2', 'book-expenses': '4', 'book-exempt': '5', 'book-income': '2',
      'tax-dep': '6', 'tax-deductions': '8', bookDetails: 'Depreciation timing and meals',
    });
    assert.deepEqual(lines(book, 'f1120sM1', '1', '2', '8'), [10000, null, null]);
    assert.equal(internal(book, 'm1-books').passed, false);
    const reviewed = saveBusinessAmounts(book, { bookReviewed: true });
    assert.deepEqual(lines(reviewed, 'f1120sM1', '1', '2', '3', '3a', '3b', '4', '5', '5a', '6', '6a', '7', '8'),
      [10000, 800, 900, 300, 200, 11700, 700, 500, 1400, 600, 2100, 9600]);
    assert.deepEqual(lines(reviewed, 'f1120sK', '18'), [9600]);
    assert.equal(internal(reviewed, 'm1-books').differenceCents, 0);
    const changed = saveBusinessAmounts(reviewed, { gross: '102' });
    assert.deepEqual(lines(changed, 'f1120sM1', '8'), [9600]);
    assert.equal(internal(changed, 'm1-books').differenceCents, -200);
    const cleared = saveBusinessAmounts(changed, { book: '' });
    assert.deepEqual(lines(cleared, 'f1120sM1', '1', '4', '8'), [null, null, null]);
    assert.equal(internal(cleared, 'm1-books').passed, false);
    assert.throws(() => saveBusinessAmounts(changed, { 'book-travel': '-10' }), /negative/);
    assert.deepEqual(lines(rollForwardWorkspace(reviewed), 'f1120sM1', '1', '2', '8'), [null, null, null]);
  });

  it('reconciles partner medical on K 13e, M-1 and M-2 without reducing tax capital twice', () => {
    const ws = twoPartners();
    assert.deepEqual(lines(ws, 'f1065K', '4a', '4b', '4c', '13e'), [10000, 1000, 11000, 1500]);
    assert.deepEqual(lines(ws, 'f1065M1', '1', '2', '3', '4', '4a', '4b', '5', '6', '6a', '7', '7a', '8', '9'),
      [37000, 0, 9500, 2000, 0, 2000, 48500, 1000, 800, 0, 0, 1000, 47500]);
    assert.equal(internal(ws, 'm1-books').passed, true);
    assert.deepEqual(lines(ws, 'f1065M2', '1', '2a', '2b', '3', '4', '5', '6a', '6b', '7', '8', '9'),
      [11000, 2000, 10000, 47500, 1500, 72000, 7000, 3000, 11800, 21800, 50200]);
    const changed = saveBusinessAmounts(ws, { 'book-expenses': '15' });
    assert.equal(internal(changed, 'm1-books').differenceCents, 1500);
    assert.deepEqual(lines(changed, 'f1065M2', '3', '9'), [47500, 50200]);
  });

  it('keeps code M with its beneficiary, shares other deductions and carries the reconciled opening', () => {
    const draft = saveBusinessAmounts(partnership, {
      gross: '60000', deductions: '200', nd: '120', 'book-travel': '120', book: '49680', bookReviewed: true, taxBasis: true,
    });
    const a = {
      name: 'Spruce', ownershipPercent: '75', openingCapital: '8000', outsideBasis: '8000', distributions: '3000',
      guaranteedPayments: '9000', medicalInsurance: '1000', serviceDistributions: true,
    };
    const owners = addOwner(addOwner(draft, a), {
      name: 'Birch', ownershipPercent: '25', openingCapital: '2000', outsideBasis: '2000', distributions: '1000', guaranteedCapital: '1000',
    });
    const open = saveScheduleL(owners, 'beginning', { cash: '10000', partnersCapital: '10000' });
    const ws = saveScheduleL(open, 'ending', { cash: '55680', partnersCapital: '55680' });
    assert.deepEqual(lines(ws, 'f1065', '10', '23'), [1000000, 5000000]);
    assert.deepEqual(lines(ws, 'f1065K', '4a', '4b', '4c', '13e'), [900000, 100000, 1000000, 120000]);
    assert.deepEqual(lines(ws, 'f1065M1', '3', '4b', '9'), [900000, 12000, 5880000]);
    assert.deepEqual(lines(ws, 'f1065M2', '3', '5', '7', '8', '9'), [5880000, 6880000, 912000, 1312000, 5568000]);
    const fields = ['13M', '13-other', '19A', '19F', 'L-end'];
    assert.deepEqual(lines(ws, 'f1065K1', ...fields), [0, 5000, 100000, 0, 1342000]);
    const first = selectOwner(ws, { index: 0 });
    assert.deepEqual(lines(first, 'f1065K1', ...fields), [100000, 15000, 0, 300000, 4226000]);
    assert.deepEqual(lines(first, 'partnerBasis', '9'), [4226000]);
    assert.deepEqual(lines(ws, 'partnerBasis', '9'), [1342000]);
    for (const id of ['m1-books', 'm2-capital', 'capital-start', 'capital-end', 'partner-earnings']) {
      assert.equal(internal(ws, id).differenceCents, 0, id);
    }
    const none = addOwner(ws, { ...a, index: 0, medicalInsurance: '0' });
    assert.deepEqual(lines(none, 'f1065K', '13e'), [20000]);
    assert.deepEqual(lines(none, 'f1065M2', '3', '7', '9'), [5980000, 1012000, 5568000]);
    const again = addOwner(addOwner(none, { ...a, index: 0 }), { ...a, index: 0 });
    assert.deepEqual(lines(again, 'f1065K', '13e'), [120000]);
    const next = rollForwardWorkspace(again);
    assert.deepEqual(lines(next, 'f1065K', '4c', '13e'), [0, 0]);
    assert.deepEqual(lines(next, 'f1065M2', '1'), [5568000]);
  });

  it('reports excess gifts with travel once on 1065 line 4b and 1120-S line 3b', () => {
    const detail = { gross: '100', nd: '10', book: '90', bookReviewed: true, 'book-travel': '3.55', 'book-gifts': '6.45' };
    const p = saveBusinessAmounts(partnership, detail);
    const s = saveBusinessAmounts(corporation, detail);
    assert.deepEqual(lines(p, 'f1065M1', '4b', '4', '9'), [1000, 1000, 10000]);
    assert.deepEqual(lines(s, 'f1120sM1', '3b', '3', '8'), [1000, 1000, 10000]);
    assert.deepEqual(lines(p, 'f1065K', '18c'), [1000]);
    assert.deepEqual(lines(s, 'f1120sK', '16c'), [1000]);
    for (const original of [s, p]) {
      const repeated = saveBusinessAmounts(original, detail);
      assert.equal(internal(repeated, 'm1-books').differenceCents, 0);
      assert.equal(rollForwardWorkspace(repeated).business.bookOnlyGiftsCents, undefined);
      assert.throws(() => saveBusinessAmounts(original, { nd: '9.99' }), /exceed total/);
      assert.throws(() => saveBusinessAmounts(original, { 'book-travel': '10' }), /exceed total/);
      assert.equal(internal(saveBusinessAmounts(original, { 'book-expenses': '6.45' }), 'm1-books').differenceCents, 645);
      assert.equal(internal(saveBusinessAmounts(original, { 'book-gifts': '' }), 'm1-books').differenceCents, -645);
    }
    for (const invalid of ['-0.01', '6.451', 'NaN', '-', '$', Infinity]) {
      assert.throws(() => saveBusinessAmounts(s, { 'book-gifts': invalid }));
    }
    assert.equal(s.business.bookOnlyGiftsCents, 645);
  });
});

describe('K-1 Item L, tax capital and opening review', () => {
  it('uses 2024 codes before deemed and service partner distributions were shown separately', () => {
    const draft = emptyReturnWorkspace('1065', 2024);
    const owner = { ...single, openingCapital: '100', outsideBasis: '200', serviceDistributions: true };
    const year = addOwner(draft, { ...owner, distributions: '10', propertyOut: '5', beginningRecourse: '15', recourse: '7' });
    assert.deepEqual(lines(year, 'f1065K1', '19A', '19C', '19D', '19F', '19G'), [1800, 500, null, null, null]);
    assert.deepEqual(lines(year, 'f1065M2', '6a', '6b', '9'), [1000, 500, 8500]);
  });

  it('ties tax capital to K-1s independently of outside basis, debt changes and actual cash', () => {
    const ws = twoPartners();
    const codes = ['L-begin', 'L-contributed', 'L-income', 'L-other', 'L-withdrawn', 'L-end'];
    assert.deepEqual(lines(ws, 'f1065K1', ...codes), [-4000, 0, 14800, 0, 2000, 8800]);
    const first = selectOwner(ws, { index: 0 });
    assert.deepEqual(lines(first, 'f1065K1', ...codes), [15000, 12000, 22200, 200, 8000, 41400]);
    assert.deepEqual(lines(first, 'f1065K1', '19A', '19C', '19D', '19F', '19G'), [0, 0, 4000, 5000, 3000]);
    assert.deepEqual(lines(first, 'f1065K', '19a', '19b'), [11000, 3000]);
    assert.deepEqual(lines(first, 'partnerBasis', '2', '5', '8', '9'), [12000, 8000, 4000, 42200]);
    assert.equal(internal(first, 'm2-capital').passed, true);
    const start = saveScheduleL(ws, 'beginning', { partnersCapital: '110' });
    const end = saveScheduleL(start, 'ending', { partnersCapital: '509' });
    assert.equal(internal(end, 'capital-start').differenceCents, 0);
    assert.equal(internal(end, 'capital-end').differenceCents, -700);
    const books = saveBusinessAmounts(end, { taxBasis: false });
    assert.equal(buildLiveGovernmentFormWorkstation(books).tieOut.checks.some(c => c.checkId === 'capital-end'), false);
  });

  it('leaves missing capital pending even when book capital and outside basis are known', () => {
    const w = saveScheduleL(partnership, 'beginning', { partnersCapital: '300' });
    const pending = addOwner(w, { ...single, outsideBasis: '75', openingCapital: '' });
    assert.deepEqual(lines(pending, 'f1065M2', '1', '5', '9'), [null, null, null]);
    assert.deepEqual(lines(pending, 'f1065K1', 'L-begin', 'L-end'), [null, null]);
    assert.equal(internal(pending, 'm2-capital').passed, false);
    assert.deepEqual(lines(rollForwardWorkspace(pending), 'f1065M2', '1'), [null]);
    const known = addOwner(w, { ...single, outsideBasis: '10', openingCapital: '0', propertyOut: '100' });
    assert.deepEqual(lines(known, 'f1065M2', '1', '6b', '9'), [0, 10000, -10000]);
    assert.deepEqual(lines(known, 'partnerBasis', '5', '9', '12'), [1000, 0, 0]);
    assert.deepEqual(lines(known, 'f1065K1', '19C', 'L-end'), [10000, -10000]);
  });

  it('carries signed tax capital and reviews a corrected prior year without replacing later entries', () => {
    const person = { ...single, outsideBasis: '100', openingCapital: '-40' };
    const first = addOwner(partnership, person);
    const next = rollForwardWorkspace(first);
    assert.deepEqual(lines(next, 'f1065K1', 'L-begin', 'L-end'), [-4000, -4000]);
    const saved = saveBusinessAmounts(next, { gross: '20' });
    const corrected = addOwner(partnership, { ...person, openingCapital: '-35' });
    const review = previewOpeningRefresh(corrected, saved);
    assert.equal(review.status, 'review', review.message);
    assert.match(review.changes.join(' '), /beginning tax capital/);
    const updated = applyOpeningRefresh(corrected, saved, review.token!);
    assert.deepEqual(lines(updated, 'f1065K1', 'L-begin', 'L-end'), [-3500, -1500]);
    const disputed = addOwner(saved, { ...person, index: 0, openingCapital: '-38' });
    assert.equal(previewOpeningRefresh(corrected, disputed).status, 'blocked');
  });
});

describe('S corporation adjustment accounts', () => {
  it('shows the four columns and applies exempt income and related expenses only once', () => {
    const start = addOwner(corporation, { ...single, stockBasis: '100', distributions: '92' });
    const w = saveBusinessAmounts(start, {
      aaa: '20', pti: '5', aep: '7', oaa: '12', gross: '50', nd: '4', exempt: '7', 'oaa-expenses': '2',
      'aaa-plus': '3', 'aaa-minus': '1',
    });
    assert.deepEqual(lines(w, 'f1120sM2', '1', '2', '3', '4', '5', '6', '7', '8'), [2000, 5000, 300, 0, 500, 6800, 6800, 0]);
    assert.deepEqual(lines(w, 'f1120sM2', '1b', '6b', '7b', '8b', '1c', '6c', '7c', '8c'), [500, 500, 500, 0, 700, 700, 700, 0]);
    assert.deepEqual(lines(w, 'f1120sM2', '1d', '3d', '5d', '6d', '7d', '8d'), [1200, 700, 200, 1700, 1200, 500]);
    assert.deepEqual(lines(w, 'f1120sK', '16c', '16d', '17c'), [600, 8500, 700]);
    assert.deepEqual(lines(w, 'f1120sK1', '16C', '16D'), [600, 8500]);
    assert.deepEqual(lines(w, 'f7203', '6', '8a', '15'), [8500, 600, 6600]);
    assert.deepEqual(lines(rollForwardWorkspace(w), 'f1120sM2', '1', '1b', '1c', '1d', '3d', '5d'), [0, 0, 0, 500, 0, 0]);
    assert.throws(() => saveBusinessAmounts(w, { pti: '-1' }), /negative/);
  });

  it('renders distinct cells, adjustment controls and selected-partner capital lines', () => {
    const html = renderFullBusinessFormsHtml();
    assert.ok(html.includes('data-account-check="partner-earnings"'));
    for (const id of ['f1120sM2:8', 'f1120sM2:8b', 'f1120sM2:8c', 'f1120sM2:8d', 'f1065K1:L-end', 'f1065K1:19D']) {
      assert.equal(html.split('data-box="' + id + '"').length, 2, id);
    }
    const papers = renderIrsBusinessAndInvestmentHtml();
    for (const id of ['rw-b-pti', 'rw-b-oaa', 'rw-o-capital', 'rw-book-reviewed', 'rw-o-service', 'rw-b-book-exempt', 'rw-b-book-gifts']) {
      assert.ok(papers.includes('id="' + id + '"'), id);
    }
  });
});
