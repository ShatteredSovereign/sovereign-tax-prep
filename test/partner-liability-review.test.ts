import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { saveBusinessAmounts, selectOwner } from '../src/return-workspace/business-fields.ts';
import { addDisposition } from '../src/return-workspace/edits.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOwner, saveScheduleL } from '../src/return-workspace/more-edits.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { workspaceReview } from '../src/return-workspace/workspace-review.ts';
import { BUSINESS_CLIENT } from '../src/ui/business-client.ts';
import { incomeFields, ownerFields } from '../src/ui/business-workpapers.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';

const base = emptyReturnWorkspace('1065', 2025);
const owner = { name: 'Alder', ownershipPercent: '100', outsideBasis: '150', openingCapital: '100' };
const income = saveBusinessAmounts(base, { gross: '80', book: '80', bookReviewed: true });
const withDebt = { ...owner, beginningRecourse: '50', recourse: '30' };
const allocated = addOwner(income, withDebt);
const start = saveScheduleL(allocated, 'beginning', { cash: '150', mortgages: '50', partnersCapital: '100' });
const end = saveScheduleL(start, 'ending', { cash: '210', mortgages: '30', partnersCapital: '180' });
const closed = saveBusinessAmounts(end, { debtStart: '50', debtEnd: '30', taxBasis: true });

function reopened(ws: ReturnWorkspace): ReturnWorkspace {
  return JSON.parse(JSON.stringify(ws)) as ReturnWorkspace;
}

function view(ws: ReturnWorkspace) {
  const { boxes, tieOut } = buildLiveGovernmentFormWorkstation(ws);
  const rows = new Map(boxes.map(row => [row.boxId, row]));
  const checks = new Map(tieOut.checks.map(row => [row.checkId, row]));
  const amounts = (...keys: string[]) => keys.map(key => {
    const row = rows.get(key);
    assert.ok(row, key);
    return row.unsupported ? null : row.columns.finalCents;
  });
  return { amounts, checks };
}

