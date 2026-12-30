import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCsvTable } from '../src/activity/csv.ts';
import { runFifoLots } from '../src/activity/fifo.ts';
import { summarizeActivityImport } from '../src/activity/import-summary.ts';
import { parseActivityCsv } from '../src/activity/parse.ts';
import { newActivityRows, reconcileSales } from '../src/activity/statements.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { mergedLots } from '../src/return-workspace/map-input.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';

const broker = 'txn_id,date,account,action,symbol,quantity,price_usd,commission_fees_usd,net_cash_change_usd';
const desk = 'txn_id,date,txn_type,asset,quantity,spot_price_usd,gross_usd,fee_usd,net_usd_cash_change';
const statement = 'sale_txn_id,symbol,quantity,date_acquired,date_sold,term,basis_reported_to_irs,proceeds_box_1d,cost_basis_box_1e,wash_sale_disallowed_box_1g';
const digital = 'sale_txn_id,digital_asset,units_sold,date_acquired,date_sold,holding_period,basis_reported_to_irs,net_proceeds_box_1f,cost_basis_box_1g';
const buy = 'b,2025-03-04,A,BUY,ABC,10,10,0,-100';
const sale = 's,2026-05-04,A,SELL,ABC,-10,12,0,120';
const report = 's,ABC,-10,2025-03-04,2026-05-04,LONG_TERM,YES (BOX D),120,100,0';
const receipt = 'dep,2025-04-05,EXTERNAL_CRYPTO_DEPOSIT,ABC,1,10,0,0,0';
const start = emptyReturnWorkspace('1040', 2025);

function source(header: string, lines: string[], accountId = '', ira = false) {
  return parseActivityCsv({ filename: 'test.csv', text: [header, ...lines].join('\r\n'), accountId, ira });
}

