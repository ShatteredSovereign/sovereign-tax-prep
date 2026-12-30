/** Keep the return override visible without inventing a per-asset depreciation allocation. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import {
  addAsset, addDisposition, emptyReturnWorkspace, previewOpeningRefresh, rollForwardWorkspace, workspaceReview,
} from '../src/return-workspace/actions.ts';
import { saveBusinessAmounts } from '../src/return-workspace/business-fields.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { ASSET_CLIENT } from '../src/ui/asset-client.ts';
import { BUSINESS_CLIENT } from '../src/ui/business-client.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';

const machine = {
  description: 'Press', placedInService: '2025-06-01', acquisitionDate: '2025-05-30', cost: '10000', recoveryYears: '5',
};
const corp = emptyReturnWorkspace('1120-S', 2025);
const press = addAsset(corp, machine);
const prior = addAsset(corp, {
  ...machine, placedInService: '2024-03-01', acquisitionDate: '2024-02-15', priorAccumulated: '2000', electOutOfBonus: true,
});
const sale = { assetId: 'asset-1', dateSold: '2025-08-01', proceeds: '8000' };
const conflict = saveBusinessAmounts(addDisposition(prior, sale), { dep: '0' });

function review(ws: ReturnWorkspace) {
  const { boxes, tieOut } = buildLiveGovernmentFormWorkstation(ws);
  const net = boxes.find(b => b.formId === 'f4562' && b.line === '22')?.columns.finalCents;
  return { boxes, tieOut, net, check: tieOut.checks.find(c => c.checkId === 'depreciation-register') };
}

describe('Manual depreciation and the asset register', () => {
  it('retains even an explicit zero but blocks a contradictory opening and a later refresh', () => {
    const override = saveBusinessAmounts(press, { dep: '0' });
    const { net, check } = review(override);
    assert.equal(net, 0);
    assert.equal(check?.passed, false);
    assert.equal(check?.leftCents, 0);
    assert.equal(check?.rightCents, 1_000_000);
    assert.equal(check?.differenceCents, -1_000_000);
    assert.match(check?.detail ?? '', /\$0\.00.*\$10,000\.00.*Business amounts/);
    assert.throws(() => rollForwardWorkspace(override), /depreciation override/i);
    const corrected = saveBusinessAmounts(override, { dep: '' });
    const saved = rollForwardWorkspace(corrected);
    assert.equal(saved.assets[0]?.priorAccumulatedCents, 1_000_000);
    const blocked = previewOpeningRefresh(override, saved);
    assert.equal(blocked.status, 'blocked');
    assert.equal(blocked.token, undefined);
    assert.match(blocked.message, /depreciation override/i);
    assert.equal(previewOpeningRefresh(corrected, saved).status, 'current');
  });

  it('guards legacy nonzero overrides to the cent without inventing a register outside the editor', () => {
    const legacy = { ...press, business: { ...press.business, depreciationForm4562Cents: 999_999 } };
    assert.equal(review(legacy).check?.differenceCents, -1);
    assert.throws(() => rollForwardWorkspace(legacy), /depreciation override/i);
    const outside = saveBusinessAmounts(corp, { dep: '150' });
    const deferred = addAsset(outside, { ...machine, deferDepreciation: true });
    for (const ws of [outside, deferred]) {
      assert.equal(review(ws).check, undefined);
      assert.equal(review(ws).net, 15000);
      assert.equal(rollForwardWorkspace(ws).assets[0]?.priorAccumulatedCents ?? 0, 0);
    }
  });

  it('compares 1065 net plus elsewhere with the register, separately from Section 179', () => {
    const ws = addAsset(emptyReturnWorkspace('1065', 2025), { ...machine, section179: '2000' });
    const split = saveBusinessAmounts(ws, { dep: '7500', elsewhere: '500', '179': '400' });
    assert.equal(review(split).net, 800_000);
    assert.equal(review(split).check, undefined);
    assert.equal(rollForwardWorkspace(split).assets[0]?.priorAccumulatedCents, 1_000_000);
    const over = saveBusinessAmounts(split, { dep: '8000' });
    assert.equal(review(over).check?.differenceCents, 50000);
    assert.throws(() => rollForwardWorkspace(over), /depreciation override/i);
    const outside = saveBusinessAmounts(over, { dep: '' });
    assert.equal(review(outside).net, 850_000);
    assert.equal(review(outside).check, undefined);
    assert.equal(rollForwardWorkspace(outside).assets[0]?.priorAccumulatedCents, 1_000_000);
  });

  it('recomputes at sale before checking the override and withholds a conflicting saved linked sale', () => {
    const fullYear = saveBusinessAmounts(prior, { dep: '3200' });
    assert.equal(review(fullYear).check, undefined);
    assert.throws(() => addDisposition(fullYear, sale), /depreciation override/i);
    assert.equal(fullYear.dispositions.length, 0);
    const sold = addDisposition(saveBusinessAmounts(prior, { dep: '1600' }), sale);
    assert.equal(sold.dispositions[0]?.accumulatedDepreciationCents, 360_000);
    assert.equal(review(sold).net, 160_000);
    const blocked = review(conflict);
    assert.equal(blocked.boxes.length, 0);
    assert.match(blocked.tieOut.checks[0]?.detail ?? '', /depreciation override/i);
    assert.throws(() => rollForwardWorkspace(conflict), /incomplete/);
    const cleared = saveBusinessAmounts(conflict, { dep: '' });
    assert.equal(review(cleared).net, 160_000);
    assert.equal(rollForwardWorkspace(cleared).assets.length, 0);
  });

  it('ignores hidden business fields for an individual return', () => {
    const individual = addAsset(emptyReturnWorkspace('1040', 2025), machine);
    const ws = { ...individual, business: conflict.business };
    assert.equal(review(ws).check, undefined);
    assert.equal(rollForwardWorkspace(ws).assets[0]?.priorAccumulatedCents, 1_000_000);
  });
});

it('warns on the affected workpapers and forms, hides draft gains and clears the warning on a client switch', () => {
  const attr = 'data-account-check="depreciation-register"';
  const sheets = renderIrsBusinessAndInvestmentHtml().split('</article>');
  for (const id of ['wp-4562', 'wp-4797', 'wp-biz', 'f4562', 'f4797']) {
    assert.ok(sheets.some(sheet => sheet.includes('data-form-sheet="' + id + '"') && sheet.includes(attr)), id);
  }
  const status = { dataset: { accountCheck: 'depreciation-register' }, closest: () => null, textContent: '' };
  const list = { innerHTML: '' };
  const document = {
    getElementById: (id: string) => id === 'rw-d-list' ? list : {},
    querySelector: () => null,
    querySelectorAll: (selector: string) => selector.includes('data-account-check') ? [status] : [],
  };
  const paint = new Script(ASSET_CLIENT + BUSINESS_CLIENT + '\n(function (ws) { rwRenderSales(ws); if (ws.form !== "1040") rwPaintAccounts(ws); })')
    .runInNewContext({ document, gfState: { data: review(conflict) }, esc: String }) as (ws: unknown) => void;
  paint(workspaceReview(conflict, false));
  assert.match(status.textContent, /depreciation override/i);
  assert.match(list.innerHTML, /Resolve the draft/);
  assert.doesNotMatch(list.innerHTML, /<strong>/);
  paint(workspaceReview(emptyReturnWorkspace('1040', 2025), true));
  assert.equal(status.textContent, '');
});
