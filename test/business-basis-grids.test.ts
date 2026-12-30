import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadReturnWorkspace, saveReturnWorkspace } from '../src/return-workspace/store.ts';
import { computeForm1120S } from '../src/federal/business.ts';
import { computeForm7203ForOwner } from '../src/federal/form-7203.ts';
import { lossSchedule } from '../src/federal/form-7203-losses.ts';
import { saveBusinessAmounts, selectOwner } from '../src/return-workspace/business-fields.ts';
import { addOwner, saveScheduleL } from '../src/return-workspace/more-edits.ts';
import { addAsset, addDisposition } from '../src/return-workspace/edits.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { workspaceToBusinessInput } from '../src/return-workspace/map-input.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { returnWorkspaceClientScript } from '../src/ui/return-workspace-client.ts';

const sCorp = emptyReturnWorkspace('1120-S', 2025);
const partnership = emptyReturnWorkspace('1065', 2025);
const owner = { name: 'River', ownershipPercent: '100' };
const business = { taxYear: 2025, entityName: 'Cloud', ein: '', grossReceiptsCents: 0 } as const;

function values(ws: ReturnWorkspace, form: string) {
  const rows = buildLiveGovernmentFormWorkstation(ws).boxes.filter(row => row.formId === form);
  return Object.fromEntries(rows.map(row => [row.line, row.unsupported ? null : row.columns.finalCents]));
}