describe('file validation before any activity is added', () => {
  it('preserves commas, escaped quotes, trailing empty fields and whitespace', () => {
    const data = parseCsvTable('\uFEFF"One",Two,Three\r\n "a ""quote"", b" ,\t"c",\n');
    assert.deepEqual(data.rows, [['a "quote", b', 'c', '']]);
    for (const bad of ['a,a\n1,2', 'a,A\n1,2', 'a,\n1,2', 'a,b\n1', 'a\n1,2', 'a\n"1', 'a\n1"2', 'a\n"1"2']) {
      assert.throws(() => parseCsvTable(bad));
    }
    assert.throws(() => parseCsvTable('a,'.repeat(40) + 'last\n1'), /too many/);
    assert.throws(() => parseCsvTable('a\n' + '1\n'.repeat(20001)), /row limit/);
    assert.throws(() => parseCsvTable('a\n' + 'x'.repeat(800000)), /character limit/);
  });

  it('requires an actual account and respects the account in the file', () => {
    const missing = broker.replace(',account', '');
    const withoutAccount = buy.replace(',A,', ',');
    assert.equal(source(broker, [buy], 'Desk').activity[0]?.accountId, 'A');
    assert.equal(source(missing, [withoutAccount], ' Desk ', true).activity[0]?.accountId, 'Desk');
    assert.equal(source(desk + ',account', [receipt + ',Cold']).activity[0]?.accountId, 'Cold');
    assert.throws(() => source(missing, [withoutAccount]), /account/);
    assert.throws(() => source(broker, [buy.replace(',A,', ',,')], ' \u200B'), /account/);
    assert.throws(() => source(desk, [receipt]), /account/);
    assert.throws(() => source(desk, [receipt], 'Cold', true), /IRA/);
    assert.throws(() => source(statement, [report], '', true), /IRA/);
  });

  it('rejects the entire file when even a single credit is invalid', () => {
    const interest = 'i,2025-06-01,A,INTEREST_CREDIT,CASH,0,0,0,250';
    const invalid = [
      interest.replace('i,', ','), interest.replace('06-01', '02-29'), interest.replace('CASH', ''),
      interest.replace('INTEREST_CREDIT', ''), interest.replace('250', ''), interest.replace('250', '$'),
      interest.replace('INTEREST_CREDIT', 'UNSUPPORTED'),
    ];
    for (const line of invalid) assert.throws(() => source(broker, [buy, line]), /data row 2/);
    const other = ['ROTH_CONTRIBUTION', 'ROTH_DIVIDEND', 'CASH_DIVIDEND', 'ACH_CASH_TRANSFER'];
    for (const action of other) assert.equal(source(broker, [interest.replace('INTEREST_CREDIT', action)]).activity.length, 1);
    assert.throws(() => source(desk, [receipt.replace(',1,', ',-1,')], 'Cold'), /positive/);
    assert.throws(() => source(broker, [buy, buy.replace('ABC', 'XYZ')]), /conflicting/);
  });

  it('rejects missing, malformed or conflicting quantities and amounts', () => {
    const bad = ['0', '-10', '1.000000001', '1e1', 'NaN', 'Infinity', '0x10'];
    for (const quantity of bad) assert.throws(() => source(broker, [buy.replace(',10,', ',' + quantity + ',')]));
    for (const cash of ['', '$', '-', '0', '-1', '1']) assert.throws(() => source(broker, [buy.replace('-100', cash)]));
    assert.throws(() => source(broker, [buy.slice(0, -5)]), /columns/);
    assert.throws(() => source(broker, [buy.replace(',10,0', ',-10,0')]), /negative/);
    assert.throws(() => source(broker, [sale.replace('120', '-125')]), /Net cash/);
    assert.throws(() => source(broker, [sale.replace('SELL', 'SELL_TO_OPEN')]), /Short trades/);
    assert.throws(() => source(broker, [sale.replace('12,0,120', '0,0,-120')]), /Net cash/);
    assert.throws(() => source(desk, ['i,2025-05-01,SPOT_BUY,ABC,10,10,100,0,-10'], 'Cold'), /Net cash/);
    assert.equal(source(broker, [buy.replace('10,0,-100', '0,0,-100')]).activity[0]?.proceedsCents, -10000);
    assert.equal(source(broker, ['r,2025-01-01,A,RSU_SHARES_DEPOSIT,ABC,2,0,0,0']).activity.length, 1);
  });

  it('preserves corroborated reverse cash signs and either signed trade volume for sales', () => {
    const alternate = source(broker, [buy.replace('-100', '100'), sale.replace('120', '-120')]);
    const normal = source(broker, [buy, sale.replace('-10', '10')]);
    assert.deepEqual(runFifoLots([], alternate.activity), runFifoLots([], normal.activity));
    const contract = source(broker, [
      'b,2025-01-01,A,BUY_TO_OPEN,ABC Q,2,1,-1,201',
      's,2025-02-01,A,SELL_TO_CLOSE,ABC Q,-2,2,-1,-399',
    ]);
    const { dispositions } = runFifoLots([], contract.activity);
    assert.equal(dispositions[0]?.costBasisCents, 20100);
    assert.equal(dispositions[0]?.proceedsCents, 39900);
    assert.equal(summarizeActivityImport('test.csv', alternate).proceeds, '120.00');
  });

  it('retains genuine zero and negative sale proceeds when fees consume the gross', () => {
    const buys = ['a,2025-01-02,A,BUY,ABC,1,1,0,-1', 'b,2025-01-03,A,BUY,ABC,1,1,0,-1'];
    const close = 's,2025-02-01,A,SELL,ABC,-2,0.01,0.05,-0.03';
    const negative = source(broker, [...buys, close]);
    assert.deepEqual(runFifoLots([], negative.activity).dispositions.map((row) => row.proceedsCents), [-2, -1]);
    assert.equal(summarizeActivityImport('test.csv', negative).proceeds, '-0.03');
    const zero = source(broker, [...buys, close.replace('0.05,-0.03', '0.02,0')]);
    assert.deepEqual(runFifoLots([], zero.activity).dispositions.map((row) => row.proceedsCents), [0, 0]);
    const fractional = source(broker, [...buys, 'p,2025-02-02,A,SELL,ABC,-0.5,1,0.50,0']);
    assert.equal(runFifoLots([], fractional.activity).dispositions[0]?.proceedsCents, 0);
    assert.equal(summarizeActivityImport('partial.csv', fractional).proceeds, '0.00');
  });

  it('uses net swap proceeds and rejects invalid gas or principal', () => {
    const chain = 'txn_id,date,onchain_action,asset,quantity,quote_currency,swap_principal_usdc,dex_lp_fee_usdc,paymaster_gas_fee_usdc';
    const swap = 's,2025-01-05,DEX_SELL,ABC,-2,USDC,10,0.10,0.03';
    const parsed = source(chain, [swap], 'Cold');
    assert.equal(summarizeActivityImport('trade.csv', parsed).proceeds, '9.87');
    assert.throws(() => source(chain, [swap.replace('0.03', '-0.03')], 'Cold'), /fees/);
    assert.throws(() => source(chain, [swap.replace('10,', '0,')], 'Cold'), /principal/);
  });

  it('requires valid statement evidence and leaves unknown dates for FIFO', () => {
    assert.equal(source(statement, [report]).lots[0]?.quantity, 10);
    assert.equal(source(statement, [report.replace('120,100', '-1,100')]).lots[0]?.proceedsCents, -100);
    for (const [before, after] of [
      ['s,', ','], ['ABC', ''], ['2025-', '2027-'], ['2026-', '2026-13-'], ['2025-03', '2025-13'],
      ['LONG_TERM', 'huh'], ['-10', '0'], ['-10', '1e1'], ['-10', '1000000000000000'],
      ['YES', 'MAYBE'], ['120,100', ',100'], ['120,100', '120,'], ['120,100', '120,-1'], ['100,0', '100,-1'],
    ] as const) assert.throws(() => source(statement, [report.replace(before, after)]));
    const unknown = source(digital, ['s,ABC,-10,UNKNOWN,2026-05-04,UNKNOWN,NO,120,0']);
    assert.throws(() => reconcileSales([], unknown.lots), /missing date/);
    const activity = source(desk, [
      'b,2025-03-04,SPOT_BUY,ABC,10,10,100,0,-100',
      's,2026-05-04,SPOT_SELL,ABC,-10,12,120,0,120',
    ], 'Cold').activity;
    const matched = reconcileSales(runFifoLots([], activity).dispositions, unknown.lots);
    assert.equal(matched[0]?.term, 'long');
    assert.equal(matched[0]?.costBasisCents, 10000);
  });
});

