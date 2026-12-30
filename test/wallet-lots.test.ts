import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseActivityCsv } from '../src/activity/parse.ts';
import { runFifoLots } from '../src/activity/fifo.ts';
import { walletReview } from '../src/activity/wallet-review.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { addInvestmentIncome } from '../src/return-workspace/more-edits.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import { detectWashSales } from '../src/federal/wash-sales.ts';
import type { WorkspaceActivity, WorkspaceLot } from '../src/return-workspace/types.ts';

const exchange = 'txn_id,date,txn_type,asset,quantity,spot_price_usd,gross_usd,fee_usd,net_usd_cash_change,notes';
const chain = 'txn_id,date,onchain_action,asset,quantity,quote_currency,swap_principal_usdc,dex_lp_fee_usdc,paymaster_gas_fee_usdc,notes';

function csv(header: string, ...lines: string[]): readonly WorkspaceActivity[] {
  return parseActivityCsv({
    filename: 'synthetic.csv', accountId: header === exchange ? 'desk' : 'wallet',
    text: [header, ...lines].join('\n'), ira: false,
  }).activity;
}

function lot(lotId: string, dateAcquired: string, costCents: number, quantity = '1'): WorkspaceLot {
  return { lotId, accountId: 'desk', symbol: 'ALP', dateAcquired, quantity, costCents, ira: false };
}

function trade(txnId: string, action: string, proceedsCents: number, extra: Partial<WorkspaceActivity> = {}): WorkspaceActivity {
  return {
    txnId, action, date: '2025-07-01', accountId: 'desk', symbol: 'ALP', quantity: '1', proceedsCents,
    costCents: 0, feeCents: 0, ira: false, sourceFile: 'synthetic.csv', ...extra,
  };
}

const empty = emptyReturnWorkspace('1040', 2025);

