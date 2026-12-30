import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addAsset } from '../src/return-workspace/edits.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { addOwner } from '../src/return-workspace/more-edits.ts';
import { saveBusinessAmounts } from '../src/return-workspace/business-fields.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const original = addOwner(saveBusinessAmounts(emptyReturnWorkspace('1120-S', 2025), {
  gross: '140', aaa: '20',
}), { name: 'Owner', ownershipPercent: '100', stockBasis: '100', debtBasis: '0' });
const later = saveBusinessAmounts(rollForwardWorkspace(original), { gross: '480' });
const revised = saveBusinessAmounts(original, { gross: '185' });

function refresh(prior: ReturnWorkspace, saved: ReturnWorkspace) {
  const review = previewOpeningRefresh(prior, saved);
  assert.equal(review.status, 'review', review.message);
  assert.ok(review.token && review.changes.length);
  const next = applyOpeningRefresh(prior, saved, review.token);
  assert.equal(previewOpeningRefresh(prior, next).status, 'current');
  return next;
}

describe('Business opening changes after corrections', () => {
  it('retains later receipts, reviews prior basis and AAA, and binds approval to both versions', () => {
    const saved = JSON.parse(JSON.stringify(later)) as ReturnWorkspace;
    assert.equal(previewOpeningRefresh(original, saved).status, 'current');
    const next = refresh(revised, saved);
    assert.equal(next.business.grossReceiptsCents, 48000);
    assert.equal(next.business.owners[0]?.beginningStockBasisCents, 28500);
    assert.equal(next.business.scheduleM2?.beginningAaaCents, 20500);
    const token = previewOpeningRefresh(revised, saved).token!;
    assert.throws(() => applyOpeningRefresh(revised, saveBusinessAmounts(saved, { gross: '481' }), token));
    assert.throws(() => applyOpeningRefresh(saveBusinessAmounts(revised, { gross: '190' }), saved, token));
    assert.equal(previewOpeningRefresh(revised, saveBusinessAmounts(saved, { aaa: '2' })).status, 'blocked');
    assert.equal(previewOpeningRefresh(revised, { ...saved, businessOpening: undefined }).status, 'blocked');
  });

  it('carries corrected partner basis and L while preserving ending cash and current distributions', () => {
    const start = addOwner(emptyReturnWorkspace('1065', 2025), {
      name: 'Partner', ownershipPercent: '100', outsideBasis: '210',
    });
    const first = { ...start, business: { ...start.business, scheduleLEnding: { cashCents: 21000, partnersCapitalCents: 21000 } } };
    const roll = rollForwardWorkspace(first);
    const saved = { ...roll, business: { ...roll.business, scheduleLEnding: { cashCents: 40000 },
      owners: roll.business.owners.map(owner => ({ ...owner, distributionsCents: 900 })) } };
    const changed = saveBusinessAmounts({ ...first, business: { ...first.business,
      scheduleLEnding: { cashCents: 21500, partnersCapitalCents: 21500 } } }, { gross: '5' });
    const next = refresh(changed, saved);
    assert.equal(next.business.scheduleLBeginning?.cashCents, 21500);
    assert.equal(next.business.scheduleLEnding?.cashCents, 40000);
    assert.equal(next.business.owners[0]?.beginningOutsideBasisCents, 21500);
    assert.equal(next.business.owners[0]?.distributionsCents, 900);
    assert.equal(previewOpeningRefresh(changed, { ...saved, business: { ...saved.business, owners: [] } }).status, 'blocked');
  });

  it('carries new equipment, protecting any later-year sale or reused asset number', () => {
    const machine = { description: 'Machine', placedInService: '2025-03-03', acquisitionDate: '2025-03-03', cost: '80', recoveryYears: '5', activity: 'business' };
    const amended = addAsset(original, machine);
    const next = refresh(amended, later);
    assert.equal(next.assets[0]?.description, 'Machine');
    const laterPurchase = addAsset(later, { ...machine, description: 'Second', placedInService: '2026-03-12', acquisitionDate: '2026-03-12' });
    assert.equal(previewOpeningRefresh(amended, laterPurchase).status, 'blocked');
    const sold = { ...next, assets: next.assets.map(asset => ({ ...asset, disposed: true, dateSold: '2026-10-10' })) };
    assert.equal(previewOpeningRefresh(original, sold).status, 'blocked');
    assert.equal(refresh(original, next).assets.length, 0);
  });
});
