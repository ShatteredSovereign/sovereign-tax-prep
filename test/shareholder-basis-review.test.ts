/** Synthetic S corporation distributions, debt and government-form display rules. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import type { BusinessReturnResult } from '../src/federal/business-types.ts';
import { saveBusinessAmounts, selectOwner } from '../src/return-workspace/business-fields.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOwner, saveScheduleL } from '../src/return-workspace/more-edits.ts';
import { shareholderChecks } from '../src/return-workspace/shareholder-checks.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { BUSINESS_CLIENT } from '../src/ui/business-client.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';

const owner = { name: 'Juniper', ownershipPercent: '100', stockBasis: '100' };
const start = emptyReturnWorkspace('1120-S', 2025);
const fallback = saveBusinessAmounts(start, { dist: '41.01', aaa: '60' });
const loss = addOwner(saveBusinessAmounts(start, { gross: '40', nd: '6' }), {
  ...owner, distributions: '175', loanAdvances: '30',
});

function reopened(ws: ReturnWorkspace): ReturnWorkspace {
  return JSON.parse(JSON.stringify(ws)) as ReturnWorkspace;
}

function view(ws: ReturnWorkspace) {
  const data = buildLiveGovernmentFormWorkstation(ws);
  const boxes = new Map(data.boxes.map(box => [box.boxId, box]));
  const checks = new Map(data.tieOut.checks.map(check => [check.checkId, check]));
  function amounts(...ids: string[]) {
    return ids.map(id => {
      const box = boxes.get(id);
      assert.ok(box, id);
      return box.unsupported ? null : box.columns.finalCents;
    });
  }
  return { amounts, boxes, checks, data };
}

describe('Shareholder distributions and actual zero', () => {
  it('distinguishes zero from blank through reopening, owner edits, Schedule K, K-1, M-2 and basis', () => {
    const zero = reopened(addOwner(fallback, { ...owner, distributions: '$0.00' }));
    const grid = view(zero);
    const ids = ['f1120sK:16d', 'f1120sK1:16D', 'f1120sM2:7', 'f7203:6', 'f7203:15'];
    assert.deepEqual(grid.amounts(...ids), [0, 0, 0, 0, 10000]);
    assert.equal(grid.checks.get('owner-draws')?.differenceCents, 4101);
    const blank = reopened(addOwner(zero, { ...owner, distributions: ' ', index: 0 }));
    assert.equal(blank.business.owners[0]?.distributionsCents, undefined);
    assert.deepEqual(view(blank).amounts(...ids), [4101, 4101, 4101, 4101, 5899]);
    assert.equal(view(blank).checks.has('owner-draws'), false);
    for (const distributions of ['-', '$', '-0.01', 'bad']) {
      assert.throws(() => addOwner(fallback, { ...owner, distributions }));
    }
  });

  it('allocates only when every shareholder is blank and keeps separately keyed owners independent', () => {
    const half = { ...owner, ownershipPercent: '50' };
    const both = addOwner(addOwner(fallback, half), { ...half, name: 'Birch', loanAdvances: '7' });
    assert.deepEqual(view(both).amounts('f1120sK1:16D', 'f1120sK1:I-end'), [2050, 700]);
    assert.deepEqual(view(selectOwner(both, { index: 0 })).amounts('f1120sK1:16D', 'f1120sK1:I-end'), [2051, 0]);
    const zero = addOwner(both, { ...half, index: 0, distributions: '0' });
    assert.deepEqual(view(selectOwner(zero, { index: 1 })).amounts('f1120sK:16d', 'f1120sK1:16D'), [0, 0]);
    assert.equal(view(zero).checks.get('owner-draws')?.passed, false);
  });

  it('repaints confirmed zero as a visible dollar field and blank as blank', () => {
    const field = { value: '', dataset: { dollar: 'distributionsCents' } };
    const script = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + BUSINESS_CLIENT + "\nrwWriteFields('wp-owner', values, true);");
    const document = { querySelectorAll: () => [field] };
    script.runInNewContext({ document, values: { distributionsCents: 0 } });
    assert.equal(field.value, '0.00');
    script.runInNewContext({ document, values: {} });
    assert.equal(field.value, '');
  });

  it('retains draft warnings alongside opening discrepancies and clears both on a new return', () => {
    const script = new Script(BUSINESS_CLIENT + '\nrwOpeningMessage(ws);');
    const ws = { form: '1120-S', openingReviewWarning: 'Draft only.', businessOpening: { warnings: ['Review retained earnings.'] } };
    assert.match(script.runInNewContext({ ws }) as string, /Draft only.*Review retained earnings/);
    assert.equal(script.runInNewContext({ ws: start }), '');
  });
});

describe('Shareholder basis, loan principal and consumed stock basis', () => {
  it('suppresses the required lines after line 7 without suppressing the debt adjustment or the gain', () => {
    const grid = view(loss);
    assert.deepEqual(grid.amounts('f7203:5', 'f7203:6', 'f7203:7', 'f7203:15'), [14000, 17500, 0, 0]);
    assert.deepEqual(grid.amounts('f1120sK1:I-begin', 'f1120sK1:I-end', 'f7203:20', 'f7203:28', 'f7203:31'),
      [0, 3000, 3000, 600, 2400]);
    const gain = grid.data.tieOut.rows.find(r => r.line === '6 less 5');
    assert.equal(gain?.amountCents, 3500);
    for (const line of ['8a', '8b', '8c', '9', '10', '11', '12', '13', '14']) {
      const box = grid.boxes.get('f7203:' + line);
      assert.ok(box?.notApplicable && box.unsupported);
      assert.match(box.irsCitation, /Line 7 is zero/);
      assert.equal(grid.data.workpapers.some(wp => wp.workpaperId === box.drillDown.workpaperId), false);
    }
    const display = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\ngfBoxText(box, false, {});');
    assert.equal(display.runInNewContext({ box: grid.boxes.get('f7203:8a') }), '');
    assert.equal(display.runInNewContext({ box: view(start).boxes.get('f7203:8a') }), 'Unsupported');
  });

  it('reports reductions before the line 10 stop and retains the calculated reduction against debt', () => {
    const grid = view(addOwner(saveBusinessAmounts(start, { nd: '9' }), { ...owner, stockBasis: '7', loanAdvances: '5' }));
    assert.deepEqual(grid.amounts('f7203:7', 'f7203:8a', 'f7203:9', 'f7203:10', 'f7203:15', 'f7203:28', 'f7203:31'),
      [700, 900, 900, 0, 0, 200, 300]);
    for (const line of ['11', '12', '13', '14']) assert.match(grid.boxes.get('f7203:' + line)?.irsCitation ?? '', /Line 10 is zero/);
    const available = view(addOwner(start, owner));
    assert.deepEqual(available.amounts('f7203:10', 'f7203:11', 'f7203:14', 'f7203:15'), [10000, 0, 0, 10000]);
    const pending = view(addOwner(start, { ...owner, stockBasis: ' ' }));
    assert.deepEqual(pending.amounts('f1120sK1:I-begin', 'f1120sK1:I-end', 'f7203:15'), [null, null, null]);
  });

  it('compares principal in both Schedule L columns even when debt basis is lower and a bank loan exists', () => {
    const direct = addOwner(start, { ...owner, loanPrincipal: '30', debtBasis: '24', loanRepayments: '5' });
    const inputs = { shortTermDebt: '100', loansFromOwners: '24' };
    const begin = saveScheduleL(direct, 'beginning', inputs);
    assert.equal(view(begin).checks.get('shareholder-loans-beginning')?.differenceCents, -600);
    const wrong = view(saveScheduleL(begin, 'ending', inputs));
    assert.equal(wrong.checks.get('shareholder-loans')?.differenceCents, -100);
    const fixed = saveScheduleL(direct, 'beginning', { ...inputs, loansFromOwners: '30' });
    const right = view(saveScheduleL(fixed, 'ending', { ...inputs, loansFromOwners: '25' }));
    assert.equal(right.checks.has('shareholder-loans'), false);
    assert.equal(right.checks.has('shareholder-loans-beginning'), false);
    assert.deepEqual(right.amounts('f1120sK1:I-begin', 'f1120sK1:I-end', 'f7203:31'), [3000, 2500, 2000]);
  });

  it('detects a wrong penny in principal, adjusted debt, stock and gain independently', () => {
    const result = computeReturnWorkspace(loss).result as BusinessReturnResult;
    const basis = result.form7203[0];
    assert.ok(basis);
    const wrong = { ...basis, endingStockBasisCents: 1, endingLoanBalanceCents: 3001, endingDebtBasisCents: 2401, excessDistributionGainCents: 3501 };
    const broken = shareholderChecks(loss, { ...result, form7203: [wrong] });
    for (const id of ['principal-0', 'stock-basis-0', 'debt-basis-0', 'distribution-gain-0']) {
      assert.equal(broken.find(check => check.checkId === id)?.differenceCents, 1);
      assert.equal(view(loss).checks.get(id)?.differenceCents, 0);
    }
  });
});
