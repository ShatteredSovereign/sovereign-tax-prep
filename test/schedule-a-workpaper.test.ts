/** Synthetic source-to-form diagnostics. These do not run the installed desktop app. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { addW2, emptyReturnWorkspace, rollForwardWorkspace, saveItemized } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { savedYearWorkstation } from '../src/return-workspace/saved-comparison.ts';
import { changeReturnYear, loadReturnWorkspace, reopenReturn, returnContext, saveReturnWorkspace, startSavedReturn } from '../src/return-workspace/store.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';
import { renderGovernmentFormPanelHtml } from '../src/ui/government-form-panel.ts';
import { ITEMIZED_CLIENT } from '../src/ui/itemized-client.ts';
import { returnWorkspaceRoutes } from '../src/ui/return-workspace-routes.ts';

const blank = {
  medicalExpenses: '', incomeOrSalesTax: '', realEstateTax: '', personalPropertyTax: '',
  deductible1098Interest: '', eligibleCashGifts: '',
};
const example = {
  medicalExpenses: '12,345.67', incomeOrSalesTax: '$30,000', realEstateTax: '21,000', personalPropertyTax: '200',
  deductible1098Interest: '7500', eligibleCashGifts: '1200',
};

function annual(year: ReturnWorkspace['taxYear'] = 2025, wages = '100000') {
  return addW2(emptyReturnWorkspace('1040', year), {
    employerName: 'Sample employer', wages, federalWithheld: '0', medicareWages: wages, medicareWithheld: '0',
  });
}

function amounts(ws: ReturnWorkspace) {
  const { boxes } = buildLiveGovernmentFormWorkstation(ws);
  return new Map(boxes.filter(b => !b.unsupported).map(b => [b.boxId, b.columns.finalCents]));
}

describe('Annual personal itemization', () => {
  it('reconciles medical, SALT, Form 1098 and cash gifts with 1040 line 12', () => {
    const current = saveItemized(annual(), example);
    const values = amounts(current);
    const expected = {
      '1': 1234567, '2': 10000000, '3': 750000, '4': 484567, '5a': 3000000, '5b': 2100000, '5c': 20000,
      '5d': 5120000, '5e': 4000000, '7': 4000000, '8a': 750000, '8e': 750000, '10': 750000,
      '11': 120000, '14': 120000, '17': 5354567,
    };
    for (const [line, value] of Object.entries(expected)) assert.equal(values.get('schA:' + line), value, line);
    assert.equal(values.get('1040:12'), expected['17']);
    assert.equal(values.has('schA:18'), false);
    assert.equal(buildLiveGovernmentFormWorkstation(current).itemizedReview?.deductionUsed, 'itemized');
    assert.deepEqual(saveItemized(current, example).individual, current.individual);
  });

  it('leaves absent fields blank, preserves actual zeros and reports the choice of standard deduction', () => {
    const input = annual();
    const current = saveItemized(input, { ...blank, medicalExpenses: '0', realEstateTax: '400.50' });
    const values = amounts(current);
    assert.equal(values.get('schA:1'), 0);
    assert.equal(values.get('schA:4'), 0);
    assert.equal(values.has('schA:5a'), false);
    assert.equal(values.has('schA:11'), false);
    assert.equal(values.get('schA:5d'), 40050);
    assert.equal(values.get('schA:17'), 40050);
    assert.equal(values.get('1040:12'), 1575000);
    assert.equal(buildLiveGovernmentFormWorkstation(current).itemizedReview?.deductionUsed, 'standard');
    const clear = saveItemized(current, blank);
    assert.deepEqual(clear.individual, input.individual);
    assert.equal(amounts({ ...input, individual: { ...input.individual, scheduleA: {} } }).has('schA:17'), false);
    assert.equal(amounts(clear).has('schA:17'), false);
    assert.equal(amounts(clear).get('schA:3'), 750000);
    assert.equal(buildLiveGovernmentFormWorkstation({ ...current, openingReviewWarning: 'Review prior year.' }).itemizedReview, undefined);
  });

  it('does not assign legacy totals to a specific tax type, Form 1098 or cash gifts without source evidence', () => {
    const ws = annual(2024);
    const scheduleA = { stateAndLocalTaxesCents: 1500000, mortgageInterestCents: 600000, charitableContributionsCents: 90000 };
    const current = { ...ws, individual: { ...ws.individual, scheduleA } };
    const values = amounts(current);
    assert.equal(values.get('schA:5d'), 1500000);
    assert.equal(values.get('schA:5e'), 1000000);
    assert.equal(values.get('schA:17'), 1690000);
    for (const line of ['1', '4', '5a', '5b', '5c', '8a', '11']) assert.equal(values.has('schA:' + line), false);
    assert.throws(() => saveItemized(current, blank), /aggregate/);
  });

  it('rejects incomplete, malformed, nonfinite, negative and unsupported entries without erasing saved amounts', () => {
    const current = saveItemized(annual(), example);
    for (const raw of ['0.001', '-1', '-', '$', '1,0', 'NaN', 'Infinity', 42, {}, null]) {
      assert.throws(() => saveItemized(current, { ...blank, incomeOrSalesTax: raw }));
    }
    assert.throws(() => saveItemized(current, { medicalExpenses: '0' }), /complete/);
    assert.equal(current.individual.scheduleA?.medicalExpensesCents, 1234567);
    assert.throws(() => saveItemized(emptyReturnWorkspace('1120-S', 2025), example), /individual/);
    assert.throws(() => saveItemized(annual(2026), example), /12f/);
  });

  it('keeps the source amounts in their own client and year, ties the revised schedule to comparison values', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'schedule-a-test-'));
    const req = new IncomingMessage(new Socket());
    try {
      const first = startSavedReturn(dir, annual());
      saveReturnWorkspace(dir, first);
      const routes = new Map(returnWorkspaceRoutes({
        readBodyJson: () => Promise.resolve({ action: 'schedule-a', ...example, context: returnContext(first) }),
        sendJson: (_res, status) => assert.equal(status, 200),
      }));
      const endpoint = routes.get('POST /api/return-workspace/action');
      assert.ok(endpoint);
      await endpoint(req, new ServerResponse(req), dir);
      const saved = loadReturnWorkspace(dir);
      assert.ok(saved);
      assert.equal(saved.individual.scheduleA?.medicalExpensesCents, 1234567);
      assert.equal(rollForwardWorkspace(saved).individual.scheduleA, undefined);
      const second = startSavedReturn(dir, annual());
      saveReturnWorkspace(dir, second);
      assert.equal(second.individual.scheduleA, undefined);
      await assert.rejects(endpoint(req, new ServerResponse(req), dir), /open return changed/);
      const reopened = reopenReturn(dir, second, second.otherReturns![0]!.id);
      assert.deepEqual(reopened.individual.scheduleA, saved.individual.scheduleA);
      const next = changeReturnYear(dir, reopened, saveItemized(annual(2026, '525000'), { ...blank, realEstateTax: '70000' }));
      const review = savedYearWorkstation(dir, next);
      const total = review.boxes.find(b => b.boxId === 'schA:18');
      assert.equal(total?.columns.finalCents, 3440000);
      assert.equal(total?.columns.pyCents, 5354567);
      assert.equal(review.boxes.some(b => b.boxId === 'schA:17'), false);
    } finally {
      req.destroy();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Schedule A annual layout and saved dollar inputs', () => {
  it('renders the assigned lines and can switch the visible template both ways', () => {
    const html = renderGovernmentFormPanelHtml();
    assert.match(html, /data-form="wp-scha" data-returns="1040"/);
    assert.match(html, /id="rw-save-scha"/);
    for (const key of Object.keys(blank)) assert.ok(html.includes('id="rw-scha-' + key + '"'));
    const match = [...html.matchAll(/<div data-tax-edition="combined">([\s\S]*?)<\/div><template>([\s\S]*?)<\/template>/g)]
      .find(part => part[1]?.includes('data-box="schA:3"'));
    assert.ok(match);
    function node(content: string) {
      return { childNodes: [content], replaceChildren(...nodes: string[]) { this.childNodes = nodes; } };
    }
    const current = {
      ...node(match[1]!), dataset: { taxEdition: 'combined' }, querySelectorAll: () => [],
      nextElementSibling: { content: node(match[2]!) },
    };
    const script = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\ngfTaxLayout(year);');
    for (const year of [2025, 2026, 2024]) {
      script.runInNewContext({ document: { querySelectorAll: () => [current] }, year });
      const visible = current.childNodes[0]!;
      assert.match(visible, /data-box="schA:5e"/);
      assert.equal(visible.includes('data-box="schA:18"'), year === 2026);
      assert.equal(visible.includes('data-box="schA:17"'), year !== 2026);
      assert.equal(visible.includes('12f'), year === 2026);
    }
  });

  it('loads only saved source dollars, clears them on another file and disables unsupported gifts', () => {
    const rows = new Map(Object.keys(blank).map(k => ['rw-scha-' + k, { value: '', disabled: false }]));
    const load = new Script(ITEMIZED_CLIENT + '\nrwLoadItemized(ws);');
    const root = {
      document: { getElementById: (id: string) => rows.get(id) }, rwError: () => undefined,
      rwContractDollars: (value?: number) => value === undefined ? '' : (value / 100).toFixed(2),
    };
    load.runInNewContext({ ...root, ws: saveItemized(annual(), example) });
    assert.equal(rows.get('rw-scha-medicalExpenses')?.value, '12345.67');
    assert.equal(rows.get('rw-scha-eligibleCashGifts')?.disabled, false);
    load.runInNewContext({ ...root, ws: annual(2026) });
    assert.ok(Array.from(rows.values()).every(row => row.value === ''));
    assert.equal(rows.get('rw-scha-eligibleCashGifts')?.disabled, true);
  });
});
