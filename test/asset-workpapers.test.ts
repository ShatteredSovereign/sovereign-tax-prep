import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addAsset, addDisposition, emptyReturnWorkspace, rollForwardWorkspace, saveSupportAmounts, upsertScheduleC, upsertScheduleEProperty } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { rentalShare } from '../src/federal/rental-assets.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

const ws = emptyReturnWorkspace('1040', 2025);
const asset = { description:'Cabinet', cost:'5000', placedInService:'2025-02-01', recoveryYears:'5', electOutOfBonus:true };
const rental = { propertyAddress:'North', rents:'200', expenses:'0', passive:true, activeParticipation:false };
function amounts(workspace: ReturnWorkspace) {
  const live = buildLiveGovernmentFormWorkstation(workspace);
  return new Map(live.boxes.map((box) => [box.boxId, box.columns.finalCents]));
}

describe('asset register and linked properties', () => {
  it('allocates days once and limits passive depreciation without reducing Schedule C', () => {
    const property = upsertScheduleEProperty(ws, { ...rental, rentalDays:'90', personalDays:'10', directExpenses:'100' });
    const second = upsertScheduleEProperty(property, { ...rental, propertyAddress:'South', rents:'600', passive:false });
    const posted = addAsset(second, { ...asset, activity:'schedule-e', propertyId:'North' });
    const rows = amounts(posted);
    assert.equal(rows.get('schE:3'), 80000);
    assert.equal(rows.get('schE:20'), 100000);
    assert.equal(rows.get('schE:26'), 60000);
    assert.equal(rows.get('schC:31'), 0);
    assert.equal(rows.get('f4562:22'), 90000);
    const next = rollForwardWorkspace(posted);
    assert.equal(next.individual.passiveActivityLossCarryforwardCents, 80000);
    assert.equal(next.assets[0]?.priorAccumulatedCents, 100000);
    assert.equal(next.individual.scheduleEProperties[0]?.rentsReceivedCents, 0);
    assert.equal(next.individual.scheduleEProperties[0]?.personalDays, undefined);
  });
  it('requires correct rental identification, days and expense sources', () => {
    assert.equal(rentalShare(2001,{rentalDays:10,personalDays:10}), 1001);
    assert.throws(() => rentalShare(5,{rentalDays:1.1}), /counts/);
    assert.throws(() => rentalShare(5,{personalDays:2}), /fair value/);
    assert.throws(() => rentalShare(5,{rentalDays:101,personalDays:17}), /limitation/);
    assert.throws(() => addAsset(ws,{ ...asset, acquisitionDate:'2026-01-01' }), /acquisition/);
    assert.throws(() => addAsset(ws,{ ...asset, activity:'schedule-e' }), /property/);
    const p = upsertScheduleEProperty(ws, { ...rental, depreciation:'100' });
    assert.throws(() => addAsset(p,{ ...asset, activity:'schedule-e',propertyId:'North' }), /manual/);
    const prior = saveSupportAmounts(p, { suspendedPal:'99.99', magi:'350000' });
    const same = saveSupportAmounts(prior,{ section1256:'125' });
    assert.equal(same.individual.passiveActivityLossCarryforwardCents, 9999);
    assert.equal(same.individual.form8582?.magiCents,35000000);
  });
  it('keeps gross-only assets and computes receipts net of returns', () => {
    const biz = upsertScheduleC(ws,{ businessName:'Paper shop',grossReceipts:'3000',returnsAndAllowances:'180',operatingExpenses:'200' });
    const booked = addAsset(biz, { ...asset, deferDepreciation:true });
    const rows = amounts(booked);
    assert.equal(rows.get('schC:3'),282000);
    assert.equal(rows.get('schC:31'),262000);
    assert.equal(rows.get('f4562:22'),0);
    assert.equal(rollForwardWorkspace(booked).assets[0]?.priorAccumulatedCents,0);
  });
  it('retires sold assets and prevents a second sale or a collision after rollover', () => {
    const first = addAsset(ws,{ ...asset, placedInService:'2024-01-05',priorAccumulated:'1000' });
    const both = addAsset(first,asset);
    const sale = { assetId:'asset-1',dateSold:'2025-04-07',proceeds:'3900' };
    const posted = addDisposition(both,sale);
    assert.equal(posted.dispositions[0]?.costCents,500000);
    assert.equal(posted.dispositions[0]?.accumulatedDepreciationCents,180000);
    assert.throws(() => addDisposition(posted,sale), /unsold/);
    assert.throws(() => addDisposition(both,{ ...sale, dateSold:'2026-01-01' }), /return year/);
    const rolled = rollForwardWorkspace(posted);
    assert.equal(rolled.assets.length,1);
    assert.deepEqual(addAsset(rolled,{ ...asset, placedInService:'2026-02-01' }).assets.map((a) => a.assetId),['asset-2','asset-3']);
  });
});
