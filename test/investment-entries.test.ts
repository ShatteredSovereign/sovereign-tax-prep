import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { mergedLots, workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { addInvestmentIncome } from '../src/return-workspace/more-edits.ts';
import type { WorkspaceActivity } from '../src/return-workspace/types.ts';
import { INVESTMENT_CLIENT, investmentPickers } from '../src/ui/investment-client.ts';

const empty = emptyReturnWorkspace('1040', 2025);
const vest = {
  rsuVestId: '', rsuSymbol: 'abc', rsuDate: '2025-04-02', rsuGrossShares: '10', rsuShares: '6',
  rsuFmv: '13.25', accountId: 'one',
};
const stake = {
  stakingRewardId: '', stakingSymbol: 'tok', stakingDate: '2025-04-04', stakingAccount: 'exchange',
  stakingQty: '1.25', stakingFmv: '10.10',
};

function deposit(txnId: string, quantity: string, accountId = 'one'): WorkspaceActivity {
  return {
    txnId, accountId, symbol: 'ABC', date: '2025-04-02', quantity, action: 'RSU_SHARES_DEPOSIT',
    costCents: 0, proceedsCents: 0, feeCents: 0, ira: false, sourceFile: 'synthetic.csv',
  };
}

describe('vest confirmations and broker deposits', () => {
  it('updates the chosen vest in place and recomputes the basis of net delivered shares', () => {
    const sold = { ...deposit('sale', '4'), date: '2025-06-01', action: 'SELL', proceedsCents: 6000 };
    const before = { ...empty, activity: [deposit('vest', '6.0000'), sold] };
    const ws = addInvestmentIncome(before, vest);
    const prior = ws.individual.rsuVests[0];
    assert.equal(prior?.grossShares, '10');
    assert.equal(prior?.shares, '6');
    assert.equal(prior?.symbol, 'ABC');
    assert.equal(mergedLots(ws).forms1099B[0]?.costBasisCents, 5300);
    assert.throws(() => addInvestmentIncome(ws, vest), /already saved/);
    const next = addInvestmentIncome(ws, { ...vest, rsuVestId: prior?.vestId, rsuFmv: '14.25' });
    assert.equal(next.individual.rsuVests.length, 1);
    assert.equal(next.individual.rsuVests[0]?.vestId, prior?.vestId);
    assert.equal(mergedLots(next).forms1099B[0]?.costBasisCents, 5700);
    assert.equal(mergedLots(next).openLots[0]?.costBasisCents, 2850);
    assert.equal(ws.individual.rsuVests[0]?.fmvPerShareCents, 1325);
    assert.deepEqual(next.individual.w2s, []);
  });

  it('matches split deliveries by account, date and symbol without reusing another account’s price', () => {
    const activity = [deposit('a', '2.25'), deposit('b', '3.75'), deposit('c', '6', 'two')];
    const ws = addInvestmentIncome({ ...empty, activity }, vest);
    const next = addInvestmentIncome(ws, { ...vest, accountId: 'two', rsuFmv: '11.00' });
    const basis = mergedLots(next).openLots.map((lot) => lot.costBasisCents);
    assert.deepEqual(basis, [2981, 4969, 6600]);
    assert.throws(() => addInvestmentIncome(ws, { ...vest, accountId: 'unrelated' }), /brokerage account/);
    assert.throws(() => addInvestmentIncome(ws, { ...vest, accountId: undefined }), /brokerage account/);
    const target = next.individual.rsuVests[1]?.vestId;
    assert.throws(() => addInvestmentIncome(next, { ...vest, rsuVestId: target }), /already saved/);
  });

  it('validates amounts both before save and after a later file import, then accepts the correction', () => {
    const activity = [deposit('later', '5.1250')];
    assert.throws(() => addInvestmentIncome({ ...empty, activity }, vest), /5.125 net shares/);
    const ws = addInvestmentIncome(empty, vest);
    assert.deepEqual(mergedLots(ws).openLots, []);
    const after = { ...ws, activity };
    assert.throws(() => mergedLots(after), /5.125 net shares/);
    const corrected = addInvestmentIncome(after, { ...vest, rsuVestId: ws.individual.rsuVests[0]?.vestId, rsuShares: '5.125' });
    assert.equal(mergedLots(corrected).openLots[0]?.costBasisCents, 6791);
    const legacy = addInvestmentIncome({ ...empty, activity }, { ...vest, accountId: undefined, rsuShares: '5.125' });
    assert.equal(legacy.individual.rsuVests[0]?.accountId, 'one');
    const twice = [...legacy.individual.rsuVests, ...legacy.individual.rsuVests];
    assert.throws(() => mergedLots({ ...legacy, individual: { ...legacy.individual, rsuVests: twice } }), /Multiple saved vests/);
  });

  it('rejects malformed dates, quantities, missing net shares, impossible gross deliveries and stale edits', () => {
    for (const changed of [
      { rsuFmv: '' }, { rsuFmv: '-1' }, { rsuSymbol: ' ' }, { rsuDate: '' }, { rsuDate: '2026-02-01' },
      { rsuDate: '2025-02-30' }, { rsuShares: '' }, { rsuShares: '0' }, { rsuShares: '-1' }, { rsuShares: '1e6' },
      { rsuShares: '3.000000001' }, { rsuGrossShares: '5' }, { rsuGrossShares: '-1' }, { accountId: '' },
      { rsuVestId: 'missing' }, { rsuVestId: 1 }, { rsuVestId: 'constructor' },
    ]) assert.throws(() => addInvestmentIncome(empty, { ...vest, ...changed }));
    const older = addInvestmentIncome(empty, { rsuSymbol: 'ABC', rsuShares: '6', rsuFmv: '10' });
    assert.equal(older.individual.rsuVests[0]?.vestDate, '');
    assert.throws(() => mergedLots({ ...older, activity: [deposit('actual', '6')] }), /vesting value/);
  });
});

describe('staking receipt edits', () => {
  it('does not double income or create another lot on repeated saves, edits or a blank contract-only save', () => {
    const credit = {
      ...deposit('credit', '1.25000000', 'exchange'), symbol: 'TOK', action: 'STAKING_REWARD_CREDIT',
      date: stake.stakingDate, digitalAsset: true, marketValueCents: 1010,
    };
    const ws = addInvestmentIncome({ ...empty, activity: [credit] }, stake);
    assert.throws(() => addInvestmentIncome(ws, { ...stake, stakingQty: '1.250' }), /already has/);
    const stakingRewardId = ws.individual.stakingRewards[0]?.rewardId;
    const edit = { ...stake, stakingRewardId, stakingFmv: '12.34' };
    for (const change of [{ stakingQty: '1.75' }, { stakingAccount: 'other' }, { stakingDate: '2025-05-02' }, { stakingSymbol: 'diff' }]) {
      assert.throws(() => addInvestmentIncome(ws, { ...edit, ...change }), /imported credit/);
    }
    const changed = addInvestmentIncome(addInvestmentIncome(ws, edit), edit);
    const saved = addInvestmentIncome(changed, { section1256: '-2.50', stakingRewardId: '', rsuVestId: '' });
    assert.equal(saved.individual.stakingRewards.length, 1);
    assert.equal(saved.individual.form6781?.section1256GainLossCents, -250);
    assert.equal(saved.lots.length, 1);
    assert.equal(saved.lots[0]?.lotId, ws.lots[0]?.lotId);
    assert.equal(saved.lots[0]?.costCents, 1234);
    assert.equal(workspaceToForm1040Input(saved).otherIncomeCents, 1234);
    assert.equal(mergedLots(saved).openLots.length, 1);
    assert.equal(mergedLots(saved).openLots[0]?.costBasisCents, 1234);
  });

  it('can correct the quantity of an independent receipt without losing its FIFO position', () => {
    const before = addInvestmentIncome(empty, stake);
    const stakingRewardId = before.individual.stakingRewards[0]?.rewardId;
    const edited = addInvestmentIncome(before, { ...stake, stakingRewardId, stakingQty: '1.75' });
    assert.equal(edited.lots.length, 1);
    assert.equal(edited.lots[0]?.quantity, '1.75');
    assert.equal(workspaceToForm1040Input(edited).otherIncomeCents, 1010);
  });

  it('leaves unrelated receipt lots in order and rejects stale or broken selections', () => {
    const ws = addInvestmentIncome(empty, stake);
    const next = addInvestmentIncome(ws, { ...stake, stakingDate: '2025-05-06' });
    const edit = { ...stake, stakingRewardId: ws.individual.stakingRewards[0]?.rewardId, stakingFmv: '1.01' };
    const saved = addInvestmentIncome(next, edit);
    assert.deepEqual(saved.lots.map((lot) => lot.costCents), [101, 1010]);
    assert.throws(() => addInvestmentIncome({ ...ws, lots: [] }, edit), /saved lot/);
    assert.throws(() => addInvestmentIncome(next, { ...edit, stakingDate: '2025-05-06' }), /already has/);
    assert.throws(() => addInvestmentIncome(ws, { ...edit, stakingRewardId: 'stale' }), /Select/);
    assert.throws(() => addInvestmentIncome(ws, { ...edit, stakingQty: '' }), /quantity/);
    assert.throws(() => addInvestmentIncome(ws, { ...edit, stakingFmv: '' }), /positive value/);
    const annual = addInvestmentIncome(empty, { stakingFmv: '5' });
    assert.throws(() => addInvestmentIncome(annual, { stakingFmv: '5' }), /already has/);
  });
});

describe('investment workpaper selectors', () => {
  it('fills saved values as plain text and drops stale selection on a change of return', () => {
    const markup = investmentPickers();
    assert.match(markup, /rw-rsu-choice/);
    assert.match(markup, /rw-stake-choice/);
    class Control {
      value = '';
      options: Array<{ text: string; value: string }> = [];
      onchange = () => { throw new Error('missing change handler'); };
      dataset = {};
      replaceChildren(option: { text: string; value: string }) { this.options = [option]; }
      add(option: { text: string; value: string }) { this.options.push(option); }
    }
    const controls = new Map<string, Control>();
    function field(id: string) {
      const control = controls.get(id) ?? new Control();
      controls.set(id, control);
      return control;
    }
    const ws = addInvestmentIncome(addInvestmentIncome(empty, { ...vest, accountId: '<desk>' }), stake);
    const paint = (data: typeof ws) => {
      new Script(INVESTMENT_CLIENT + '\nrwInvestmentPickers(ws);').runInNewContext({
        ws: data,
        document: { getElementById: field },
        Option: class { text: string; value: string; constructor(text: string, value: string) { this.text = text; this.value = value; } },
        gfMoney: (n: number) => (n / 100).toFixed(2),
        rwVal: (id: string) => field(id).value,
        rwError: (id: string, text: string) => { field(id).value = text; },
      });
    };
    paint(ws);
    const rsu = field('rw-rsu-choice');
    assert.match(rsu.options[1]?.text ?? '', /<desk>/);
    rsu.value = rsu.options[1]?.value ?? '';
    rsu.onchange();
    assert.equal(field('rw-rsu-fmv').value, '13.25');
    assert.equal(field('rw-rsu-net').value, '6');
    assert.equal(field('rw-rsu-sh').value, '10');
    assert.equal(field('rw-acct').value, '<desk>');
    const receipt = field('rw-stake-choice');
    receipt.value = receipt.options[1]?.value ?? '';
    receipt.onchange();
    assert.equal(receipt.value, '');
    assert.match(field('rw-invest-choice-error').value, /other entry/);
    rsu.value = '';
    rsu.onchange();
    receipt.value = receipt.options[1]?.value ?? '';
    receipt.onchange();
    assert.equal(field('rw-stake-fmv').value, '10.10');
    paint({ ...ws, taxYear: 2026, individual: empty.individual });
    assert.equal(receipt.value, '');
    assert.equal(field('rw-stake-qty').value, '');
  });
});
