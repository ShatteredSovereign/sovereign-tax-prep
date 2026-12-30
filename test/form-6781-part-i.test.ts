/** Synthetic account statements and existing aggregate-only drafts for Form 6781. */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { Script } from 'node:vm';
import { computeForm6781 } from '../src/federal/form-6781.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addInvestmentIncome, saveSupportAmounts } from '../src/return-workspace/more-edits.ts';
import { INVESTMENT_CLIENT } from '../src/ui/investment-client.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { RETURN_WORKSPACE_CLIENT_SCRIPT } from '../src/ui/return-workspace-client.ts';

const blank = emptyReturnWorkspace('1040', 2025);
const detail = {
  accounts: [
    { description: 'Form 1099-B <First>', gainLoss: '-340.00' },
    { description: 'Form 1099-B Second', gainLoss: '1,000.12' },
    { description: 'Option closed in April', gainLoss: '-200.11' },
  ],
  adjustment: '-60.00', explanation: 'Broker adjustment',
};

function amounts(ws: typeof blank) {
  const result = buildLiveGovernmentFormWorkstation(ws);
  const boxes = new Map(result.boxes.map((box) => [box.boxId, box]));
  function amount(id: string) {
    const b = boxes.get(id);
    assert.ok(b, 'Missing ' + id);
    return b.unsupported ? null : b.columns.finalCents;
  }
  return { boxes, amount, line: (id: string) => amount('f6781:' + id) };
}

describe('Form 6781 Part I', () => {
  it('separates losses, gains, adjustments and the final split without adding the old net or broker trades', () => {
    const activity = [{ txnId: 'x', action: 'SELL_TO_CLOSE_1256', date: '2025-04-01', quantity: '1',
      proceedsCents: 99999, costCents: 0, feeCents: 0, accountId: 'First', symbol: 'SPX', ira: false, sourceFile: 'test.csv' }];
    const manual = saveSupportAmounts({ ...blank, activity }, { section1256: '-507.90' });
    const saved = addInvestmentIncome(manual, { section1256: detail });
    const again = addInvestmentIncome(saved, { section1256: detail });
    assert.deepEqual(again.individual.form6781, saved.individual.form6781);
    const { line, amount } = amounts(again);
    assert.deepEqual(['2b', '2c', '3', '4', '5', '6', '7', '8', '9'].map(line),
      [-54011, 100012, 46001, -6000, 40001, null, 40001, 16000, 24001]);
    assert.equal(amount('schD:4'), line('8'));
    assert.equal(amount('schD:11'), line('9'));
    assert.equal(amount('schD:16'), 40001);
    assert.equal(amount('f8949:gain'), 0);
    assert.equal(line('10'), null);
    assert.equal(line('14'), null);
  });

  it('marks an existing manual net without inventing gross totals or a box D election', () => {
    for (const year of [2024, 2025, 2026] as const) {
      const ws = addInvestmentIncome(emptyReturnWorkspace('1040', year), { section1256: '-200.03' });
      const { line, boxes } = amounts(ws);
      assert.deepEqual(['2b', '2c', '3', '4', '5', '6', '7', '8', '9'].map(line),
        [null, null, -20003, 0, -20003, 0, -20003, -8001, -12002]);
      assert.match(boxes.get('f6781:3')!.label, /Manually entered/);
      assert.deepEqual(ws.individual.form6781, { section1256GainLossCents: -20003 });
    }
  });

  it('keeps a genuine zero distinct from blank and accepts equal gross gains and losses', () => {
    const saved = addInvestmentIncome(blank, { section1256: { accounts: [
      { description: 'One', gainLoss: '-15.31' }, { description: 'Two', gainLoss: '15.31' },
    ] } });
    assert.deepEqual(['2b', '2c', '3', '6', '7', '8', '9'].map(amounts(saved).line), [-1531, 1531, 0, 0, 0, 0, 0]);
    const zero = addInvestmentIncome(saved, { section1256: '0' });
    assert.equal(amounts(zero).line('3'), 0);
    assert.equal(zero.individual.form6781?.accounts, undefined);
    const cleared = addInvestmentIncome(zero, { section1256: '' });
    assert.equal(cleared.individual.form6781, undefined);
    assert.equal(amounts(cleared).line('3'), null);
  });

  it('preserves prior detail on unrelated edits and replaces the chosen method on a correction', () => {
    const first = addInvestmentIncome(blank, { section1256: detail });
    const withReward = addInvestmentIncome(first, { stakingDate: '2025-04-04', stakingAccount: 'Exchange',
      stakingSymbol: 'TOK', stakingQty: '4', stakingFmv: '4' });
    const withVest = addInvestmentIncome(withReward, { rsuDate: '2025-05-01', rsuSymbol: 'ABC', rsuShares: '3',
      accountId: 'First', rsuGrossShares: '5', rsuFmv: '2.50' });
    assert.deepEqual(withVest.individual.form6781, first.individual.form6781);
    const updated = addInvestmentIncome(withVest, { section1256: '-28' });
    assert.deepEqual(updated.individual.form6781, { section1256GainLossCents: -2800 });
    assert.deepEqual(updated.individual.rsuVests, withVest.individual.rsuVests);
    assert.deepEqual(updated.individual.stakingRewards, withReward.individual.stakingRewards);
    assert.deepEqual(updated.lots, withReward.lots);
  });

  it('rejects duplicate, incomplete, contradictory or unsupported amounts before counting them', () => {
    const one = detail.accounts[0]!;
    for (const section1256 of [{ accounts: [] }, { ...detail, net: '1' }, { ...detail, carryback: '10' },
      { accounts: [one, { description: one.description.toLowerCase(), gainLoss: '-340' }] },
      { accounts: [{ description: ' ', gainLoss: '5' }] }, { accounts: [{ description: 'Missing' }] },
      { accounts: [{ ...one, gainLoss: '' }] }, { accounts: [null] }, { ...detail, explanation: '' },
      { ...detail, adjustment: '' }, 'NaN', '-', '1.001']) {
      assert.throws(() => addInvestmentIncome(blank, { section1256 }));
    }
    const saved = addInvestmentIncome(blank, { section1256: detail }).individual.form6781!;
    assert.throws(() => computeForm6781({ ...saved, section1256GainLossCents: 40000 }), /disagree/);
    assert.throws(() => computeForm6781({ ...saved, accounts: undefined }), /account detail/);
  });
});

