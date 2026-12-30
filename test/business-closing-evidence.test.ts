/** Older saved owners and unresolved officer evidence must survive a year change honestly. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveBusinessAmounts, saveOfficers } from '../src/return-workspace/business-fields.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOwner } from '../src/return-workspace/more-edits.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { workspaceReview } from '../src/return-workspace/workspace-review.ts';

const original = { name: 'Evergreen', tin: '', ownershipBps: 10000, capitalContributionsCents: 0 };

function check(ws: ReturnWorkspace, id: string) {
  return buildLiveGovernmentFormWorkstation(ws).tieOut.checks.find(c => c.checkId === id);
}

describe('Legacy owner evidence on an existing return', () => {
  for (const [form, basis, k1] of [['1120-S', 'f7203:15', 'f1120sK1:1'], ['1065', 'partnerBasis:9', 'f1065K1:1']] as const) {
    it('does not use a zero contribution as opening basis on ' + form, () => {
      const start = saveBusinessAmounts(emptyReturnWorkspace(form, 2025), { gross: '7000' });
      const ws = { ...start, business: { ...start.business, owners: [original] } };
      const live = buildLiveGovernmentFormWorkstation(ws);
      assert.equal(check(ws, 'missing-basis')?.passed, false);
      assert.equal(workspaceReview(ws, true).business.owners[0]?.basisPending, true);
      assert.equal('basisPending' in original, false);
      assert.equal(live.boxes.find(b => b.boxId === k1)?.columns.finalCents, 700000);
      assert.equal(live.boxes.find(b => b.boxId === basis)?.unsupported, true);
      assert.throws(() => rollForwardWorkspace(ws), /opening basis/);
      const fixed = addOwner(ws, { index: 0, name: original.name, ownershipPercent: '100', stockBasis: '0', outsideBasis: '0' });
      assert.equal(check(fixed, 'missing-basis'), undefined);
      const rolled = rollForwardWorkspace(fixed).business.owners[0];
      assert.equal(form === '1065' ? rolled?.beginningOutsideBasisCents : rolled?.beginningStockBasisCents, 700000);
    });
  }

  it('rejects an unconfirmed debt basis on a legacy note even when the old review flag says complete', () => {
    const start = emptyReturnWorkspace('1120-S', 2025);
    const owner = { ...original, beginningLoanBalanceCents: 500, beginningStockBasisCents: 0, basisPending: false };
    const ws = { ...start, business: { ...start.business, owners: [owner] } };
    assert.equal(check(ws, 'missing-basis')?.passed, false);
    assert.throws(() => rollForwardWorkspace(ws), /opening basis/);
  });
});

describe('Outstanding Form 1125-E evidence', () => {
  const prior = saveBusinessAmounts(emptyReturnWorkspace('1120-S', 2025), { gross: '600000' });
  const officer = { name: 'Officer One', lastFour: '0001', time: '100', common: '100', preferred: '0', compensation: '100' };
  const sheet = { rows: [officer], elsewhere: '0', reviewed: true };

  it('preserves null and zero differences when officer evidence is incomplete', () => {
    const unreviewed = saveOfficers(prior, { ...sheet, reviewed: false });
    for (const [ws, difference] of [[prior, null], [unreviewed, 0]] as const) {
      const unresolved = check(ws, 'officer-compensation');
      assert.equal(unresolved?.passed, false);
      assert.equal(unresolved?.differenceCents, difference);
      const later = rollForwardWorkspace(ws);
      assert.match(later.businessOpening?.warnings?.join(' ') ?? '', /1125-E/);
      assert.match(check(later, 'prior-close')?.detail ?? '', /officer/i);
      assert.equal(later.business.officers, undefined);
    }
  });

  it('clears the prior evidence warning after a reviewed refresh and keeps later receipts', () => {
    const next = saveBusinessAmounts(rollForwardWorkspace(prior), { gross: '345' });
    const fixed = saveOfficers(prior, sheet);
    assert.equal(check(fixed, 'officer-compensation')?.passed, true);
    const preview = previewOpeningRefresh(fixed, next);
    assert.equal(preview.status, 'review', preview.message);
    assert.ok(preview.token);
    const corrected = applyOpeningRefresh(fixed, next, preview.token);
    assert.equal(check(corrected, 'prior-close'), undefined);
    assert.equal(corrected.business.grossReceiptsCents, 34500);
  });
});
