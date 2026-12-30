/** Synthetic non-filing checks for worksheet evidence and supported subtotals. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { addW2, emptyReturnWorkspace, rollForwardWorkspace } from '../src/return-workspace/actions.ts';
import { saveCapitalReview } from '../src/return-workspace/capital-review.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { INVESTMENT_CLIENT } from '../src/ui/investment-client.ts';
import { FORM_YEAR_CLIENT } from '../src/ui/irs-form-1040-html.ts';

const blank = emptyReturnWorkspace('1040', 2025);
const gain: ReturnWorkspace = { ...blank, individual: { ...blank.individual, forms1099B: [{
  saleTxnId: 'sample', description: 'Shares', quantity: 1, proceedsCents: 35000, costBasisCents: 25000,
  dateAcquired: '2023-06-12', dateSold: '2025-11-21', term: 'long', statement: 'none', basisReportedToIrs: false,
}] } };

function grid(ws: ReturnWorkspace) {
  const live = buildLiveGovernmentFormWorkstation(ws);
  return new Map(live.boxes.map(box => [box.boxId, box]));
}

function answers(ws: ReturnWorkspace) {
  const boxes = grid(ws);
  const rows = new Map<string, { textContent: string; classList: { remove(): void } }>();
  for (const id of ['17', '18', '19', '20', '21', '22']) {
    rows.set('[data-box="schD:' + id + '"]', { textContent: '', classList: { remove() { return; } } });
  }
  const script = INVESTMENT_CLIENT.slice(INVESTMENT_CLIENT.indexOf('function gfScheduleAnswers('), INVESTMENT_CLIENT.indexOf('function rwInvestmentStatus('));
  new Script(script + '\ngfScheduleAnswers();').runInNewContext({
    document: { querySelector: (selector: string) => rows.get(selector) },
    gfFindBox: (id: string) => boxes.get(id), gfState: { data: { workspace: ws } },
    gfContractStatus() { return; }, gfPassiveSkips() { return; },
  });
  return Array.from(rows.values(), r => r.textContent);
}

function needsRates(ws: ReturnWorkspace) {
  return computeReturnWorkspace(ws).tieOut.checks.some(c => c.checkId === 'capital-rates' && c.passed === false);
}

describe('Schedule D rate evidence', () => {
  it('keeps direct reporting unused when every disposition is on Form 8949', () => {
    const lines = grid(gain);
    assert.equal(lines.get('schD:1a')?.notApplicable, true);
    assert.equal(lines.get('schD:8a')?.notApplicable, true);
    assert.equal(lines.get('schD:16')?.columns.finalCents, 10000);
    assert.equal(lines.get('schD:18')?.pending, 'Review rates');
    assert.equal(answers(gain)[3], 'Review');
    assert.equal(needsRates(gain), true);
  });

  it('requires both worksheets for an affirmative 20 and clears the answer when one is removed', () => {
    const checked = saveCapitalReview(gain, { gain28: '0', unrecaptured: '0.00' });
    assert.equal(answers(checked)[3], 'Yes');
    assert.equal(needsRates(checked), false);
    assert.equal(answers({ ...checked, individual: { ...checked.individual, filing4952: true } })[3], 'No');
    const missing = saveCapitalReview(checked, { gain28: ' ', unrecaptured: '0' });
    assert.equal(answers(missing)[3], 'Review');
    assert.equal(needsRates(missing), true);
    assert.equal(rollForwardWorkspace(checked).individual.specialGains, undefined);
  });

  it('shows a positive worksheet amount without adding a second gain or dropping the tax review', () => {
    const entered = saveCapitalReview(gain, { gain28: '', unrecaptured: '6.25' });
    assert.equal(needsRates(entered), true);
    assert.equal(answers(entered)[3], 'No');
    assert.equal(grid(entered).get('schD:19')?.columns.finalCents, 625);
    assert.equal(grid(entered).get('1040:7')?.columns.finalCents, 10000);
  });

  it('keeps worksheet figures out of skipped lines and rejects malformed amounts', () => {
    assert.deepEqual(answers(blank), ['Skip', 'Skip', 'Skip', 'Skip', 'Skip', 'No']);
    assert.equal(needsRates(blank), false);
    assert.equal(grid(blank).get('schD:19')?.notApplicable, true);
    for (const gain28 of [null, undefined, '-1.00', '$', 'twelve', '1\u200b2', '\u202e09', '8'.repeat(1_100_000)]) {
      assert.throws(() => saveCapitalReview(blank, { gain28, unrecaptured: '0' }));
    }
    assert.throws(() => saveCapitalReview(emptyReturnWorkspace('1065', 2025), { gain28: '0', unrecaptured: '0' }));
  });
});

describe('Calculated estimates and unsourced fields', () => {
  it('marks lines without computation and excludes them from workpapers', () => {
    const live = buildLiveGovernmentFormWorkstation(blank);
    const lines = grid(blank);
    for (const id of ['sch1:1', 'sch1:2a', 'sch1:7', 'sch1:11', 'sch1:13', 'sch1:20', 'sch1:21',
      'sch3:2', 'sch3:3', 'sch3:6z', 'sch3:9', 'sch3:15', 'sch2:1z', 'f8959:14', 'f8959:23']) {
      const box = lines.get(id);
      assert.equal(box?.unsupported, true, id);
      assert.equal(live.workpapers.some(w => w.workpaperId === box?.drillDown.workpaperId), false, id);
    }
    for (const id of ['sch1:10', 'sch1:26', 'sch2:3', 'sch2:21', 'sch3:8']) assert.equal(lines.get(id)?.estimate, true, id);
  });

  it('distinguishes missing W-2 evidence from unsupported tax sources', () => {
    const wages = { employerName: 'Synthetic', wages: '41000', federalWithheld: '1920', medicareWages: '40200' };
    const lines = grid(addW2(blank, wages));
    assert.equal(lines.get('f8959:19')?.pending, 'Box 6 needed');
    assert.equal(lines.get('f8959:22')?.pending, 'Review W-2');
    assert.equal(lines.get('f8959:24')?.pending, 'Review W-2');
    assert.equal(lines.get('f8959:23')?.pending, undefined);
    assert.equal(grid(addW2(blank, { ...wages, medicareWithheld: '0' })).get('f8959:19')?.unsupported, undefined);
  });

  it('preserves provisional status for prior and current amounts without formatting missing data as money', () => {
    const show = new Script(FORM_YEAR_CLIENT + '\ngfDisplayAmount').runInNewContext() as (b: object, prior: boolean, fmt: (n: number) => string) => string;
    const box = { columns: { finalCents: 1700, pyCents: 3500 }, estimate: true };
    assert.equal(show(box, false, String), 'Est. 1700');
    assert.equal(show(box, true, String), '3500');
    assert.equal(show({ ...box, priorEstimate: true }, true, String), 'Est. 3500');
  });
});