function sheetDiagnostic() {
  const cells = new Map<string, { innerHTML: string; textContent: string }>();
  function cell(selector: string) {
    const result = cells.get(selector) ?? { innerHTML: '', textContent: '', classList: { remove() {} } };
    cells.set(selector, result);
    return result;
  }
  function paint(ws: typeof blank, py = false) {
    const { boxes } = amounts(ws);
    new Script(INVESTMENT_CLIENT + '\ngfContractStatus(root, py);').runInNewContext({
      root: { querySelector: () => ({ querySelector: cell }) }, py, gfState: { data: { workspace: ws } },
      gfFindBox: (id: string) => boxes.get(id), gfMoney: (n: number) => (n / 100).toFixed(2),
      esc: (s: string) => s.replaceAll('<', '&lt;'),
    });
  }
  return { cell, paint };
}

describe('Form 6781 source presentation', () => {
  it('rehydrates signed dollar inputs, posts only the selected method and clears detail on a blank return', () => {
    class Field {
      value = '';
      hidden = false;
      children: Field[] = [];
      controls = new Map<string, Field>();
      replaceChildren() { this.children = []; }
      appendChild(row: Field) { this.children.push(row); }
      querySelector(name: string) {
        const found = this.controls.get(name) ?? new Field();
        this.controls.set(name, found);
        return found;
      }
    }
    const root = new Field();
    const field = (id: string) => root.querySelector(id);
    const saved = addInvestmentIncome(blank, { section1256: detail });
    const context = {
      document: { getElementById: field, createElement: () => new Field() },
      rwVal: (id: string) => field(id).value, form: saved.individual.form6781,
    };
    const run = (body: string): unknown => new Script(INVESTMENT_CLIENT + '\n' + body).runInNewContext(context);
    assert.equal(run('rwContractDollars(-123456789)'), '-1,234,567.89');
    assert.equal(run('rwContractDollars(0)'), '0.00');
    const payload = structuredClone(run('rwLoadContracts(form); rwContractInput()'));
    assert.equal(field('rw-1256-method').value, 'detail');
    assert.equal(field('rw-1256-net').hidden, true);
    assert.deepEqual(addInvestmentIncome(saved, { section1256: payload }).individual.form6781, saved.individual.form6781);
    field('rw-1256-method').value = 'net';
    field('rw-1256').value = '-5.55';
    assert.equal(run('rwContractInput()'), '-5.55');
    assert.equal(run('rwLoadContracts(undefined); rwContractInput()'), '');
    assert.equal(field('rw-1256-accounts').children.length, 0);
    assert.equal(field('rw-1256-explanation').value, '');
  });

  it('labels the two methods and identifies each account without leaking it to a comparison or another year', () => {
    const html = renderIrsBusinessAndInvestmentHtml();
    for (const text of ['rw-1256-method', 'rw-1256-accounts', 'rw-1256-explanation', 'data-6781-accounts',
      'data-box="f6781:2b"', 'data-box="f6781:2c"', 'Part I — Section 1256', 'OMB No. 1545-0074']) {
      assert.ok(html.includes(text), text);
    }
    assert.doesNotThrow(() => new Script(RETURN_WORKSPACE_CLIENT_SCRIPT));
    const { paint, cell } = sheetDiagnostic();
    const saved = addInvestmentIncome(blank, { section1256: detail });
    paint(saved);
    const table = cell('[data-6781-accounts]');
    const note = cell('[data-6781-statement]');
    assert.match(table.innerHTML, /&lt;First>/);
    assert.match(table.innerHTML, /-340.00/);
    assert.match(table.innerHTML, /1000.12/);
    assert.match(note.textContent, /Broker adjustment/);
    assert.equal(cell('[data-box="f6781:6"]').textContent, 'Skip');
    paint(saved, true);
    assert.doesNotMatch(table.innerHTML, /First|340|Second/);
    assert.equal(note.textContent, '');
    paint(addInvestmentIncome(blank, { section1256: '-45.35' }));
    assert.match(table.innerHTML, /Manually entered net only/);
    assert.match(cell('[data-box-row="f6781:6"] .lbl').textContent, /No box D/);
    paint(blank);
    assert.match(table.innerHTML, /No Section 1256 amount/);
  });
});