describe('Partner cash distributions', () => {
  it('does not reinterpret a legacy blank as an explicit zero on opening or rollover', () => {
    const saved = addOwner(saveBusinessAmounts(income, { dist: '25' }), owner);
    const owners = saved.business.owners.map(item => ({ ...item, distributionsCents: 0, explicitLiabilityZeros: undefined }));
    const legacy = reopened({ ...saved, business: { ...saved.business, owners } });
    const later = rollForwardWorkspace(saved);
    const grid = buildLiveGovernmentFormWorkstation(legacy);
    assert.equal(grid.boxes.length, 0);
    assert.match(grid.tieOut.checks[0]?.detail ?? '', /older distribution zero/i);
    assert.equal(workspaceReview(legacy, false).business.owners[0]?.reviewDistribution, true);
    assert.throws(() => rollForwardWorkspace(legacy), /incomplete/);
    assert.equal(previewOpeningRefresh(legacy, later).status, 'blocked');
    const edit = { ...owner, index: 0, distributions: '' };
    for (const confirmDistribution of [undefined, false, 'true', 1]) {
      assert.throws(() => addOwner(legacy, { ...edit, confirmDistribution }), /confirm your choice/);
    }
    assert.throws(() => addOwner(legacy, { ...owner, index: 0, confirmDistribution: true }), /confirm your choice/);
    const accepted = reopened(addOwner(legacy, { ...edit, confirmDistribution: true }));
    assert.equal(workspaceReview(accepted, true).business.owners[0]?.reviewDistribution, false);
    const lines = ['f1065M2:6a', 'f1065K1:19A', 'partnerBasis:9'];
    assert.deepEqual(view(accepted).amounts(...lines), [2500, 2500, 20500]);
    assert.equal(rollForwardWorkspace(accepted).business.owners[0]?.beginningOutsideBasisCents, 20500);
    assert.equal(previewOpeningRefresh(accepted, later).status, 'current');
    const zero = reopened(addOwner(legacy, { ...edit, confirmDistribution: true, distributions: '0' }));
    assert.deepEqual(view(zero).amounts(...lines), [0, 0, 23000]);
    assert.equal(view(zero).checks.get('owner-draws')?.differenceCents, 2500);
    assert.equal(legacy.business.owners[0]?.distributionsCents, 0);
    assert.equal(legacy.business.owners[0]?.explicitLiabilityZeros, undefined);
  });

  it('keeps each older owner pending independently and leaves unambiguous legacy totals alone', () => {
    const half = { ...owner, ownershipPercent: '50' };
    const saved = addOwner(addOwner(income, half), { ...half, name: 'Elm' });
    const owners = saved.business.owners.map(item => ({ ...item, distributionsCents: 0, explicitLiabilityZeros: undefined }));
    const old = reopened({ ...saved, business: { ...saved.business, owners } });
    assert.deepEqual(view(old).amounts('f1065K1:19A'), [0]);
    const conflict = saveBusinessAmounts(old, { dist: '7.01' });
    const edit = { ...half, distributions: '', confirmDistribution: true };
    const one = reopened(addOwner(conflict, { ...edit, index: 0 }));
    assert.equal(view(one).checks.has('draft'), true);
    const both = reopened(addOwner(one, { ...edit, index: 1, name: 'Elm' }));
    assert.deepEqual(view(both).amounts('f1065K1:19A', 'f1065M2:6a'), [350, 701]);
    const actual = addOwner(conflict, { ...edit, index: 0, distributions: '7.01' });
    assert.deepEqual(view(actual).amounts('f1065K1:19A', 'f1065M2:6a'), [701, 701]);
    const corporation = addOwner(saveBusinessAmounts(emptyReturnWorkspace('1120-S', 2025), { dist: '7.01' }),
      { ...owner, stockBasis: '100', distributions: '0' });
    assert.equal(view(corporation).checks.has('draft'), false);
    assert.equal(workspaceReview(corporation, true).business.owners[0]?.reviewDistribution, false);
  });

  it('uses explicit zero across K, K-1, M-2 and outside basis, then restores allocation only after clearing it', () => {
    const fallback = saveBusinessAmounts(income, { dist: '25' });
    const zero = reopened(addOwner(fallback, { ...owner, distributions: '$0' }));
    const grid = view(zero);
    const ids = ['f1065K:19a', 'f1065K1:19A', 'f1065K1:L-withdrawn', 'f1065M2:6a', 'partnerBasis:5', 'partnerBasis:9'];
    assert.deepEqual(grid.amounts(...ids), [0, 0, 0, 0, 0, 23000]);
    assert.equal(grid.checks.get('owner-draws')?.differenceCents, 2500);
    assert.match(view(rollForwardWorkspace(zero)).checks.get('prior-close')?.detail ?? '', /Owner distributions/);
    const cleared = reopened(addOwner(zero, { ...owner, index: 0, distributions: ' ' }));
    assert.deepEqual(view(cleared).amounts(...ids), [2500, 2500, 2500, 2500, 2500, 20500]);
    assert.equal(view(cleared).checks.has('owner-draws'), false);
  });

  it('keeps actual cash separate from debt reductions for each owner and preserves penny allocations', () => {
    const fallback = saveBusinessAmounts(income, { dist: '7.01' });
    const half = { ...owner, ownershipPercent: '50' };
    const both = addOwner(addOwner(fallback, half), { ...half, name: 'Elm' });
    const first = selectOwner(both, { index: 0 });
    assert.deepEqual(view(first).amounts('f1065K1:19A', 'f1065M2:6a'), [351, 701]);
    const zero = addOwner(both, { ...half, index: 0, distributions: '0' });
    assert.deepEqual(view(selectOwner(zero, { index: 1 })).amounts('f1065K1:19A', 'f1065M2:6a'), [0, 0]);
    const actual = addOwner(zero, { ...half, index: 1, name: 'Elm', distributions: '15', beginningRecourse: '4', recourse: '0' });
    assert.deepEqual(view(actual).amounts('f1065K1:19A', 'f1065K1:19D', 'f1065K:19a', 'f1065M2:6a'), [1500, 400, 1900, 1500]);
  });
});

