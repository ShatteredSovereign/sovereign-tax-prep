/** Synthetic corrections to the S corporation's books and business identity. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveBusinessAmounts } from '../src/return-workspace/business-fields.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { applyWorkspaceField } from '../src/return-workspace/edits.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { addOwner, saveScheduleL } from '../src/return-workspace/more-edits.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { incomeFields } from '../src/ui/business-workpapers.ts';
import { renderFullBusinessFormsHtml } from '../src/ui/irs-full-forms-html.ts';

const company = 'Sample Workshop';
const start = applyWorkspaceField(emptyReturnWorkspace('1120-S', 2025), 'business.entityName', company);
const identity = applyWorkspaceField(start, 'business.ein', '00-0000001');
const amounts = saveBusinessAmounts(identity, { gross: '80', aaa: '14', book: '80', bookReviewed: true });
const shareholder = { name: 'Evergreen', ownershipPercent: '100', stockBasis: '45', distributions: '30' };
const beginning = saveScheduleL(addOwner(amounts, shareholder), 'beginning', { cash: '250', retainedEarnings: '250' });
const prior = saveScheduleL(beginning, 'ending', { cash: '300', retainedEarnings: '300' });
const saved = saveBusinessAmounts(rollForwardWorkspace(prior), { gross: '777', equityChange: '-5', equityReason: 'Correction to opening records' });

function check(ws: ReturnWorkspace, id = 'retained-earnings') {
  return computeReturnWorkspace(ws).tieOut.checks.find(row => row.checkId === id);
}

function approve(before: ReturnWorkspace, later: ReturnWorkspace) {
  const review = previewOpeningRefresh(before, later);
  assert.equal(review.status, 'review', review.message);
  assert.ok(review.token);
  const next = applyOpeningRefresh(before, later, review.token);
  assert.equal(previewOpeningRefresh(before, next).status, 'current');
  return next;
}

describe('Business identity review', () => {
  it('previews a prior name and EIN change without identifiers, preserves the later return and binds approval to both versions', () => {
    const changed = applyWorkspaceField(prior, 'business.entityName', 'Revised Workshop');
    const amended = applyWorkspaceField(changed, 'business.ein', '00-0000002');
    const reopened = JSON.parse(JSON.stringify(saved)) as ReturnWorkspace;
    const review = previewOpeningRefresh(amended, reopened);
    assert.ok(review.token);
    assert.match(review.changes.join(' '), /entity name.*EIN/);
    assert.doesNotMatch(JSON.stringify([review, saved.businessOpening]), /Workshop|00-000000/);
    assert.throws(() => applyOpeningRefresh(changed, saved, review.token ?? ''), /review changed/);
    const next = approve(amended, reopened);
    assert.equal(next.business.entityName, amended.business.entityName);
    assert.equal(next.business.ein, amended.business.ein);
    assert.equal(next.business.grossReceiptsCents, 77700);
    assert.equal(next.business.retainedEarningsAdjustmentCents, -500);
    assert.equal(saved.business.entityName, company);
  });

  it('preserves unrelated later fields, blocks competing corrections and refuses to guess a legacy identity', () => {
    const changed = applyWorkspaceField(prior, 'business.entityName', 'Updated Workshop');
    const later = applyWorkspaceField(saved, 'business.ein', '00-0000003');
    assert.equal(approve(changed, later).business.ein, later.business.ein);
    const competing = applyWorkspaceField(later, 'business.entityName', 'Different Workshop');
    const conflict = previewOpeningRefresh(changed, competing);
    assert.equal(conflict.status, 'blocked');
    assert.match(conflict.message, /entity name changed in both years/);
    assert.equal(conflict.token, undefined);
    assert.ok(saved.businessOpening);
    const legacy = { ...saved, businessOpening: { ...saved.businessOpening, identity: undefined } };
    assert.equal(previewOpeningRefresh(prior, legacy).status, 'current');
    assert.equal(previewOpeningRefresh(changed, legacy).status, 'blocked');
    const bothCorrected = applyWorkspaceField(legacy, 'business.entityName', changed.business.entityName);
    assert.equal(previewOpeningRefresh(changed, bothCorrected).status, 'current');
  });
});

describe('Retained earnings bridge', () => {
  it('compares book income, distributions and documented signed adjustments without plugging line 24 or equating it to AAA', () => {
    assert.equal(check(prior)?.differenceCents, 0);
    assert.equal(saved.business.scheduleM2?.beginningAaaCents, 6400);
    assert.equal(saved.business.scheduleLBeginning?.retainedEarningsCents, 30000);
    const adjusted = saveBusinessAmounts(prior, { equityChange: '-6.20', equityReason: '  Book entry A  ' });
    assert.equal(adjusted.business.retainedEarningsExplanation, 'Book entry A');
    assert.equal(check(adjusted)?.differenceCents, 620);
    assert.equal(adjusted.business.scheduleLEnding?.retainedEarningsCents, 30000);
    const corrected = saveScheduleL(adjusted, 'ending', { cash: '293.80', retainedEarnings: '293.80' });
    assert.equal(check(corrected)?.differenceCents, 0);
    const rollover = rollForwardWorkspace(corrected);
    assert.equal(rollover.business.retainedEarningsAdjustmentCents, undefined);
    assert.equal(rollover.business.retainedEarningsExplanation, undefined);
    assert.equal(rollover.business.scheduleM2?.beginningAaaCents, 6400);
    assert.equal(rollover.business.scheduleLBeginning?.retainedEarningsCents, 29380);
    assert.ok(incomeFields().includes('name="equityChange"'));
    assert.ok(incomeFields().includes('id="rw-equity-reason"'));
    assert.ok(renderFullBusinessFormsHtml().includes('data-account-check="retained-earnings"'));
  });

  it('requires a valid explanation, accepts a verified zero and never shows agreement on a missing income or balance', () => {
    for (const equityReason of ['', '   ', '\u200B', 100]) {
      assert.throws(() => saveBusinessAmounts(prior, { equityChange: '1', equityReason }), /Explain/);
    }
    for (const equityChange of ['-', '$', '0.001', 'NaN']) {
      assert.throws(() => saveBusinessAmounts(prior, { equityChange, equityReason: 'Recorded entry' }));
    }
    assert.throws(() => applyWorkspaceField(prior, 'business.retainedEarningsAdjustmentCents', '2'), /adjustment/);
    const corrupt = { ...prior, business: { ...prior.business, retainedEarningsAdjustmentCents: 500 } };
    assert.match(check(corrupt)?.detail ?? '', /Explain/);
    const blank = saveBusinessAmounts(prior, { book: '' });
    assert.equal(check(blank)?.passed, false);
    assert.equal(check(blank)?.differenceCents, null);
    assert.equal(check(beginning)?.passed, false);
    assert.equal(check(saveBusinessAmounts(prior, { book: '0', equityChange: '0' }))?.rightCents, 22000);
    assert.equal(check(saveBusinessAmounts(prior, { book: '-10', equityChange: '1', equityReason: 'Entry B' }))?.rightCents, 21100);
  });

  it('keeps the prior discrepancy visible until a reviewed refresh fixes the close without replacing later amounts', () => {
    const changed = addOwner(prior, { ...shareholder, index: 0, distributions: '20' });
    assert.equal(check(changed)?.differenceCents, -1000);
    assert.equal(check(changed, 'schedule-l')?.passed, true);
    const preview = previewOpeningRefresh(changed, saved);
    assert.match(preview.changes.join(' '), /retained earnings differs by -?\$10.00/);
    const pending = approve(changed, saved);
    assert.equal(check(pending, 'prior-close')?.passed, false);
    assert.equal(pending.business.scheduleLBeginning?.retainedEarningsCents, 30000);
    assert.equal(pending.business.owners[0]?.beginningStockBasisCents, 10500);
    assert.equal(pending.business.scheduleM2?.beginningAaaCents, 7400);
    const fixed = saveScheduleL(changed, 'ending', { cash: '310', retainedEarnings: '310' });
    const finished = approve(fixed, pending);
    assert.equal(check(finished, 'prior-close'), undefined);
    assert.equal(finished.business.scheduleLBeginning?.retainedEarningsCents, 31000);
    assert.equal(finished.business.retainedEarningsAdjustmentCents, -500);
    assert.equal(finished.business.grossReceiptsCents, 77700);
  });

  it('detects a changed book-only discrepancy even when no tax opening amount changed', () => {
    const revised = saveBusinessAmounts(prior, { book: '79.99' });
    const pending = approve(revised, saved);
    assert.match(check(pending, 'prior-close')?.detail ?? '', /retained earnings/);
    assert.equal(check(approve(prior, pending), 'prior-close'), undefined);
    const missing = saveBusinessAmounts(prior, { book: '' });
    assert.match(check(approve(missing, saved), 'prior-close')?.detail ?? '', /net income per books/);
  });
});
