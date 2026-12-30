import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { saveInvestmentAdjustments } from '../src/return-workspace/investment-tax.ts';
import { addW2 } from '../src/return-workspace/edits.ts';
import { build1040InternalTieOut } from '../src/return-workspace/tie-out.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { computeForm1040 } from '../src/federal/form1040.ts';
import { NIIT_ENTRIES } from '../src/federal/investment-adjustments.ts';
import { investmentWorksheet } from '../src/federal/form-8960.ts';
import { renderIrsScheduleSheetsHtml } from '../src/ui/irs-form-html.ts';

const original = addW2(emptyReturnWorkspace('1040', 2025), { employerName: 'Studio', wages: '290000', federalWithheld: '0' });
const ws = { ...original, individual: { ...original.individual,
  forms1099Int: [{ payerName: 'Bank', taxableInterestCents: 400000 }],
  shortTermCapitalLossCarryforwardCents: 600000 } };
const input = workspaceToForm1040Input(ws);
const federal = computeForm1040(input, { allowIncompleteIdentity: true });
const blank = Object.fromEntries(NIIT_ENTRIES.map(([key]) => [key, '']));

describe('Individual investment tax and cross-checks', () => {
  it('offsets interest only by the allowed loss and shows the same amount on Schedule 2', () => {
    const live = buildLiveGovernmentFormWorkstation(ws);
    const boxes = new Map(live.boxes.map(b => [b.boxId, b.columns.finalCents]));
    assert.equal(boxes.get('f8960:5a'), -300000);
    assert.equal(boxes.get('f8960:8'), 100000);
    assert.equal(boxes.get('f8960:12'), 100000);
    assert.equal(boxes.get('f8960:17'), 3800);
    assert.equal(boxes.get('sch2:12'), 3800);
    assert.equal(federal.salyCarryforwards.shortTermCapitalLossCents, 300000);
    const html = renderIrsScheduleSheetsHtml();
    for (const key of Object.keys(investmentWorksheet(input, federal))) assert.ok(html.includes('data-box="f8960:' + key + '"'));
  });

  it('applies signed adjustments and expenses once, floors the net and resets on rollover', () => {
    const revised = saveInvestmentAdjustments(ws, { ...blank, '9a': '400', '7': '-625.45' });
    const next = workspaceToForm1040Input(revised);
    const result = computeForm1040(next, { allowIncompleteIdentity: true });
    const lines = investmentWorksheet(next, result);
    assert.equal(lines['8'], 37455);
    assert.equal(lines['11'], 40000);
    assert.equal(lines['12'], 0);
    assert.equal(result.niitCents, 0);
    assert.equal(result.agiCents, federal.agiCents);
    assert.equal(rollForwardWorkspace(revised).individual.investmentAdjustments, undefined);
    assert.throws(() => saveInvestmentAdjustments(ws, { ...blank, '9a': '-3' }));
    assert.throws(() => saveInvestmentAdjustments(ws, {}));
    assert.throws(() => saveInvestmentAdjustments(emptyReturnWorkspace('1065', 2025), blank));
    assert.throws(() => investmentWorksheet({ ...input, investmentAdjustments: { '3': -1 } }, federal));
  });

  it('keeps active K-1 income out while retaining passive income and respects the income threshold', () => {
    const k = { entityName: 'LLC', entityEin: '12-3456789', entityType: '1065' as const, ordinaryBusinessIncomeCents: 50000 };
    const changed = { ...input, scheduleK1s: [k, { ...k, passiveActivity: true }] };
    const result = computeForm1040(changed, { allowIncompleteIdentity: true });
    const activity = investmentWorksheet(changed, result);
    assert.equal(activity['4a'], 100000);
    assert.equal(activity['4b'], -50000);
    assert.equal(activity['4c'], 50000);
    assert.equal(activity['17'], 5700);
    assert.equal(result.niitCents, 5700);
    const limited = investmentWorksheet(changed, { ...result, agiCents: 20025000 });
    assert.equal(limited['16'], 25000);
    assert.equal(limited['17'], 950);
  });

  it('checks the actual deduction total even when taxable income stays below AGI', () => {
    function check(values: Partial<typeof federal>) {
      return build1040InternalTieOut(ws, { ...federal, ...values }).checks.find(c => c.checkId === 'agi-taxable');
    }
    assert.equal(check({})?.differenceCents, 0);
    assert.equal(check({ taxableIncomeCents: federal.taxableIncomeCents - 1 })?.passed, false);
    assert.equal(check({ qbiDeductionCents: 12, seniorDeductionCents: 13 })?.differenceCents, 25);
    assert.equal(check({ agiCents: -1, taxableIncomeCents: 0 })?.passed, true);
    assert.equal(check({ agiCents: -1, taxableIncomeCents: 1 })?.passed, false);
  });
});