describe('Partner shares and allocation evidence', () => {
  it('leaves unsupported debt changes pending while preserving independent capital and cash rows', () => {
    const debt = ['f1065K:19a', 'f1065K1:19D', 'partnerBasis:8', 'partnerBasis:9'];
    for (const share of [
      { beginningRecourse: '50', recourse: '' }, { beginningNonrecourse: '50' },
      { beginningQualified: '50' }, { qualifiedNonrecourse: '50' }, { recourse: '50' },
    ]) {
      const ws = reopened(addOwner(income, { ...owner, distributions: '4', ...share }));
      const grid = view(ws);
      assert.deepEqual(grid.amounts(...debt, 'f1065K1:19A', 'f1065K1:L-end'), [null, null, null, null, 400, 17600]);
      assert.match(grid.checks.get('partner-shares')?.detail ?? '', /confirmed zero/);
      assert.throws(() => rollForwardWorkspace(ws), /both liability shares/);
    }
    const old = addOwner(emptyReturnWorkspace('1065', 2024), { ...owner, beginningRecourse: '50' });
    assert.deepEqual(view(old).amounts('f1065K1:19A'), [null]);
    const emptyClose = saveBusinessAmounts(old, { debtEnd: '0' });
    assert.equal(view(emptyClose).checks.get('partner-liabilities')?.passed, false);
    const repaid = addOwner(income, { ...owner, beginningRecourse: '50', recourse: '0' });
    assert.deepEqual(view(reopened(repaid)).amounts(...debt), [5000, 5000, 5000, 18000]);
    assert.deepEqual(view(base).amounts('f1065K:14a', 'f1065K:19a', 'f1065K:19b'), [null, null, null]);
  });

  it('checks both assigned amounts and never assumes the full book liability is allocable', () => {
    const a = 'partner-liabilities-beginning';
    const b = 'partner-liabilities';
    for (const id of [a, b]) {
      assert.equal(view(end).checks.get(id)?.passed, false);
      assert.equal(view(closed).checks.get(id)?.passed, true);
    }
    const wrong = saveBusinessAmounts(closed, { debtStart: '49.99', debtEnd: '31' });
    const checks = view(wrong).checks;
    assert.equal(checks.get(a)?.differenceCents, 1);
    assert.equal(checks.get(b)?.differenceCents, -100);
    const extra = saveScheduleL(closed, 'ending', { cash: '215', mortgages: '30', accountsPayable: '5', partnersCapital: '180' });
    const books = b + '-books';
    assert.equal(view(extra).checks.get(b)?.differenceCents, 0);
    assert.equal(view(extra).checks.get(books)?.passed, false);
    const review = { debtEnd: '30', endingDebtExplanation: 'Accrued expense excluded per reconciliation' };
    const explained = reopened(saveBusinessAmounts(extra, review));
    assert.equal(view(explained).checks.get(books)?.passed, true);
    assert.match(view(explained).checks.get(books)?.detail ?? '', /Accrued expense/);
    assert.equal(rollForwardWorkspace(explained).businessOpening?.warnings, undefined);
    const revised = saveScheduleL(explained, 'ending', { cash: '216', mortgages: '30', accountsPayable: '6', partnersCapital: '180' });
    assert.equal(view(revised).checks.get(books)?.passed, false);
    assert.equal(view(saveBusinessAmounts(revised, { gross: '80' })).checks.get(books)?.passed, false);
    const reposted = reopened(saveBusinessAmounts(revised, { ...review, gross: '81' }));
    assert.equal(view(reposted).checks.get(books)?.passed, false);
    assert.equal(view(reposted).checks.get(books)?.differenceCents, -600);
    assert.equal(reposted.business.endingDebtExplanation, review.endingDebtExplanation);
    for (const stale of [-500, '–600', true, '-600', 600]) {
      assert.equal(view(saveBusinessAmounts(reposted, { ...review, reviewEndingDifferenceCents: stale })).checks.get(books)?.passed, false);
    }
    const confirmed = reopened(saveBusinessAmounts(reposted, { ...review, reviewEndingDifferenceCents: -600 }));
    assert.equal(view(confirmed).checks.get(books)?.passed, true);
    assert.equal(view(saveBusinessAmounts(confirmed, review)).checks.get(books)?.passed, true);
    const revisedNote = saveBusinessAmounts(reposted, { debtEnd: '30', endingDebtExplanation: 'Adjusted accrued expenses excluded' });
    assert.equal(view(revisedNote).checks.get(books)?.passed, true);
    assert.equal(view(saveBusinessAmounts(revised, { debtEnd: '' })).checks.get(b)?.passed, false);
  });

  it('requires review of an old default zero without changing the saved amounts or assuming a repayment', () => {
    const prior = { ...owner, beginningNonrecourse: '50', nonrecourse: '0' };
    const saved = addOwner(income, prior);
    const owners = saved.business.owners.map(item => ({ ...item, explicitLiabilityZeros: undefined }));
    const legacy = reopened({ ...saved, business: { ...saved.business, owners } });
    const grid = view(legacy);
    assert.deepEqual(grid.amounts('f1065K1:19D', 'partnerBasis:9'), [null, null]);
    assert.match(grid.checks.get('partner-shares')?.detail ?? '', /older return/);
    assert.throws(() => rollForwardWorkspace(legacy), /liability shares/);
    const confirmed = reopened(addOwner(legacy, { ...prior, index: 0 }));
    assert.deepEqual(view(confirmed).amounts('f1065K1:19D', 'partnerBasis:9'), [5000, 18000]);
    assert.equal(legacy.business.owners[0]?.nonrecourseLiabilitiesShareCents, 0);
  });

  it('rejects malformed evidence atomically and keeps the other form out of partner review', () => {
    for (const invalid of ['-', '$', '0.001', '-1', '9\u200b9', Infinity, {}, []]) {
      assert.throws(() => saveBusinessAmounts(closed, { debtStart: '51', debtEnd: invalid }));
      assert.throws(() => addOwner(income, { ...owner, recourse: invalid }));
    }
    assert.equal(closed.business.beginningAllocableDebtCents, 5000);
    const ignored = saveBusinessAmounts(emptyReturnWorkspace('1120-S', 2025), { debtStart: '12', debtEnd: '15' });
    assert.equal(ignored.business.endingAllocableDebtCents, undefined);
    assert.equal(view(ignored).checks.has('partner-liabilities'), false);
    const zero = reopened(saveBusinessAmounts(addOwner(income, owner), { debtStart: '0', debtEnd: '$0' }));
    assert.equal(view(zero).checks.get('partner-liabilities')?.rightCents, 0);
  });

  it('binds reviewer controls and displays confirmed zeros without writing into absent fields', () => {
    assert.match(incomeFields(), /data-dollar="beginningAllocableDebtCents" name="debtStart"/);
    assert.match(incomeFields(), /rw-b-endingDebtExplanation/);
    assert.match(ownerFields(), /both shares/);
    const keys = ['distributionsCents', 'recourseLiabilitiesShareCents', 'beginningNonrecourseLiabilitiesShareCents', 'endingAllocableDebtCents'];
    const fields = keys.map(dollar => ({ value: '', dataset: { dollar } }));
    const document = { querySelectorAll: () => fields };
    const values = Object.fromEntries(keys.map(key => [key, 0]));
    const script = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + BUSINESS_CLIENT + "\nrwWriteFields('wp-owner', values);");
    script.runInNewContext({ document, values });
    assert.deepEqual(fields.map(field => field.value), keys.map(() => '0.00'));
    script.runInNewContext({ document, values: {} });
    assert.deepEqual(fields.map(field => field.value), keys.map(() => ''));
  });
});