describe('Business workpaper amounts', () => {
  it('distinguishes a blank depreciation override from an explicit zero after reopening the draft', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-business-dep-'));
    try {
      for (const [draft, form, line] of [[sCorp, 'f1120s', '14'], [partnership, 'f1065', '16c']] as const) {
        const ws = addAsset(draft, { description: 'Desk', placedInService: '2025-05-11', cost: '500', recoveryYears: '5', electOutOfBonus: true });
        assert.equal(values(ws, form)[line], 10000);
        const manual = saveBusinessAmounts(ws, { dep: '40' });
        assert.equal(values(manual, form)[line], 4000);
        const zero = saveBusinessAmounts(manual, { dep: '$0.00' });
        saveReturnWorkspace(dir, saveBusinessAmounts(zero, { rent: '1.50' }));
        const restored = loadReturnWorkspace(dir);
        assert.ok(restored);
        assert.equal(values(restored, form)[line], 0);
        assert.equal(values(saveBusinessAmounts(restored, { dep: 0 }), form)[line], 0);
        assert.equal(values(saveBusinessAmounts(restored, { dep: '  ' }), form)[line], 10000);
        assert.throws(() => saveBusinessAmounts(restored, { dep: '-' }), /depreciation/);
        assert.throws(() => rollForwardWorkspace(restored), /depreciation override/i);
        assert.equal(values(rollForwardWorkspace(saveBusinessAmounts(restored, { dep: '' })), form)[line], 16000);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps disposition and other income out of gross receipts, and 179 separate from ordinary income', () => {
    let ws = saveBusinessAmounts(sCorp, { gross: '1000', income: '-50', energy: '5', depletion: '20', '179': '40' });
    ws = addDisposition(ws, { description: 'Machine', acquisitionDate: '2023-01-02', dateSold: '2025-01-09', proceeds: '410', cost: '400', accumulated: '60' });
    const page = values(ws, 'f1120s');
    assert.deepEqual([page['1a'], page['3'], page['4'], page['5'], page['6']], [100000, 100000, 6000, -5000, 101000]);
    assert.equal(page['21'], 2500);
    assert.equal(page['22'], 98500);
    assert.equal(page['23c'], null);
    const k = values(ws, 'f1120sK');
    assert.equal(k['9'], 1000);
    assert.equal(k['11'], 4000);
    assert.equal(k['18'], 95500);
    const loss = addDisposition(sCorp, { description: 'Van', acquisitionDate: '2024-07-01', dateSold: '2025-06-15', proceeds: '100', cost: '400', accumulated: '100' });
    assert.equal(values(loss, 'f1120s')['4'], -20000);
    assert.equal(values(loss, 'f1120s')['21'], 0);
  });

  it('totals partner service payments exactly once and retains deductions on their correct rows', () => {
    let ws = saveBusinessAmounts(partnership, { gross: '1,000', passthrough: '40', farm: '-5', income: '10', elsewhere: '4', dep: '20', adv: '6', off: '900' });
    ws = addOwner(ws, { ...owner, outsideBasis: '30', guaranteedPayments: '50', beginningRecourse: '3', recourse: '7' });
    const page = values(ws, 'f1065');
    assert.deepEqual([page['4'], page['5'], page['7'], page['8']], [4000, -500, 1000, 104500]);
    assert.deepEqual([page['10'], page['16a'], page['16b'], page['16c'], page['21']], [5000, 2400, 400, 2000, 600]);
    assert.equal(page['22'], 7600);
    assert.equal(page['23'], 96900);
    assert.equal(values(ws, 'partnerBasis')['9'], 100300);
    assert.equal(values(ws, 'f1065K')['14a'], 101900);
    assert.equal(values(ws, 'f1065K1')['4c'], 5000);
  });

  it('shares the signed Schedule L totals with the engine, including short debt and investments', () => {
    const inputs = { cash: '200', otherInvestments: '50', intangibleAssets: '80', accumulatedAmortization: '20',
      governmentObligations: '10', badDebtAllowance: '4', receivables: '6', mortgageLoans: '40',
      depletableAssets: '20', accumulatedDepletion: '8', taxExemptSecurities: '23', shortTermDebt: '97',
      treasuryStock: '10', otherEquity: '20', retainedEarnings: '290', partnersCapital: '280', nonrecourseLoans: '20' };
    const beginning = saveScheduleL(sCorp, 'beginning', { cash: '200', capitalStock: '200' });
    const ending = saveScheduleL(beginning, 'ending', inputs);
    const schedule = values(ending, 'f1120sL');
    assert.equal(schedule['9'], 5000);
    assert.equal(schedule['17'], 9700);
    assert.equal(schedule['15'], 39700);
    assert.equal(schedule['27'], 39700);
    const live = buildLiveGovernmentFormWorkstation(ending);
    assert.equal(live.boxes.find(b => b.boxId === 'f1120sL:15')?.columns.pyCents, 20000);
    assert.equal(live.tieOut.checks.find(c => c.checkId === 'schedule-l')?.differenceCents, 0);
    const partner = values(saveScheduleL(partnership, 'ending', inputs), 'f1065L');
    assert.equal(partner['8'], 5000);
    assert.equal(partner['16'], 9700);
    assert.equal(partner['18'], 2000);
    assert.equal(partner['14'], partner['22']);
    assert.equal(values(sCorp, 'f1120sL')['27'], null);
    assert.throws(() => saveScheduleL(sCorp, 'ending', { shortTermDebt: '5x' }), /Schedule L line 17/);
  });

  it('keeps blank workpapers unsupported and renders the complete two-page basis layout', () => {
    const blank = values(sCorp, 'f7203');
    for (const line of ['1', '10', '14', '15', '31', '47']) assert.equal(blank[line], null);
    const html = renderIrsBusinessAndInvestmentHtml();
    assert.ok(html.indexOf('f7203:20') < html.indexOf('Page 2 · Part II'));
    assert.ok(html.indexOf('Page 2 · Part II') < html.indexOf('f7203:21'));
    assert.ok(html.includes('data-basis-ratio'));
    assert.ok(html.includes('data-loss-row="47"'));
    assert.ok(html.includes('data-dollar="shortTermDebtCents"'));
    assert.ok(html.includes('data-dollar="otherInvestmentsCents"'));
    assert.ok(returnWorkspaceClientScript().includes('rwBindBusiness()'));
  });
});

describe('Form 7203 stock and debt waterfall', () => {
  it('splits positive K-1 items from losses, excluding dividends from line 6', () => {
    let ws = saveBusinessAmounts(sCorp, { gross: '100', real: '10', 'rent-income': '20', 'rent-cost': '3', sint: '6', sdiv: '7',
      royalty: '4', st: '-30', lt: '50', '1231': '8', separate: '9', 'exempt-int': '5', exempt: '1', nd: '2',
      charity: '5', noncash: '1', investment: '1', '59e': '1', deductions: '1', foreign: '1', aaa: '0', aep: '25' });
    ws = addOwner(ws, { ...owner, stockBasis: '10', contributions: '3', depletion: '1', recapture: '2',
      increase: '4', oilGas: '1', creditReduction: '1', decrease: '3' });
    const grid = values(ws, 'f7203');
    assert.deepEqual(Array.from('abcdefghijklm', letter => grid['3' + letter]),
      [10000, 1000, 1700, 600, 700, 400, 5000, 800, 900, 100, 600, 200, 400]);
    assert.equal(grid['4'], 22400);
    assert.equal(grid['5'], 23700);
    assert.equal(grid['9'], 400);
    assert.equal(grid['10'], 23300);
    assert.equal(grid['11'], 4000);
    assert.equal(grid['14'], 4300);
    assert.equal(grid['15'], 19000);
    const dividend = saveBusinessAmounts(addOwner(sCorp, { ...owner, stockBasis: '20', distributions: '90' }), { gross: '50', aep: '15' });
    assert.equal(values(dividend, 'f1120sK')['17c'], 1500);
    assert.equal(values(dividend, 'f7203')['6'], 7500);
    assert.equal(values(dividend, 'f7203')['7'], 0);
    assert.equal(rollForwardWorkspace(dividend).business.scheduleM2?.accumulatedEarningsAndProfitsCents, 0);
  });

  it('restores only a net increase and prorates repayment gain before subtracting debt losses', () => {
    const ws = addOwner(saveBusinessAmounts(sCorp, { gross: '40', real: '-10', nd: '5' }), {
      ...owner, stockBasis: '0', contributions: '200', loanPrincipal: '150', debtBasis: '50', loanAdvances: '50', loanRepayments: '25', carry35: '5',
    });
    const g = values(ws, 'f7203');
    assert.equal(g['5'], 24000);
    assert.equal(g['11'], 1500);
    assert.equal(g['12'], 2000);
    assert.equal(g['15'], 20000);
    assert.deepEqual(['16', '17', '18', '19', '20', '21', '22', '23', '24', '26', '27', '28', '29', '30', '31', '32', '33', '34'].map(i => g[i]),
      [15000, 5000, 20000, 2500, 17500, 5000, 5000, 2000, 12000, 1500, 10500, 0, 10500, 0, 10500, 2500, 1500, 1000]);
    const next = rollForwardWorkspace(ws);
    assert.equal(values(next, 'f7203')['16'], 17500);
    assert.equal(values(next, 'f7203')['21'], 10500);
    assert.equal(values(next, 'f7203')['17'], 0);
    assert.equal(values(next, 'f7203')['2'], 0);
    assert.equal(values(next, 'f7203')['3a'], 0);
  });

  it('nets open account payments and keeps suspended losses by character across years', () => {
    const ws = addOwner(saveBusinessAmounts(sCorp, { other: '100', real: '-200', nd: '25' }), {
      ...owner, stockBasis: '55', debtBasis: '80', openAccount: true, loanAdvances: '60', loanRepayments: '50',
    });
    const g = values(ws, 'f7203');
    assert.equal(g['17'], 1000);
    assert.equal(g['19'], 0);
    assert.equal(g['11'], 3000);
    assert.equal(g['30'], 9000);
    assert.equal(g['47'], 12000);
    const next = rollForwardWorkspace(ws);
    assert.deepEqual(next.business.owners[0]?.suspendedLossesByLine?.slice(0, 2), [6000, 12000]);
    const after = values(saveBusinessAmounts(next, { gross: '300' }), 'f7203');
    assert.deepEqual([after['35'], after['36'], after['12']], [6000, 12000, 9000]);
  });

  it('applies excess expenses against remaining debt only after repayment', () => {
    const ws = addOwner(saveBusinessAmounts(sCorp, { nd: '80', other: '10' }), { ...owner, stockBasis: '5', debtBasis: '90', loanRepayments: '20' });
    const g = values(ws, 'f7203');
    assert.deepEqual([g['27'], g['28'], g['29'], g['30'], g['31']], [7000, 7000, 0, 0, 0]);
    const row = computeForm1120S(workspaceToBusinessInput(ws)).form7203[0];
    assert.equal(row?.suspendedLossCarryforwardCents, 1000);
  });

  it('limits a partial-owner draft, selects the right owner even with blank identifiers, and allocates the last cent', () => {
    const draft = addOwner(saveBusinessAmounts(sCorp, { gross: '100.01', dist: '0.01' }), { name: 'Pat', ownershipPercent: '50', stockBasis: '5' });
    assert.equal(buildLiveGovernmentFormWorkstation(draft).boxes.some(b => b.boxId === 'f7203:15'), false);
    const complete = addOwner(draft, { name: 'Ari', ownershipPercent: '50', stockBasis: '15' });
    assert.equal(values(complete, 'f7203')['1'], 1500);
    assert.equal(values(selectOwner(complete, { index: 0 }), 'f7203')['3a'], 5001);
    assert.equal(values(complete, 'f7203')['3a'], 5000);
    assert.equal(values(complete, 'f7203')['6'], 0);
    assert.equal(values(selectOwner(complete, { index: 0 }), 'f7203')['6'], 1);
    const changed = addOwner(complete, { index: 0, name: 'Pat', ownershipPercent: '50', stockBasis: '6' });
    assert.equal(changed.business.owners.length, 2);
    assert.equal(values(changed, 'f7203')['1'], 600);
    assert.throws(() => selectOwner(complete, { index: 3 }), /Choose an owner/);
    assert.throws(() => addOwner(complete, { name: 'Ari', ownershipPercent: '5' }), /already on the return/);
    assert.throws(() => addOwner(complete, owner), /exceeds 100/);
  });

  it('rejects inconsistent debts, invalid carryovers, unsafe amounts and invalid percentages', () => {
    assert.throws(() => addOwner(sCorp, { ...owner, loanPrincipal: '4', debtBasis: '5' }), /basis exceeds/);
    assert.throws(() => addOwner(sCorp, { ...owner, loanRepayments: '10' }), /Repayments/);
    assert.throws(() => addOwner(sCorp, { ...owner, stockBasis: '-22' }), /cannot be negative/);
    assert.throws(() => addOwner(sCorp, { ...owner, ownershipPercent: 'NaN' }), /percentage/);
    assert.throws(() => addOwner(sCorp, { ...owner, ownershipPercent: '123' }), /100%/);
    assert.throws(() => addOwner(sCorp, { ...owner, index: -1 }), /existing owner/);
    assert.throws(() => addOwner(sCorp, { ...owner, name: '' }), /owner name/);
    assert.throws(() => saveBusinessAmounts(sCorp, { gross: '12.345' }), /Gross receipts/);
    const person = { name: 'A', tin: '', ownershipBps: 10000, beginningDebtBasisCents: 3 };
    const k1 = computeForm1120S({ ...business, owners: [person] }).k1s[0]!;
    assert.throws(() => computeForm7203ForOwner({ ...person, suspendedLossesByLine: [] }, k1, 0, null), /each loss/);
    assert.throws(() => computeForm7203ForOwner({ ...person, beginningLoanBalanceCents: 2 }, k1, 0, null), /basis exceeds/);
    assert.throws(() => computeForm7203ForOwner({ ...person, shareholderLoanRepaymentsCents: 5 }, k1, 0, null), /repayments exceed/);
  });

  it('gives deterministic pro rata loss columns with no dropped or overdrawn cents', () => {
    for (let i = 1; i < 500; i++) {
      const claims = [i, 3 * i, 8 * i, i + 103];
      const rows = lossSchedule(claims, [19], i, i * 5);
      const last = rows.at(-1)!;
      assert.equal(last.stock, i);
      assert.equal(last.debt, 5 * i);
      assert.deepEqual(rows, lossSchedule(claims, [19], i, i * 5));
      for (const r of rows) assert.equal(r.current + r.prior, r.stock + r.debt + r.carry);
    }
  });

  it('rolls eligible asset depreciation into accumulated amounts and excludes register-only property', () => {
    const asset = { description: 'Desk', placedInService: '2025-01-05', cost: '1000', recoveryYears: '5', section179: '100', electOutOfBonus: true };
    const ws = addAsset(sCorp, asset);
    const next = rollForwardWorkspace(ws);
    assert.equal(next.assets[0]?.priorAccumulatedCents, 28000);
    assert.equal(values(ws, 'f1120s')['14'], 18000);
    assert.equal(values(ws, 'f1120sK')['11'], 10000);
    const deferred = { ...ws, assets: ws.assets.map(a => ({ ...a, deferDepreciation: true })) };
    assert.equal(values(deferred, 'f1120s')['14'], 0);
    assert.equal(rollForwardWorkspace(deferred).assets[0]?.priorAccumulatedCents, 0);
  });
});