describe('unresolved wallet receipts and rewards', () => {
  it('holds only unexplained receipts through year end, without income, sale basis or guessed prices', () => {
    const activity = csv(exchange,
      'tx1,2025-02-07,EXTERNAL_CRYPTO_DEPOSIT,ALP,2.5,1.2345,0,0,0,unknown',
      'tx1,2025-02-07,EXTERNAL_CRYPTO_DEPOSIT,ALP,2.5,1.2345,0,0,0,unknown',
      'tx2,2026-02-07,EXTERNAL_CRYPTO_DEPOSIT,ALP,0.01,1.50,0,0,0,unknown');
    const workspace = { ...empty, activity };
    const review = walletReview(workspace);
    assert.equal(review.suspenseCents, 309);
    assert.equal(review.questions.length, 1);
    assert.match(review.questions[0]!.question, /Who sent/);
    assert.deepEqual(runFifoLots([], activity).remainingLots, []);
    assert.equal(workspaceToForm1040Input(workspace).otherIncomeCents, 0);
    const rolled = rollForwardWorkspace(workspace);
    assert.equal(walletReview(rolled).suspenseCents, 311);
    assert.deepEqual(walletReview(rolled).questions.map((q) => q.date), ['2025-02-07', '2026-02-07']);
    assert.throws(() => runFifoLots([], [...activity, trade('sell', 'SPOT_SELL', 500)]), /too few units/);
    const unpriced = csv(exchange, 'tx3,2025-02-08,EXTERNAL_CRYPTO_DEPOSIT,ALP,3,,0,0,0,unknown');
    assert.equal(walletReview({ ...workspace, activity: [...activity, ...unpriced] }).suspenseCents, null);
  });

  it('will not net ambiguous, unrelated, same-wallet or unreferenced external transfers', () => {
    const a = trade('out', 'CRYPTO_WITHDRAWAL', 0);
    const b = trade('in', 'EXTERNAL_CRYPTO_DEPOSIT', 0, { accountId: 'cold' });
    assert.deepEqual(walletReview({ ...empty, activity: [a, b] }).questions.map((q) => q.kind), ['deposit', 'withdrawal']);
    const self = { ...b, action: 'SELF_CUSTODY_DEPOSIT' };
    assert.equal(walletReview({ ...empty, activity: [a, self, { ...self, txnId: 'other' }] }).questions.length, 3);
    assert.equal(walletReview({ ...empty, activity: [a, { ...self, accountId: 'desk' }] }).questions.length, 2);
    assert.equal(walletReview({ ...empty, activity: [a, { ...self, transferReference: 'mismatch' }] }).questions.length, 2);
    const unknownOut = runFifoLots([lot('original', '2025-05-01', 210)], [a, b]);
    assert.deepEqual(unknownOut.dispositions, []);
    assert.deepEqual(unknownOut.remainingLots, []);
  });

  it('requires nonblank IDs, symbols, nonzero units, valid dates and bounded decimal amounts', () => {
    const malformed = [
      ',2025-01-01,EXTERNAL_CRYPTO_DEPOSIT,ALP,1,1',
      'bad,2025-02-29,EXTERNAL_CRYPTO_DEPOSIT,ALP,1,1',
      'bad,2025-01-01,EXTERNAL_CRYPTO_DEPOSIT,,1,1',
      ...['0', 'NaN', 'Infinity', '1e5', '0.000000001', '0x10', '1'.repeat(100_000)].map((q) =>
        'bad,2025-01-01,EXTERNAL_CRYPTO_DEPOSIT,ALP,' + q + ',1'),
      'bad,2025-01-01,EXTERNAL_CRYPTO_DEPOSIT,ALP,1000000000,1000000000',
    ];
    for (const line of malformed) assert.throws(() => csv(exchange, line + ',0,0,0,test'));
    assert.throws(() => csv(exchange + ',tx_hash', 'a,2025-01-02,CRYPTO_DEPOSIT,ALP,1,8,0,0,0,receipt,not-a-hash'), /reference/);
    const row = 'tx1,2025-01-02,CRYPTO_DEPOSIT,ALP,1,,8,0,0,receipt';
    assert.equal(walletReview({ ...empty, activity: csv(exchange, row) }).suspenseCents, 800);
    assert.throws(() => csv(exchange, row, row.replace(',,8,', ',,9,')), /conflicting details/);
  });

  it('rejects incomplete or duplicate reward details while respecting separate imported credits', () => {
    const credit = 'st1,2025-01-02,STAKING_REWARD_CREDIT,ALP,1,,0,0,0,receipt';
    const activity = csv(exchange, credit, credit.replace('st1', 'st2'));
    const form = { stakingSymbol: 'ALP', stakingQty: '1', stakingDate: '2025-01-02', stakingFmv: '5', stakingAccount: 'desk' };
    const first = addInvestmentIncome({ ...empty, activity }, form);
    assert.equal(walletReview(first).questions.length, 1);
    const second = addInvestmentIncome(first, form);
    assert.equal(walletReview(second).questions.length, 0);
    assert.equal(walletReview(second).stakingCents, 1000);
    assert.throws(() => addInvestmentIncome(second, form), /already has/);
    for (const changed of [{ stakingQty: '' }, { stakingQty: '0' }, { stakingQty: '-1' }, { stakingFmv: '-5' },
      { stakingDate: '2026-01-02' }, { stakingDate: '2025-02-30' }, { stakingAccount: '' }, { stakingSymbol: '' }]) {
      assert.throws(() => addInvestmentIncome(empty, { ...form, ...changed }));
    }
    const annual = addInvestmentIncome(empty, { stakingFmv: '5' });
    assert.equal(walletReview(annual).stakingCents, 500);
    assert.deepEqual(annual.lots, []);
  });

  it('asks for missing valuations and reconciles manual staking FMV to one credit only', () => {
    const activity = csv(exchange,
      'st1,2025-05-01,STAKING_REWARD_CREDIT,ALP,1.0000,,0,0,0,see reward statement',
      'st2,2025-06-01,STAKING_REWARD_CREDIT,ALP,0.5,4.50,0,0,0,unlocked',
      'st3,2025-07-01,STAKING_REWARD_CREDIT,ALP,1,,1.20,0,0,unlocked',
      'st4,2026-05-01,STAKING_REWARD_CREDIT,ALP,1,2.00,0,0,0,unlocked');
    const before = { ...empty, activity };
    assert.equal(walletReview(before).questions[0]?.kind, 'staking');
    const ws = addInvestmentIncome(before, {
      stakingSymbol: 'ALP', stakingQty: '1', stakingDate: '2025-05-01', stakingFmv: '3.24', stakingAccount: 'desk', rsuFmv: '',
    });
    assert.deepEqual(walletReview(ws), { stakingCents: 669, suspenseCents: 0, questions: [] });
    const input = workspaceToForm1040Input(ws);
    assert.equal(input.otherIncomeCents, 669);
    assert.equal(input.openSecurityLots?.length, 3);
    assert.equal(input.openSecurityLots?.reduce((sum, item) => {
      assert.ok(item.costBasisCents !== null);
      return sum + item.costBasisCents;
    }, 0), 669);
    assert.deepEqual(ws.individual.rsuVests, []);
    assert.equal(walletReview(rollForwardWorkspace(ws)).stakingCents, 200);
    const blank = addInvestmentIncome(ws, { stakingFmv: '', stakingSymbol: '', stakingDate: '' });
    assert.deepEqual(blank.individual.stakingRewards, ws.individual.stakingRewards);
  });
});

