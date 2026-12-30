/** Check sparse Schedule L evidence and tentative officer-dependent amounts on both sides of rollover. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BALANCE_SHEET } from '../src/federal/schedule-l-lines.ts';
import type { BusinessReturnResult } from '../src/federal/business-types.ts';
import { saveBusinessAmounts, saveOfficers } from '../src/return-workspace/business-fields.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { buildLiveGovernmentFormWorkstation as build } from '../src/return-workspace/live-workstation.ts';
import {
  addOwner, applyOpeningRefresh, emptyReturnWorkspace, previewOpeningRefresh, rollForwardWorkspace,
  saveScheduleL, workspaceReview,
} from '../src/return-workspace/actions.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

function agreement(ws: ReturnWorkspace) {
  const { result, tieOut } = computeReturnWorkspace(ws);
  const check = tieOut.checks.find(item => item.checkId === 'schedule-l');
  const schedule = (result as BusinessReturnResult).scheduleL;
  return [schedule?.balanced, schedule?.ending?.balanced, check?.passed];
}

function boxes(ws: ReturnWorkspace) {
  return new Map(build(ws).boxes.map(box => [box.boxId, box]));
}

for (const [form, id, left, right] of [['1065', 'f1065L:', '14', '22'], ['1120-S', 'f1120sL:', '15', '27']] as const) {
  describe('Schedule L evidence on ' + form, () => {
    const ws = emptyReturnWorkspace(form, 2025);
    it('rejects blank and incomplete number tokens instead of filling every line with zero', () => {
      for (const cash of ['', ' ', '$', '-', null]) {
        assert.throws(() => saveScheduleL(ws, 'ending', { cash }), /Schedule L/);
      }
      assert.throws(() => saveScheduleL(ws, 'beginning', {}), /Schedule L/);
    });

    it('keeps unsupported totals out of the sheet and the packet, even when the arithmetic difference would be zero', () => {
      const leftOnly = saveScheduleL(ws, 'ending', { cash: '0' });
      assert.deepEqual(agreement(leftOnly), [false, false, false]);
      const sheet = boxes(leftOnly);
      assert.equal(sheet.get(id + left)?.unsupported, false);
      assert.equal(sheet.get(id + right)?.pending, 'Not entered');
      assert.deepEqual(leftOnly.business.scheduleLEnding, { cashCents: 0 });
      const rightOnly = saveScheduleL(leftOnly, 'ending', { accountsPayable: '0' });
      assert.deepEqual(agreement(rightOnly), [false, false, false]);
      assert.equal(boxes(rightOnly).get(id + left)?.unsupported, true);
      const rolled = rollForwardWorkspace(leftOnly);
      assert.equal(build(rolled).tieOut.checks.find(c => c.checkId === 'schedule-l-beginning')?.passed, false);
      assert.ok(rolled.businessOpening?.warnings?.some(text => text.includes('both sides')));
    });

    it('retains entered zeros on both sides through a save, reopen and rollover', () => {
      for (const year of [2025, 2026] as const) {
        const saved = saveScheduleL({ ...ws, taxYear: year }, 'ending', { cash: '0.00', accountsPayable: '0' });
        const reopened = JSON.parse(JSON.stringify(saved)) as ReturnWorkspace;
        assert.deepEqual(agreement(reopened), [true, true, true]);
        const evidence = { cashCents: 0, accountsPayableCents: 0 };
        assert.deepEqual(workspaceReview(reopened, true).business.scheduleLEnding, evidence);
        assert.equal(boxes(reopened).get(id + '2a')?.unsupported, true);
        if (year === 2025) assert.deepEqual(rollForwardWorkspace(reopened).business.scheduleLBeginning, evidence);
      }
    });

    it('treats a legacy all-zero auto-filled column as unconfirmed without mutating the saved record', () => {
      const details = BALANCE_SHEET.filter(line => line[form === '1065' ? 1 : 0]).map(line => [line[2], 0] as const);
      const legacy = { ...Object.fromEntries(details), totalAssetsCents: 0, totalLiabilitiesAndEquityCents: 0 };
      const saved = { ...ws, business: { ...ws.business, scheduleLEnding: legacy } };
      assert.deepEqual(agreement(saved), [false, false, false]);
      assert.equal(boxes(saved).get(id + left)?.pending, 'Not entered');
      assert.equal(workspaceReview(saved, true).business.scheduleLEnding, undefined);
      assert.equal(saved.business.scheduleLEnding, legacy);
    });
  });
}

describe('Unconfirmed officer compensation', () => {
  const owner = { name: 'Example', ownershipPercent: '100', stockBasis: '0' };
  const start = addOwner(emptyReturnWorkspace('1120-S', 2025), owner);
  const before = saveBusinessAmounts(start, { gross: '600000' });
  const officer = { name: 'Example', lastFour: '0001', time: '100', common: '100', preferred: '0', compensation: '100' };

  it('does not supply a line 7 zero, a workpaper or final derived earnings when support is missing', () => {
    const sheet = boxes(before);
    const live = build(before);
    assert.equal(sheet.get('f1120s:7')?.pending, 'Pay needed');
    assert.equal(sheet.get('f1120s:7')?.unsupported, true);
    assert.ok(!live.workpapers.some(wp => wp.workpaperId === 'wp:f1120s:7'));
    for (const id of ['f1120s:21', 'f1120s:22', 'f1120sK:1', 'f1120sK1:1', 'f1120sM2:8', 'f7203:15']) {
      assert.equal(sheet.get(id)?.estimate, true, id);
      assert.match(sheet.get(id)?.provisionalReason ?? '', /officer/);
    }
    assert.equal(sheet.get('f1120s:1a')?.estimate, undefined);
    assert.equal(live.tieOut.checks.find(c => c.checkId === 'stock-basis-0')?.passed, false);
    assert.match(live.tieOut.rows.find(r => r.line === '22')?.label ?? '', /provisional/);
    const zero = boxes(saveBusinessAmounts(before, { off: '0' })).get('f1120s:7');
    assert.equal(zero?.unsupported, false);
    assert.equal(zero?.columns.finalCents, 0);
  });

  it('carries the basis warning into the next year and clears it only with the reviewed change', () => {
    const later = saveBusinessAmounts(rollForwardWorkspace(before), { gross: '1000' });
    const pending = boxes(later);
    assert.equal(later.businessOpening?.pendingOfficerBasis, true);
    assert.equal(pending.get('f7203:1')?.estimate, true);
    assert.equal(pending.get('f1120sM2:1')?.estimate, true);
    assert.equal(pending.get('f1120s:22')?.estimate, undefined);
    const fixed = saveOfficers(before, { rows: [officer], elsewhere: '0', reviewed: true });
    const review = previewOpeningRefresh(fixed, later);
    assert.ok(review.token, review.message);
    const refreshed = applyOpeningRefresh(fixed, later, review.token);
    assert.equal(refreshed.businessOpening?.pendingOfficerBasis, undefined);
    assert.equal(refreshed.business.grossReceiptsCents, 100000);
    assert.equal(boxes(refreshed).get('f7203:1')?.columns.finalCents, 59990000);
    assert.equal(boxes(refreshed).get('f7203:1')?.estimate, undefined);
  });
});
