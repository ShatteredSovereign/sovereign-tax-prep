/** Form 1125-E dollar entry, receipt thresholds and annual reconciliation using synthetic officers. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveBusinessAmounts, saveOfficers } from '../src/return-workspace/business-fields.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const first = { name: 'Officer One', lastFour: '0001', time: '50.25', common: '35', preferred: '0', compensation: '101.25' };
const second = { name: 'Officer Two', lastFour: '0002', time: '100', common: '65', preferred: '0', compensation: '55.50' };
const sheet = { rows: [first, second], elsewhere: '20.75', reviewed: true, allocation: 'Cost of goods sold' };
const corporation = emptyReturnWorkspace('1120-S', 2025);
const prior = saveBusinessAmounts(corporation, { gross: '500,000', cogs: '20.75' });

function view(ws: ReturnWorkspace) {
  const live = buildLiveGovernmentFormWorkstation(ws);
  const boxes = new Map(live.boxes.map(box => [box.boxId, box]));
  const review = live.tieOut.checks.find(check => check.checkId === 'officer-compensation');
  const amounts = (...ids: string[]) => ids.map(id => {
    const box = boxes.get(id);
    assert.ok(box, id);
    return box.unsupported ? null : box.columns.finalCents;
  });
  return { live, review, amounts };
}

describe('Annual officer deduction and allocation', () => {
  it('deducts compensation net of costs claimed elsewhere once, for both years', () => {
    for (const taxYear of [2025, 2026] as const) {
      const entered = saveOfficers({ ...prior, taxYear }, sheet);
      const saved = JSON.parse(JSON.stringify(entered)) as ReturnWorkspace;
      const grid = view(saved);
      assert.deepEqual(grid.amounts('f1125e:2', 'f1125e:3', 'f1125e:4', 'f1120s:7', 'f1120s:22'),
        [15675, 2075, 13600, 13600, 49984325]);
      assert.equal(grid.review?.differenceCents, 0);
      assert.equal(grid.review?.passed, true);
      assert.equal(saved.business.officers?.rows[0]?.timeBps, 5025);
      assert.equal(saved.business.officers?.rows[0]?.lastFour, '0001');
      assert.match(grid.review?.detail ?? '', /threshold is met/);
      assert.ok(grid.live.workpapers.some(wp => wp.workpaperId === 'wp:f1125e:4'));
      assert.doesNotMatch(JSON.stringify(grid.live.workpapers), /Officer One|Officer Two/);
    }
  });

  it('preserves an explicit line 7 zero, exposes an allocation difference and recalculates after clearing it', () => {
    const draft = saveOfficers(saveBusinessAmounts(prior, { off: '0' }), sheet);
    const reopened = JSON.parse(JSON.stringify(draft)) as ReturnWorkspace;
    assert.deepEqual(view(reopened).amounts('f1125e:4', 'f1120s:7'), [13600, 0]);
    assert.equal(view(reopened).review?.differenceCents, -13600);
    const edited = saveBusinessAmounts(reopened, { off: '136.01' });
    assert.equal(view(edited).review?.differenceCents, 1);
    assert.match(rollForwardWorkspace(edited).businessOpening?.warnings?.join(' ') ?? '', /1125-E/);
    assert.equal(view(saveBusinessAmounts(edited, { off: ' ' })).review?.differenceCents, 0);
    assert.throws(() => saveBusinessAmounts(edited, { off: '-' }));
    assert.throws(() => saveBusinessAmounts(edited, { off: '-1' }));
  });

  it('leaves unverified compensation unresolved while allowing a supported manual line 7', () => {
    const pending = saveOfficers(prior, { rows: [first] });
    const incomplete = view(pending);
    assert.equal(incomplete.live.boxes.length, 0);
    assert.equal(view(saveOfficers(prior, { rows: [], elsewhere: '10' })).live.boxes.length, 0);
    assert.match(incomplete.live.tieOut.checks[0]?.detail ?? '', /line 3/);
    const manual = saveBusinessAmounts(pending, { off: '101.25' });
    assert.deepEqual(view(manual).amounts('f1125e:2', 'f1125e:3', 'f1125e:4', 'f1120s:7'), [10125, null, null, 10125]);
    const blank = saveOfficers(manual, { rows: [{ name: 'Draft' }], elsewhere: '0' });
    assert.deepEqual(view(blank).amounts('f1125e:2', 'f1125e:3', 'f1125e:4'), [null, 0, null]);
    assert.equal(view(blank).review?.passed, false);
    assert.throws(() => saveOfficers(prior, { ...sheet, elsewhere: '156.76' }), /exceeds/);
    assert.equal(prior.business.officers, undefined);
  });

  it('flags missing evidence, ownership conflicts and incomplete allocation even when line 7 agrees', () => {
    const rows = [{ ...first, lastFour: '', time: ' ', common: '60', preferred: '1' }, second];
    const check = view(saveOfficers(prior, { rows, elsewhere: '20.75' })).review;
    assert.equal(check?.differenceCents, 0);
    assert.equal(check?.passed, false);
    for (const warning of ['four SSN digits', 'percentages', 'payroll', 'exceeds 100%', 'preferred stock', 'line 3']) {
      assert.ok(check?.detail.includes(warning), warning);
    }
    const partial = saveOfficers(prior, { rows: [first], elsewhere: '0', reviewed: true });
    assert.equal(view(partial).review?.passed, true);
  });

  it('clears officer rows, annual overrides and allocations on rollover', () => {
    const entered = saveOfficers(saveBusinessAmounts(prior, { off: '136' }), sheet);
    const next = rollForwardWorkspace(entered);
    assert.equal(next.business.officers, undefined);
    assert.equal(next.business.officerCompensationEntered, undefined);
    assert.deepEqual(view(next).amounts('f1125e:2', 'f1125e:3', 'f1125e:4', 'f1120s:7'), [null, null, null, 0]);
    assert.doesNotMatch(JSON.stringify(next), /Officer One|Officer Two/);
    assert.deepEqual(view(saveOfficers(entered, { rows: [] })).amounts('f1125e:4', 'f1120s:7'), [null, 13600]);
  });
});

describe('Form 1125-E receipt calculation and safety', () => {
  it('uses gross receipts before returns, positive Schedule K items, and the inclusive $500,000 threshold', () => {
    const below = saveBusinessAmounts(corporation, {
      gross: '499,989.99', returns: '2,000', income: '2', 'rent-income': '1', 'rent-cost': '3',
      sint: '1', sdiv: '1', royalty: '1', st: '-200', lt: '1', '1231': '1', separate: '2', off: '100',
    });
    assert.equal(view(below).review?.applies, false);
    assert.match(view(below).review?.detail ?? '', /499,999\.99/);
    const exactly = saveBusinessAmounts(below, { sint: '1.01' });
    assert.equal(view(exactly).review?.passed, false);
    assert.match(view(exactly).review?.detail ?? '', /threshold is met.*list all officers/);
    assert.equal(view(saveOfficers(exactly, sheet)).review?.differenceCents, -3600);
  });

  it('requires the correct Form 8825 receipts even for a net rental loss and uses the applicable revision', () => {
    for (const taxYear of [2024, 2025, 2026] as const) {
      const rental = saveBusinessAmounts({ ...corporation, taxYear }, { gross: '499999', real: '-2' });
      const pending = view(rental).review;
      assert.equal(pending?.passed, false);
      assert.match(pending?.detail ?? '', taxYear === 2024 ? /2, 19 and 20a/ : /2, 21 and 22a/);
      const verified = saveOfficers(rental, { ...sheet, rentalReceipts: '1' });
      assert.match(view(verified).review?.detail ?? '', /threshold is met/);
      assert.equal(view(verified).review?.passed, true);
      assert.deepEqual(view(verified).amounts('f1120sK:2'), [-200]);
    }
  });

  it('rejects duplicate officers, invalid dollars, invalid percentages and identifiers without echoing SSNs', () => {
    const invalidId = '000-00-0000';
    assert.throws(() => saveOfficers(prior, { rows: [{ ...first, lastFour: invalidId }] }),
      (error: Error) => error.message.includes('final four') && !error.message.includes(invalidId));
    for (const override of [
      { name: ' ' }, { name: invalidId }, { time: '100.01' }, { common: '-1' }, { preferred: '0.0001' },
      { compensation: '$' }, { compensation: '-0.01' }, { compensation: '9.999' }, { lastFour: 'ABCD' },
    ]) assert.throws(() => saveOfficers(prior, { rows: [{ ...first, ...override }] }));
    assert.throws(() => saveOfficers(prior, { rows: [first, { ...first, name: ' officer ONE  ' }] }), /duplicate/);
    assert.throws(() => saveOfficers(prior, { rows: [null] }));
    assert.throws(() => saveOfficers(prior, {}));
    assert.throws(() => saveOfficers(prior, { ...sheet, allocation: invalidId }));
    assert.throws(() => saveOfficers(prior, { ...sheet, rentalReceipts: '-1' }));
    assert.throws(() => saveOfficers(emptyReturnWorkspace('1065', 2025), sheet), /S corporation/);
  });
});