describe('Partner opening review and subsequent corrections', () => {
  it('keeps an unclassified sale warning on both entity types until the prior acquisition is completed and reviewed', () => {
    const sale = { description: 'Bench', dateSold: '2025-04-02', proceeds: '30', cost: '90', accumulated: '90' };
    for (const form of ['1065', '1120-S'] as const) {
      const prior = addOwner(emptyReturnWorkspace(form, 2025), { ...owner, stockBasis: '80' });
      const proceeds = saveBusinessAmounts(prior, { book: '30', bookReviewed: true });
      const missing = addDisposition(proceeds, { ...sale, acquisitionDateUnavailable: true });
      const next = reopened(saveBusinessAmounts(rollForwardWorkspace(missing), { gross: '14' }));
      assert.match(view(next).checks.get('prior-close')?.detail ?? '', /Missing acquisition date/);
      const corrected = addDisposition(missing, { ...sale, editDisposition: missing.dispositions[0]?.dispositionId, acquisitionDate: '2022-06-20' });
      const preview = previewOpeningRefresh(corrected, next);
      assert.equal(preview.status, 'review', preview.message);
      assert.ok(preview.token);
      const saved = applyOpeningRefresh(corrected, next, preview.token);
      assert.equal(saved.business.grossReceiptsCents, 1400);
      assert.equal(view(saved).checks.has('prior-close'), false);
      assert.equal(previewOpeningRefresh(corrected, saved).status, 'current');
    }
  });

  it('blocks refresh when prior shares become incomplete or a later-year opening was independently edited', () => {
    const later = rollForwardWorkspace(closed);
    const pending = addOwner(closed, { ...withDebt, index: 0, recourse: '' });
    const blocked = previewOpeningRefresh(pending, later);
    assert.equal(blocked.status, 'blocked');
    assert.equal(blocked.token, undefined);
    const updated = addOwner(closed, { ...withDebt, index: 0, recourse: '32' });
    const edited = addOwner(later, { ...owner, index: 0, beginningRecourse: '25', recourse: '16' });
    assert.equal(previewOpeningRefresh(updated, edited).status, 'blocked');
    const original = addOwner(later, { ...owner, index: 0, openingCapital: '180', outsideBasis: '210', beginningRecourse: '30', recourse: '16' });
    const review = previewOpeningRefresh(updated, original);
    assert.equal(review.status, 'review', review.message);
    assert.ok(review.token);
    const saved = applyOpeningRefresh(updated, original, review.token);
    assert.equal(saved.business.owners[0]?.beginningRecourseLiabilitiesShareCents, 3200);
    assert.equal(saved.business.owners[0]?.recourseLiabilitiesShareCents, 1600);
    assert.match(view(saved).checks.get('prior-close')?.detail ?? '', /Ending partner liabilities/);
  });

  it('leaves the new closing amounts blank and protects later entries when a prior difference is resolved', () => {
    const later = reopened(rollForwardWorkspace(end));
    const first = later.business.owners[0];
    assert.equal(first?.beginningRecourseLiabilitiesShareCents, 3000);
    assert.equal(first?.recourseLiabilitiesShareCents, undefined);
    assert.deepEqual(view(later).amounts('f1065K1:19D', 'partnerBasis:9'), [null, null]);
    const script = new Script(BUSINESS_CLIENT + '\nrwOpeningMessage(ws);');
    assert.match(script.runInNewContext({ ws: later }) as string, /Review the prior close.*partner liabilities/);
    const edited = addOwner(later, { ...owner, index: 0, openingCapital: '180', outsideBasis: '210',
      beginningRecourse: '30', recourse: '15', distributions: '9' });
    const saved = saveBusinessAmounts(edited, { gross: '91', debtStart: '30', debtEnd: '15' });
    const review = previewOpeningRefresh(closed, saved);
    assert.equal(review.status, 'review', review.message);
    const token = review.token;
    assert.ok(token);
    assert.throws(() => applyOpeningRefresh(closed, saveBusinessAmounts(saved, { gross: '92' }), token));
    const refreshed = applyOpeningRefresh(closed, saved, token);
    assert.equal(view(refreshed).checks.get('prior-close'), undefined);
    assert.deepEqual(view(refreshed).amounts('f1065K1:19A', 'f1065K1:19D', 'partnerBasis:9'), [900, 1500, 27700]);
    assert.equal(previewOpeningRefresh(closed, refreshed).status, 'current');
  });
});