describe('economic events, transfers and FIFO', () => {
  it('links both directions by reference independent of file and ID order and preserves every lot', () => {
    const from = csv(chain,
      'z,2025-05-03,OUTBOUND_TRANSFER,ALP,-1.5,USD_PAR,0,0,0,tx aa00bb00...1234',
      's,2025-05-01,INBOUND_TRANSFER,ALP,1.5,USD_PAR,0,0,0,tx 00112233...aacc');
    const to = csv(exchange,
      'a,2025-05-03,EXTERNAL_CRYPTO_DEPOSIT,ALP,1.5,5,0,0,0,deposit tx aa00bb00...1234',
      'd,2025-05-01,CRYPTO_WITHDRAWAL,ALP,-1.5,5,0,0.40,-0.40,sent tx 00112233...aacc',
      'sale,2025-05-04,SPOT_SELL,ALP,1.5,5,7.5,0.01,7.49,net');
    const activity = [...to, ...from];
    const lots = [lot('new', '2025-04-28', 405), lot('old', '2023-01-02', 101)];
    assert.equal(walletReview({ ...empty, activity, lots }).questions.length, 0);
    const output = runFifoLots(lots, activity);
    assert.deepEqual(output, runFifoLots(lots, [...from, ...to]));
    assert.deepEqual(output.dispositions.map((row) => [row.term, row.proceedsCents, row.costBasisCents]), [
      ['long', 499, 101], ['short', 250, 202],
    ]);
    assert.equal(output.remainingLots[0]?.costCents, 203);
    assert.equal(output.openLots[0]?.quantity, 0.5);
    assert.equal(output.remainingLots[0]?.digitalAsset, true);
    assert.equal(output.dispositions[0]?.saleTxnId, 'sale');
    assert.equal(lots[0]?.costCents, 405);
  });

  it('charges both swap fees to the disposed side and accounts for the quote asset through redemption', () => {
    const desk = csv(exchange,
      'a,2025-05-01,USDC_MINT_CONVERSION,USDC,10,1,10,0,-10,convert',
      'b,2025-05-01,CRYPTO_WITHDRAWAL,USDC,-10,1,0,0,0,send',
      'c,2025-05-04,SELF_CUSTODY_DEPOSIT,USDC,11.53,1,0,0,0,receive',
      'd,2025-05-04,USDC_REDEEM_CONVERSION,USDC,-11.53,1,11.53,0,11.53,cash');
    const wallet = csv(chain,
      'e,2025-05-01,INBOUND_TRANSFER,USDC,10,1,10,0,0,receive',
      'f,2025-05-02,DEX_BUY,ALP,3,USDC,7,0.20,0.05,buy',
      'g,2025-05-03,DEX_SELL,ALP,3,USDC,9,0.20,0.02,sell',
      'h,2025-05-04,OUTBOUND_TRANSFER,USDC,-11.53,1,11.53,0,0,send');
    const activity = [...desk, ...wallet];
    const result = runFifoLots([], activity);
    assert.equal(result.remainingLots.length, 0);
    assert.deepEqual(result.dispositions.map((r) => [r.ticker, r.proceedsCents - r.costBasisCents]),
      [['USDC', -25], ['ALP', 178], ['USDC', 0], ['USDC', 0]]);
    assert.equal(result.dispositions[1]?.costBasisCents, 700);
    assert.equal(walletReview({ ...empty, activity }).questions.length, 0);
    assert.equal(walletReview({ ...empty, activity: wallet }).questions[0]?.amountCents, 1000);
    assert.throws(() => csv(chain, 'f,2025-05-02,DEX_BUY,ALP,3,BTC,7,0,0.05,buy'), /quote/);
    assert.throws(() => runFifoLots([], csv(chain, 'f,2025-05-02,DEX_SELL,ALP,3,USDC,7,8,1,fee')), /fees/);
  });

  it('does not infer stock wash sales on spot assets or confuse option series with shares', () => {
    const activity = csv(exchange,
      'buy,2025-01-02,SPOT_BUY,ALP,1,10,10,0,-10,buy',
      'sell,2025-06-02,SPOT_SELL,ALP,1,9,9,0,9,sell',
      'repurchase,2025-06-03,SPOT_BUY,ALP,1,8,8,0,-8,buy');
    const { dispositions, openLots } = runFifoLots([], activity);
    assert.equal(detectWashSales(dispositions, openLots).rows[0]?.gainOrLossCents, -100);
    const symbol = 'ALP 260601C50';
    const options = runFifoLots([], [
      trade('opt', 'BUY_TO_OPEN', -520, { symbol }), trade('sold', 'SELL_TO_CLOSE', 470, { symbol }),
      trade('opt2', 'BUY_TO_OPEN', -300, { symbol: 'ALP 260601C55' }), trade('stock', 'BUY', -800),
      trade('index', 'BUY_TO_OPEN_1256', -650),
    ]);
    assert.equal(options.dispositions[0]?.ticker, symbol);
    assert.equal(options.dispositions[0]?.costBasisCents, 520);
    assert.deepEqual(options.openLots.map((r) => r.ticker), ['ALP 260601C55', 'ALP']);
    assert.equal(detectWashSales(options.dispositions, options.openLots).totalDisallowedCents, 0);
  });

  it('conserves fractional basis, correctly measures anniversaries and rejects future or invalid lots', () => {
    const lots = [lot('small', '2023-07-01', 100, '0.00000003')];
    const sold = runFifoLots(lots, [trade('s', 'SELL', 130, { date: '2024-07-01', quantity: '0.00000002' })]);
    assert.equal(sold.dispositions[0]?.term, 'short');
    assert.equal(sold.dispositions[0]?.costBasisCents, 67);
    assert.equal(sold.remainingLots[0]?.quantity, '0.00000001');
    assert.equal(sold.remainingLots[0]?.costCents, 33);
    assert.throws(() => runFifoLots([lot('later', '2026-01-01', 55)], [trade('s', 'SELL', 100)]), /too few/);
    assert.throws(() => runFifoLots([lot('invalid', '2025-02-29', 30)], []), /acquisition date/);
    assert.throws(() => runFifoLots([lot('invalid', '2025-01-01', -1)], []), /negative basis/);
    assert.throws(() => runFifoLots([], [trade('bad', 'BUY', 1, { symbol: '' })]), /symbol/);
    assert.throws(() => runFifoLots([], [trade('bad', 'BUY', 1, { date: '2025-13-01' })]), /transaction date/);
  });

  it('orders a large out-of-order opening book deterministically with exact split reconciliation', () => {
    const size = 5_000;
    const lots = Array.from({ length: size }, (_, i) => lot('id' + String(i), `2024-01-${String(1 + (size - i) % 28).padStart(2, '0')}`, i + 1));
    const result = runFifoLots(lots, [trade('sold', 'SELL', 321_987, { quantity: String(size) })]);
    const ordered = [...lots].sort((a, b) => a.dateAcquired.localeCompare(b.dateAcquired));
    assert.deepEqual(result.dispositions.map((r) => r.costBasisCents), ordered.map((r) => r.costCents));
    assert.equal(result.dispositions.reduce((sum, item) => sum + item.proceedsCents, 0), 321_987);
    assert.deepEqual(result.openLots, []);
  });

  it('uses vested share FMV, skips IRA sales and excludes unmatched stock award deposits from suspense', () => {
    const award = trade('vest', 'RSU_SHARES_DEPOSIT', 0, { costCents: 413, quantity: '2' });
    const ira = { ira: true, accountId: 'retirement' };
    const activity = [award, trade('ib', 'BUY', -500, ira), trade('is', 'SELL', 300, ira)];
    const result = runFifoLots([], activity);
    assert.equal(result.openLots[0]?.costBasisCents, 826);
    assert.equal(result.openLots.length, 1);
    assert.deepEqual(result.dispositions, []);
    assert.deepEqual(walletReview({ ...empty, activity }).questions, []);
    assert.throws(() => runFifoLots([], [{ ...award, costCents: 0 }]), /vesting value/);
    const fallback = runFifoLots([], [
      trade('buy', 'BUY', 0, { costCents: 70, feeCents: 2 }),
      trade('sell', 'SELL', 0, { costCents: 100, feeCents: 3 }),
    ]);
    assert.equal(fallback.dispositions[0]?.costBasisCents, 72);
    assert.equal(fallback.dispositions[0]?.proceedsCents, 97);
  });
});
