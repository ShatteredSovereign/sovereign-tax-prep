/** Synthetic source documents for Schedule 1 lines 16 and 17. No live return data. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import type { Form1040Result } from '../src/federal/types.ts';
import {
  addW2, emptyReturnWorkspace, individualSummary, rollForwardWorkspace, saveIndividualK1,
  saveSelfEmployed, upsertScheduleC, workspaceReview,
} from '../src/return-workspace/actions.ts';
import { computeReturnWorkspace } from '../src/return-workspace/compute.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { renderIrsScheduleSheetsHtml } from '../src/ui/irs-form-html.ts';
import { SELF_EMPLOYED_CLIENT } from '../src/ui/self-employed-client.ts';

const start = emptyReturnWorkspace('1040', 2025);
const trade = { businessName: 'Workshop', grossReceipts: '50000', operatingExpenses: '5000', returnsAndAllowances: '0' };
const wage = { employerName: 'Studio', wages: '62000', federalWithheld: '0', socialSecurityWages: '60000', medicareWages: '60000' };
const business = upsertScheduleC(addW2(start, wage), trade);
const fields = {
  year: 2025, planSource: '', retirement: '', planLimit: '', planReviewed: false,
  healthSource: '', eligiblePremiums: '', earnedLimit: '', health: '', healthReviewed: false, wagesReviewed: false,
};
function source(ws: ReturnWorkspace, index = 0) {
  return individualSummary(ws)!.selfEmployedReview.available[index]!.key;
}
const plan = {
  ...fields, planSource: source(business), retirement: '3000', planLimit: '6000', planReviewed: true,
};
const combined = {
  ...plan, healthSource: source(business), eligiblePremiums: '2350.25', earnedLimit: '38000', health: '2350.25', healthReviewed: true,
};
function view(ws: ReturnWorkspace) {
  const { result, tieOut } = computeReturnWorkspace(ws);
  assert.ok(result, tieOut.checks[0]?.detail);
  const grid = buildLiveGovernmentFormWorkstation(ws);
  const amounts = new Map(grid.boxes.map(b => [b.boxId, b.unsupported ? b.pending : b.columns.finalCents]));
  const issues = tieOut.checks.filter(c => c.checkId.startsWith('self-employed-'));
  return { result: result as Form1040Result, amounts, issues };
}
function reopen(ws: ReturnWorkspace) {
  return JSON.parse(JSON.stringify(ws)) as ReturnWorkspace;
}

describe('reviewed self-employed deductions', () => {
  it('transfers final dollars once to Schedule 1 and AGI, reduces positive QBI, and clears both on rollover', () => {
    const saved = saveSelfEmployed(saveSelfEmployed(business, combined), combined);
    const { amounts, issues, result } = view(reopen(saved));
    assert.equal(issues.length, 0);
    assert.equal(amounts.get('sch1:16'), 300000);
    assert.equal(amounts.get('sch1:17'), 235025);
    const total = result.deductibleHalfSeTaxCents + 535025;
    assert.equal(amounts.get('sch1:26'), total);
    assert.equal(amounts.get('1040:10'), total);
    assert.equal(result.agiCents, 10700000 - total);
    assert.equal(result.qbiDeductionCents, Math.round((4500000 - total) / 500) * 100);
    assert.equal(view(business).result.selfEmploymentTaxCents, result.selfEmploymentTaxCents);
    const next = rollForwardWorkspace(saved);
    assert.equal(next.individual.selfEmployed, undefined);
    assert.equal(view(next).amounts.get('sch1:17'), 'Review');
    assert.throws(() => saveSelfEmployed(next, combined), /year/);
  });

  it('withholds unconfirmed or inconsistent entries while preserving each annual amount for correction', () => {
    for (const change of [
      { planLimit: '' }, { planReviewed: 'true' }, { planLimit: '50001' }, { retirement: '6000.01' }, { planSource: '' },
    ]) {
      const reviewed = view(saveSelfEmployed(business, { ...plan, ...change }));
      assert.equal(reviewed.amounts.get('sch1:16'), 'Review');
      assert.match(reviewed.issues[0]!.detail, /Line 16/);
      assert.equal(reviewed.result.agiCents, view(business).result.agiCents);
    }
    for (const change of [
      { healthReviewed: false }, { earnedLimit: '' }, { eligiblePremiums: '' }, { health: '2350' }, { health: '0' },
      { earnedLimit: '42000.01' }, { healthSource: 'pending' }, { health: '' },
    ]) {
      const saved = saveSelfEmployed(business, { ...combined, ...change });
      const review = view(saved);
      assert.equal(review.amounts.get('sch1:16'), 300000);
      assert.equal(review.amounts.get('sch1:17'), 'Review');
      assert.match(review.issues[0]!.detail, /Line 17/);
      assert.equal(workspaceToForm1040Input(saved).selfEmployedHealthInsuranceCents, undefined);
    }
    const blocked = view(saveSelfEmployed(business, { ...combined, planReviewed: false }));
    assert.equal(blocked.issues.length, 2);
    const corrected = saveSelfEmployed(business, { ...combined, eligiblePremiums: '50000', health: '38000' });
    assert.equal(view(corrected).amounts.get('sch1:17'), 3800000);
    const changed = upsertScheduleC(corrected, { ...trade, grossReceipts: '10000' });
    assert.equal(view(changed).issues.length, 2);
    assert.equal(reopen(changed).individual.selfEmployed?.health, 3800000);
  });

  it('requires recorded shareholder Box 5, premium inclusion and coverage review independently for each tax year', () => {
    for (const year of [2024, 2025, 2026] as const) {
      const ws = addW2(emptyReturnWorkspace('1040', year), wage);
      const paper = {
        ...fields, year, healthSource: source(ws), eligiblePremiums: '2000', earnedLimit: '60000',
        health: '2000', healthReviewed: true, wagesReviewed: true,
      };
      assert.equal(view(ws).amounts.get('sch1:17'), 'Review');
      const saved = saveSelfEmployed(ws, paper);
      assert.equal(view(saved).amounts.get('sch1:17'), 200000);
      assert.equal(view(saved).result.agiCents, 6000000);
      assert.equal(view(saveSelfEmployed(ws, { ...paper, wagesReviewed: false })).amounts.get('sch1:17'), 'Review');
      assert.match(view(saveSelfEmployed(ws, { ...paper, earnedLimit: '60001' })).issues[0]!.detail, /Box 5/);
      const wrongSource = saveSelfEmployed(ws, { ...plan, year, planSource: source(ws) });
      assert.equal(view(wrongSource).amounts.get('sch1:16'), 'Review');
      const missing = addW2(emptyReturnWorkspace('1040', year), { ...wage, medicareWages: '' });
      assert.match(view(saveSelfEmployed(missing, { ...paper, healthSource: source(missing) })).issues[0]!.detail, /actual Box 5/);
      assert.equal(view(addW2(saved, { ...wage, medicareWages: '50000', editIndex: '0' })).amounts.get('sch1:17'), 'Review');
    }
  });

  it('uses a named partnership’s self-employment earnings, not ordinary K-1 income or unrelated wages', () => {
    const partner = saveIndividualK1(business, {
      entryId: '', entityName: 'Partner', entityEin: '', entityType: '1065', businessActivity: 'active', rentalActivity: 'passive',
      ordinary: '30000', rents: '', interest: '', exempt: '', dividends: '', qualified: '', exemptDividends: '',
      shortTerm: '', longTerm: '', se: '5000', qbi: '',
    });
    const paper = { ...combined, healthSource: source(partner, 1), earnedLimit: '4000' };
    assert.equal(view(saveSelfEmployed(partner, paper)).amounts.get('sch1:17'), 235025);
    const over = saveSelfEmployed(partner, { ...paper, earnedLimit: '6000' });
    assert.equal(view(over).amounts.get('sch1:17'), 'Review');
  });

  it('never borrows Schedule A medical costs, distinguishes an explicit zero and rejects invalid dollars and stale years', () => {
    const medical = { ...business, individual: { ...business.individual, scheduleA: { medicalExpensesCents: 400000 } } };
    assert.equal(workspaceToForm1040Input(medical).selfEmployedHealthInsuranceCents, undefined);
    const saved = saveSelfEmployed(medical, { ...fields, health: '0', retirement: '0', healthReviewed: true, planReviewed: true });
    assert.equal(view(saved).amounts.get('sch1:16'), 0);
    assert.equal(view(saved).amounts.get('sch1:17'), 0);
    assert.equal(saved.individual.scheduleA?.medicalExpensesCents, 400000);
    for (const value of ['-1', '10.501', '1e9', '$', undefined, null, {}, 12]) {
      assert.throws(() => saveSelfEmployed(business, { ...combined, health: value }));
    }
    assert.throws(() => saveSelfEmployed(emptyReturnWorkspace('1065', 2025), combined));
    assert.throws(() => saveSelfEmployed(start, { ...combined, year: '2025' }));
    const bad = { ...saved, individual: { ...saved.individual, selfEmployed: { ...saved.individual.selfEmployed!, year: 2026 } } };
    assert.equal(computeReturnWorkspace(bad).result, null);
  });
});

describe('inline Schedule 1 review', () => {
  it('places annual source controls directly below line 17 and restores them without stale values', () => {
    const html = renderIrsScheduleSheetsHtml();
    assert.match(html, /data-box="sch1:16".*data-box="sch1:17".*rw-se-paper.*rw-save-se.*data-box="sch1:20"/);
    class Field {
      dataset: Record<string, string> = {};
      value = ''; checked = false; hidden = false; textContent = ''; open = false;
      oninput?: () => void;
      options: unknown[] = [];
      replaceChildren(...options: unknown[]) { this.options = options; }
      add(option: unknown) { this.options.push(option); }
    }
    const controls = new Map([...html.matchAll(/id="rw-se-([^"]+)"/g)].map(m => [m[1]!, new Field()]));
    const money = [...html.matchAll(/data-se-money="([^"]+)"/g)].map(m => {
      const field = controls.get(m[1]!)!;
      field.dataset['seMoney'] = m[1]!;
      return field;
    });
    function paint(ws: ReturnWorkspace) {
      new Script(SELF_EMPLOYED_CLIENT + '\nrwPaintSelfEmployed(ws);').runInNewContext({
        ws: workspaceReview(ws, true), rwOpenFile: '1040/' + String(ws.taxYear),
        document: { getElementById: (id: string) => controls.get(id.slice(6)), querySelectorAll: () => money },
        Option: class { value: string; constructor(_label: string, value: string) { this.value = value; } }, rwError: () => undefined, gfMoney: String,
        rwContractDollars: (c?: number) => c == null ? '' : (c / 100).toFixed(2),
      });
    }
    const saved = saveSelfEmployed(business, combined);
    paint(reopen(saved));
    assert.equal(controls.get('health')!.value, '2350.25');
    assert.equal(controls.get('healthReviewed')!.checked, true);
    controls.get('planLimit')!.oninput!();
    assert.equal(controls.get('healthReviewed')!.checked, false);
    assert.equal(controls.get('planReviewed')!.checked, false);
    paint(rollForwardWorkspace(saved));
    assert.equal(controls.get('year')!.textContent, '2026');
    assert.equal(controls.get('health')!.value, '');
  });
});
