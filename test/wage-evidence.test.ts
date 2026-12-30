/** W-2 source evidence, estimated payments and Schedule SE in an ordinary working return. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addW2, emptyReturnWorkspace, upsertScheduleC, workspaceReview } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { renderIrsForm1040Html } from '../src/ui/irs-form-1040-html.ts';
import { renderIrsScheduleSheetsHtml } from '../src/ui/irs-form-html.ts';

const fresh = emptyReturnWorkspace('1040', 2025);
const wages = { employerName: 'Store', wages: '190000', medicareWages: '190000', medicareWithheld: '2755' };
const documented = { ...wages, federalWithheld: '0', socialSecurityWages: '0', socialSecurityTips: '0' };
const business = { businessName: 'Repair', grossReceipts: '10000', returnsAndAllowances: '0', operatingExpenses: '0' };

function review(ws: ReturnWorkspace) {
  const sheets = buildLiveGovernmentFormWorkstation(ws);
  const box = (id: string) => sheets.boxes.find(b => b.boxId === id);
  const amount = (id: string) => box(id)?.columns.finalCents;
  const packet = (line: string) => sheets.tieOut.rows.find(r => r.section === 'Form 1040' && r.line === line);
  const field = (name: string) => sheets.sources.find(s => s.sourceId === 'w2-0')?.fields.find(f => f.label.startsWith(name))?.value;
  return { sheets, box, amount, packet, field };
}

describe('W-2 amounts remain distinct from missing source evidence', () => {
  it('exposes distinct blank wage controls and notes at the form and Schedule SE', () => {
    const inputs = renderIrsBusinessAndInvestmentHtml();
    for (const id of ['wh', 'ss', 'tips']) {
      assert.ok(inputs.includes('<input id="rw-w2-' + id + '" inputmode="decimal" placeholder=""'));
    }
    assert.ok(renderIrsForm1040Html().includes('data-wage-note="1040:25a"'));
    const schedule = renderIrsScheduleSheetsHtml();
    assert.ok(schedule.includes('data-wage-note="schSE:8a"'));
    for (const line of ['6', '7', '8a', '8d', '9', '10', '11']) assert.ok(schedule.includes('data-box="schSE:' + line + '"'));
  });

  it('leaves blank evidence out of the workpaper, source totals and regular government-form drill-down', () => {
    const ws = addW2(fresh, { ...wages, federalWithheld: ' ', socialSecurityWages: '' });
    const row = ws.individual.w2s[0];
    assert.ok(row);
    assert.equal('federalWithheldCents' in row, false);
    assert.equal('socialSecurityWagesCents' in row, false);
    assert.deepEqual(JSON.parse(JSON.stringify(row)), row);
    const { sheets, box, field, packet } = review(ws);
    assert.equal(field('Box 2'), 'Not provided');
    assert.match(field('Box 3') ?? '', /Not provided/);
    for (const line of ['25a', '25d']) {
      assert.equal(box('1040:' + line)?.pending, 'Need Box 2');
      assert.equal(packet(line)?.pending, 'Need Box 2');
      assert.equal(sheets.workpapers.some(wp => wp.workpaperId === 'wp:1040:' + line), false);
    }
    assert.deepEqual(box('1040:25a')?.drillDown.sources, []);
    assert.ok(sheets.tieOut.checks.some(c => c.checkId === 'w2-box2' && c.passed === false && c.detail.includes('25d')));
    assert.equal(box('1040:33')?.estimate, true);
    assert.match(box('1040:37')?.provisionalReason ?? '', /Box 2/);
  });

  it('respects an explicit zero on every box after reopen, and removes only evidence explicitly cleared', () => {
    const initial = addW2(fresh, documented);
    const saved = JSON.parse(JSON.stringify(initial)) as ReturnWorkspace;
    const next = addW2(saved, { ...wages, editIndex: '0', wages: '200000' });
    const { box, amount, field, packet } = review(next);
    assert.equal(amount('1040:25a'), 0);
    assert.equal(box('1040:25a')?.drillDown.sources[0]?.contributionCents, 0);
    assert.equal(packet('25d')?.pending, undefined);
    assert.equal(box('1040:25d')?.estimate, undefined);
    for (const label of ['Box 2', 'Box 3', 'Box 7']) assert.equal(field(label), '$0.00');
    const cleared = addW2(next, { ...wages, editIndex: '0', socialSecurityWages: ' ', socialSecurityTips: '' });
    assert.equal(cleared.individual.w2s[0]?.federalWithheldCents, 0);
    assert.equal(cleared.individual.w2s[0]?.socialSecurityWagesCents, undefined);
    assert.equal(cleared.individual.w2s[0]?.socialSecurityTipsCents, undefined);
    assert.equal(review(addW2(cleared, { ...wages, editIndex: '0', federalWithheld: '' })).packet('25d')?.pending, 'Need Box 2');
  });

  it('treats old ambiguous defaults as unconfirmed and retains deliberately equal wages on a subsequent edit', () => {
    const old = { employerName: 'Store', employerEin: '', wagesCents: 123400, federalWithheldCents: 0,
      socialSecurityWagesCents: 123400, medicareWagesCents: 123400 };
    const legacy = { ...fresh, individual: { ...fresh.individual, w2s: [old] } };
    const shown = workspaceReview(legacy, true).individual.w2s[0];
    assert.equal(shown?.federalWithheldCents, undefined);
    assert.equal(shown?.socialSecurityWagesCents, undefined);
    assert.equal(workspaceToForm1040Input(legacy).w2s?.[0]?.socialSecurityWagesFromBox1, true);
    assert.equal(old.federalWithheldCents, 0);
    const confirmed = addW2(legacy, { ...documented, editIndex: '0', wages: '1234', socialSecurityWages: '1234' });
    const revised = addW2(confirmed, { ...wages, editIndex: '0' });
    assert.equal(revised.individual.w2s[0]?.socialSecurityWagesCents, 123400);
    assert.equal(workspaceToForm1040Input(revised).w2s?.[0]?.socialSecurityWagesFromBox1, undefined);
  });

  it('keeps known withholding provisional without creating phantom W-2 sources or hiding 1099 withholding', () => {
    const partial = addW2(fresh, wages);
    const forms1099Int = [{ payerName: 'Bank', taxableInterestCents: 30000, federalWithheldCents: 2500 }];
    const ws = { ...partial, individual: { ...partial.individual, forms1099Int } };
    assert.equal(review(ws).amount('1040:25d'), 2500);
    const { box, packet, amount } = review(addW2(ws, { ...documented, employerName: 'Hotel', federalWithheld: '100.25' }));
    assert.equal(amount('1040:25a'), 10025);
    assert.equal(amount('1040:25b'), 2500);
    assert.equal(amount('1040:25d'), 12525);
    assert.equal(box('1040:25a')?.estimate, true);
    assert.equal(box('1040:25d')?.estimate, true);
    assert.equal(packet('25d')?.amountCents, 12525);
    assert.match(packet('25d')?.label ?? '', /provisional/);
    assert.deepEqual(box('1040:25a')?.drillDown.sources.map(s => s.sourceId), ['w2-1']);
  });

  it('rejects malformed payroll evidence without changing the saved return', () => {
    for (const field of ['federalWithheld', 'socialSecurityWages', 'socialSecurityTips']) {
      for (const bad of ['-1', '$', '-', '2.999', 'NaN', null, Number.POSITIVE_INFINITY]) {
        assert.throws(() => addW2(fresh, { ...wages, [field]: bad }));
      }
    }
    assert.deepEqual(fresh.individual.w2s, []);
  });
});

describe('Schedule SE uses Social Security wages and tips, not Medicare wages', () => {
  it('checks the exact wage cap across employers and stops at the regular-method filing threshold', () => {
    const first = addW2(fresh, { ...documented, socialSecurityWages: '175000' });
    const ws = addW2(first, { ...documented, employerName: 'Hotel', socialSecurityWages: '1000', socialSecurityTips: '100' });
    const { amount, box } = review(upsertScheduleC(ws, business));
    assert.equal(amount('schSE:8a'), 17610000);
    assert.equal(box('schSE:8a')?.drillDown.sources.length, 2);
    assert.equal(box('schSE:10')?.notApplicable, true);
    assert.equal(amount('schSE:12'), 26782);
    const small = review(upsertScheduleC(ws, { ...business, grossReceipts: '400' }));
    assert.equal(small.box('schSE:6')?.notApplicable, true);
    assert.equal(small.box('schSE:12')?.notApplicable, true);
  });

  for (const [year, limit] of [[2025, 176100], [2026, 184500]] as const) {
    it('limits Social Security tax and leaves Medicare uncapped for ' + String(year), () => {
      const ws = upsertScheduleC(emptyReturnWorkspace('1040', year), business);
      const input = { ...documented, socialSecurityWages: String(limit - 1500), socialSecurityTips: '500' };
      const { amount, box } = review(addW2(ws, input));
      assert.equal(amount('1040:1a'), 19000000);
      assert.equal(amount('schSE:6'), 923500);
      assert.equal(amount('schSE:7'), limit * 100);
      assert.equal(amount('schSE:8a'), (limit - 1000) * 100);
      assert.equal(box('schSE:8a')?.estimate, undefined);
      assert.equal(amount('schSE:9'), 100000);
      assert.equal(amount('schSE:10'), 12400);
      assert.equal(amount('schSE:11'), 26782);
      assert.equal(amount('schSE:12'), 39182);
      assert.equal(amount('schSE:13'), 19591);
      assert.equal(amount('sch1:15'), 19591);
    });
  }

  it('counts reported tips once with a provisional or a documented Social Security wage', () => {
    const data = { ...wages, wages: '30000', socialSecurityTips: '1200' };
    const ws = upsertScheduleC(addW2(fresh, data), business);
    assert.equal(review(ws).amount('schSE:8a'), 3000000);
    const corrected = addW2(ws, { ...data, editIndex: '0', socialSecurityWages: '28900' });
    assert.equal(review(corrected).amount('schSE:8a'), 3010000);
  });

  it('marks the Box 1 fallback and skips lines 8d–10 when wages already consume the entire base', () => {
    const ws = upsertScheduleC(addW2(fresh, wages), business);
    const { sheets, box, amount } = review(ws);
    assert.equal(box('schSE:8a')?.estimate, true);
    assert.equal(amount('schSE:8a'), 19000000);
    assert.match(box('schSE:8a')?.provisionalReason ?? '', /Box 3/);
    for (const line of ['8d', '9', '10']) assert.equal(box('schSE:' + line)?.notApplicable, true);
    assert.equal(box('schSE:12')?.estimate, true);
    assert.equal(amount('schSE:12'), 26782);
    assert.ok(sheets.tieOut.checks.some(c => c.checkId === 'w2-social-security' && c.passed === false));
    const corrected = review(addW2(ws, { ...documented, editIndex: '0' }));
    assert.equal(corrected.amount('schSE:8a'), 0);
    assert.equal(corrected.amount('schSE:10'), 114514);
    assert.equal(corrected.box('schSE:12')?.estimate, undefined);
  });
});
