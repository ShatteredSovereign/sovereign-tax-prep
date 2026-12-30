/** Synthetic USD reconciliations, reviewable corrections and adjusted December holdings. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import {
  addOpeningLot, applyOpeningRefresh, emptyReturnWorkspace, parseActivityCsv, previewOpeningRefresh,
  rollForwardWorkspace, saveCustodialCash, workspaceReview,
} from '../src/return-workspace/actions.ts';
import { custodialCash } from '../src/return-workspace/custodial-cash.ts';
import { CUSTODY_CLIENT, custodyPapers } from '../src/ui/custodial-cash-client.ts';

const broker = 'txn_id,date,account,action,symbol,quantity,price_usd,commission_fees_usd,net_cash_change_usd';
const exchange = 'txn_id,date,txn_type,asset,quantity,spot_price_usd,gross_usd,fee_usd,net_usd_cash_change';
const chain = 'txn_id,date,onchain_action,asset,quantity,quote_currency,swap_principal_usdc,dex_lp_fee_usdc,paymaster_gas_fee_usdc';
const start = emptyReturnWorkspace('1040', 2025);
function activity(header: string, rows: string[], accountId = 'Tax', ira = false) {
  return parseActivityCsv({ text: [header, ...rows].join('\n'), filename: 'source.csv', accountId, ira }).activity;
}
const imported = {
  ...start,
  activity: activity(broker, [
    'x,2024-12-31,Tax,ACH_CASH_TRANSFER,USD,0,0,0,555.00',
    'a,2025-01-01,Tax,ACH_CASH_TRANSFER,USD,0,0,0,100.00',
    'b,2025-05-20,Tax,BUY,ABC,2,20.00,0.25,-40.25',
    'c,2025-12-31,Tax,CASH_DIVIDEND,ABC,0,0,0,0.25',
    'd,2026-01-02,Tax,BUY,XYZ,1,35,0,-35',
  ]),
};
const first = saveCustodialCash(imported, { accountId: 'Tax', opening: '40.00', statement: '100' });

describe('custodial USD', () => {
  it('keeps zero distinct from missing evidence and counts only net USD from the selected year', () => {
    const unknown = custodialCash(imported)[0]!;
    assert.equal(unknown.endingCents, undefined);
    assert.equal(unknown.differenceCents, undefined);
    assert.equal(unknown.inflowCents, 10025);
    assert.equal(unknown.outflowCents, 4025);
    assert.equal(unknown.count, 3);
    const entered = saveCustodialCash(first, { accountId: 'Tax', opening: '0' });
    const row = custodialCash(entered)[0]!;
    assert.equal(row.endingCents, 6000);
    assert.equal(row.differenceCents, -4000);
    assert.throws(() => rollForwardWorkspace(entered), /Reconcile.*Tax/);
    const cleared = saveCustodialCash(entered, { accountId: 'Tax', opening: '', statement: '' });
    assert.equal(custodialCash(cleared)[0]?.openingCashCents, undefined);
    assert.deepEqual(cleared.cashStatements, []);
    assert.throws(() => saveCustodialCash(imported, { accountId: 'other', opening: '1' }), /Choose/);
    assert.throws(() => saveCustodialCash({ ...imported, form: '1065' }, { accountId: 'Tax' }), /1040/);
    for (const opening of ['-', '1.231', true]) {
      assert.throws(() => saveCustodialCash(imported, { accountId: 'Tax', opening }));
    }
  });

  it('separates exchange cash, token-only swaps and retirement contributions', () => {
    const sources = [
      ...activity(exchange, [
        'a,2025-01-02,USDC_MINT_CONVERSION,USDC,100,1,100,0,-100',
        'b,2025-01-03,USDC_REDEEM_CONVERSION,USDC,-30,1,30,0.20,29.80',
        'c,2025-01-04,CRYPTO_WITHDRAWAL,USDC,-50,1,50,0.15,-0.15',
        'd,2025-01-05,EXTERNAL_CRYPTO_DEPOSIT,USDC,600,1,600,0,0',
      ], 'Exchange'),
      ...activity(chain, ['e,2025-01-06,DEX_BUY,ABC,2,USDC,40,2,1'], 'Hardware'),
      ...activity(broker, ['f,2025-01-05,Roth,ROTH_CONTRIBUTION,USD,0,0,0,500'], '', true),
    ];
    const ws = saveCustodialCash({ ...start, activity: sources }, { accountId: 'Exchange', opening: '150' });
    const rows = custodialCash(ws);
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.inflowCents, 2980);
    assert.equal(rows[0]?.outflowCents, 10015);
    assert.equal(rows[0]?.endingCents, 7965);
    assert.equal(rows[1]?.inflowCents, 50000);
    assert.equal(rows[1]?.kind, 'ira');
    assert.throws(() => saveCustodialCash(ws, { accountId: 'Hardware', opening: '25' }), /Choose/);
    const wallet = { accountId: 'Gone', label: 'Wallet', kind: 'wallet' as const };
    assert.deepEqual(custodialCash({ ...start, accounts: [wallet] }), []);
    assert.throws(() => saveCustodialCash({ ...start, accounts: [wallet] }, { accountId: 'Gone' }));
    assert.deepEqual(rollForwardWorkspace({ ...start, accounts: [wallet] }).accounts, [wallet]);
  });

  it('withholds cash totals for missing or inconsistent activity evidence', () => {
    const blank = activity(broker, ['a,2025-01-01,Tax,ACH_CASH_TRANSFER,USD,0,0,0,']);
    const ws = saveCustodialCash({ ...start, activity: blank }, { accountId: 'Tax', opening: '0' });
    const review = custodialCash(ws)[0]!;
    assert.match(review.problem, /Missing net USD/);
    assert.equal(review.endingCents, undefined);
    assert.throws(() => rollForwardWorkspace(ws), /Missing net USD/);
    const other = { ...ws, activity: blank.map(row => ({ ...row, ira: true })) };
    assert.match(custodialCash(other)[0]!.problem, /inconsistent/);
    const unmatched = saveCustodialCash(imported, { accountId: 'Tax', statement: '60' });
    assert.throws(() => rollForwardWorkspace(unmatched), /Reconcile/);
  });

  it('uses the import currency for transfers even when the action names are ambiguous', () => {
    const wallet = activity(chain, [
      'one,2025-01-06,INBOUND_TRANSFER,USDC,2,USDC,2,0,0',
      'two,2025-01-07,TRANSFER_IN,USDC,5,USDC,5,0,0',
    ], 'Offline');
    const cash = activity(exchange, ['three,2025-01-08,OUTBOUND_TRANSFER,USDC,-5,1,5,0.04,-0.04'], 'Exchange');
    const result = custodialCash({ ...start, activity: [...wallet, ...cash] });
    assert.equal(result.length, 1);
    assert.equal(result[0]?.accountId, 'Exchange');
    assert.equal(result[0]?.outflowCents, 4);
  });

  it('carries calculated cash only, reviews corrections and protects the later statement and edits', () => {
    const next = rollForwardWorkspace(first);
    assert.equal(next.accounts[0]?.openingCashCents, 10000);
    assert.equal(next.cashStatements, undefined);
    assert.equal(custodialCash(next)[0]?.endingCents, 6500);
    const saved = saveCustodialCash(next, { accountId: 'Tax', statement: '65' });
    const corrected = saveCustodialCash(first, { accountId: 'Tax', opening: '45', statement: '105' });
    const preview = previewOpeningRefresh(corrected, saved);
    assert.equal(preview.status, 'review');
    assert.match(preview.changes.join(' '), /Tax.*opening USD.*100\.00.*105\.00/);
    const refreshed = applyOpeningRefresh(corrected, saved, preview.token!);
    assert.equal(custodialCash(refreshed)[0]?.differenceCents, 500);
    assert.deepEqual(refreshed.cashStatements, saved.cashStatements);
    assert.equal(previewOpeningRefresh(corrected, refreshed).status, 'current');
    const changed = saveCustodialCash(saved, { accountId: 'Tax', opening: '101' });
    assert.equal(previewOpeningRefresh(corrected, changed).status, 'blocked');
    assert.throws(() => applyOpeningRefresh(corrected, changed, preview.token!));
    const stale = saveCustodialCash(first, { accountId: 'Tax', statement: '500' });
    assert.equal(previewOpeningRefresh(stale, saved).status, 'blocked');
    const removed = saveCustodialCash(first, { accountId: 'Tax', opening: '', statement: '' });
    assert.match(previewOpeningRefresh(removed, saved).changes.join(' '), /not entered/);
  });

  it('detects changes in prior net cash alone without putting extra tax basis into USD', () => {
    const original = saveCustodialCash(first, { accountId: 'Tax', statement: '' });
    const saved = rollForwardWorkspace(original);
    const extra = activity(broker, ['extra,2025-12-30,Tax,ACH_CASH_TRANSFER,USD,0,0,0,-125.10']);
    const corrected = { ...original, activity: [...original.activity, ...extra] };
    const review = previewOpeningRefresh(corrected, saved);
    assert.equal(review.status, 'review');
    const revised = applyOpeningRefresh(corrected, saved, review.token!);
    assert.equal(revised.accounts[0]?.openingCashCents, -2510);
    assert.deepEqual(revised.lots, saved.lots);
    assert.deepEqual(revised.activity, saved.activity);
  });
});

describe('custodial review', () => {
  it('excludes January positions and uses the rollover basis without altering source cash', () => {
    const opening = addOpeningLot(start, { accountId: 'Tax', symbol: 'ABC', quantity: '1', dateAcquired: '2024-02-01', cost: '80' });
    const ws = { ...opening, activity: activity(broker, [
      'sell,2025-12-08,Tax,SELL,ABC,-1,50,0,50',
      'buy,2025-12-10,Tax,BUY,ABC,1,55,0,-55',
      'later,2026-01-02,Tax,BUY,XYZ,1,15,0,-15',
    ]) };
    const review = workspaceReview(ws, true).investmentReview;
    assert.deepEqual(review?.holdings, rollForwardWorkspace(ws).lots);
    assert.equal(review?.holdings?.length, 1);
    assert.equal(review?.holdings?.[0]?.costCents, 8500);
    assert.equal(review?.cash?.[0]?.outflowCents, 5500);
    assert.equal(workspaceReview(ws, false).investmentReview, undefined);
    assert.equal(workspaceReview({ ...ws, openingReviewWarning: 'Review first' }, true).investmentReview, undefined);
    assert.equal(workspaceReview({ ...ws, lots: [] }, true).investmentReview?.holdings, undefined);
  });

  it('renders a separate account control, statement mismatch and unknown retirement basis safely', () => {
    assert.match(custodyPapers(), /id="rw-cash-account"/);
    const script = new Script(CUSTODY_CLIENT + '\nrwCashTable(rows) + rwHoldingsTable(lots)');
    const markup = script.runInNewContext({
      rows: [{ label: '<Account>', count: 1, openingCashCents: 0, differenceCents: 5 }],
      lots: [{ accountId: 'IRA', ira: true, symbol: '<SYM>', quantity: '1.25', dateAcquired: '2020-01-01', costCents: null }],
      esc: (value: string) => value.replaceAll('<', '&lt;'), gfMoney: String, rwSourceNumber: String,
    }) as string;
    assert.match(markup, /Review difference/);
    assert.match(markup, /Unknown \(retirement\)/);
    assert.match(markup, /1\.25/);
    assert.doesNotMatch(markup, /<Account>|<SYM>/);
  });

  it('distinguishes missing retirement cost from verified zero in both correction directions', () => {
    const lot = { accountId: 'Roth', symbol: 'XYZ', quantity: '20', dateAcquired: '2023-01-01', ira: true };
    const unknown = addOpeningLot(start, lot);
    const known = addOpeningLot(start, { ...lot, cost: '0' });
    assert.equal(workspaceReview(unknown, true).investmentReview?.holdings?.[0]?.costCents, null);
    const zero = previewOpeningRefresh(known, rollForwardWorkspace(unknown));
    assert.match(zero.changes.join(' '), /Unknown \(retirement\).*\$0\.00/);
    const missing = previewOpeningRefresh(unknown, rollForwardWorkspace(known));
    assert.match(missing.changes.join(' '), /\$0\.00.*Unknown \(retirement\)/);
  });

  it('prevents unsaved dollar edits moving to a different account or return', () => {
    const picker = { dataset: {}, value: '', add() {}, replaceChildren() {}, onchange() {} };
    const field = { value: '' };
    const reset = { onclick() {} };
    const controls = new Map<string, object>([
      ['rw-cash-account', picker], ['rw-cash-open', field], ['rw-cash-statement', {}],
      ['rw-cash-save', {}], ['rw-cash-reset', reset],
    ]);
    const rows = [{ accountId: 'A', openingCashCents: 15 }, { accountId: 'B', openingCashCents: 25 }];
    const script = new Script(CUSTODY_CLIENT + '\nrwCashEditor(scope, rows)');
    const context = {
      document: { getElementById: (key: string) => controls.get(key) }, Option: class { selected = false; },
      rwError() {}, rwContractDollars: (n: number) => n == null ? '' : (n / 100).toFixed(2),
    };
    script.runInNewContext({ ...context, scope: 'first', rows });
    assert.equal(field.value, '0.15');
    field.value = '4';
    picker.value = 'B';
    picker.onchange();
    assert.equal(picker.value, 'A');
    assert.equal(field.value, '4');
    reset.onclick();
    picker.value = 'B';
    picker.onchange();
    assert.equal(field.value, '0.25');
    script.runInNewContext({ ...context, scope: 'second', rows: [] });
    assert.equal(field.value, '');
    assert.equal(picker.value, '');
  });
});