describe('duplicate activity and previously rolled balances', () => {
  it('counts repeats within and across files and survives serialization without double counting inventory', () => {
    const first = newActivityRows(start, source(broker, [buy, buy, sale]));
    assert.equal(first.duplicateCount, 1);
    const saved = { ...start, activity: first.activity };
    const duplicate = newActivityRows(saved, source(broker, [buy, buy, sale]));
    assert.equal(duplicate.duplicateCount, 3);
    assert.equal(duplicate.priorYearSkipped, 0);
    assert.equal(duplicate.activity.length, 0);
    const rolled = rollForwardWorkspace(saved);
    const reopened = JSON.parse(JSON.stringify(rolled)) as typeof rolled;
    const repeated = newActivityRows(reopened, source(broker, [buy, sale, sale]));
    const summary = summarizeActivityImport('repeated.csv', repeated);
    assert.equal(summary.duplicateCount, 2);
    assert.equal(summary.priorYearSkipped, 1);
    assert.equal(summary.importedCount, 0);
    const books = mergedLots({ ...reopened, activity: [...reopened.activity, ...repeated.activity] });
    assert.equal(books.openLots.length, 0);
    assert.equal(books.forms1099B[0]?.costBasisCents, 10000);
    assert.throws(() => newActivityRows(reopened, source(broker, [sale.replace('ABC', 'DEF')])), /changed/);
  });

  it('suppresses past sales and statements, while standalone returns may still reconstruct prior history', () => {
    const standalone = emptyReturnWorkspace('1040', 2026);
    const rolled = { ...standalone, savedYears: [{ taxYear: 2025 as const, snapshotId: 'snapshot' }] };
    const rows = source(broker, [buy, sale]);
    assert.equal(newActivityRows(standalone, rows).activity.length, 2);
    assert.deepEqual(newActivityRows(rolled, rows).activity.map((row) => row.txnId), ['s']);
    const old = 'past,ABC,10,2025-03-04,2025-05-04,SHORT_TERM,YES,110,100,0';
    const forms = source(statement, [old, report, report]);
    const first = newActivityRows(rolled, forms);
    assert.equal(first.lots.length, 2);
    assert.equal(first.priorYearSkipped, 1);
    const summary = summarizeActivityImport('statement.csv', first);
    assert.equal(summary.rows[0]?.symbol, 'ABC');
    assert.equal(summary.proceeds, '240.00');
    assert.equal(summary.costBasis, '200.00');
    assert.equal(summary.gainLoss, '40.00');
    const workspace = { ...rolled, individual: { ...rolled.individual, forms1099B: first.lots } };
    const repeated = newActivityRows(workspace, forms);
    assert.equal(repeated.duplicateCount, 2);
    assert.equal(repeated.priorYearSkipped, 1);
    assert.deepEqual(repeated.lots, []);
  });

  it('does not remove carried suspense or hide conflicts on a retained transfer', () => {
    const imported = source(desk, [receipt], 'Cold');
    const rolled = rollForwardWorkspace({ ...start, activity: imported.activity });
    const repeat = newActivityRows(rolled, imported);
    assert.equal(rolled.activity.length, 1);
    assert.equal(repeat.duplicateCount, 1);
    assert.equal(repeat.priorYearSkipped, 0);
    assert.throws(() => newActivityRows(rolled, source(desk, [receipt], 'Other')), /changed/);
  });
});
