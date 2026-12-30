import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addInvestmentIncome, emptyReturnWorkspace, parseActivityCsv, rollForwardWorkspace } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import type { ReturnWorkspace, WorkspaceActivity } from '../src/return-workspace/types.ts';
import { renderIrsScheduleSheetsHtml } from '../src/ui/irs-form-html.ts';
import { buildReturnFace } from '../src/workpapers/return-face.ts';

const base = emptyReturnWorkspace('1040', 2025);
const csv = 'txn_id,date,txn_type,asset,quantity,spot_price_usd,gross_usd,fee_usd,net_usd_cash_change';
const reward = 'r,2025-02-14,STAKING_REWARD_CREDIT,ABC,1,4.25,0,0,0';
const buy = 'b,2025-02-03,SPOT_BUY,ABC,1,10,10,0,-10';
const sale = 's,2025-02-05,SPOT_SELL,ABC,-1,14,14,0,14';
const manual = { stakingSymbol: 'ABC', stakingDate: '2025-02-14', stakingAccount: 'A', stakingQty: '1', stakingFmv: '6.75' };

function activity(...rows: string[]): readonly WorkspaceActivity[] {
  return parseActivityCsv({
    text: [csv, ...rows].join('\n'), filename: 'sample.csv', accountId: 'A', ira: false,
  }).activity;
}

function amounts(workspace: ReturnWorkspace) {
  const sheets = buildLiveGovernmentFormWorkstation(workspace);
  assert.ok(sheets.boxes.length);
  return new Map(sheets.boxes.map((box) => [box.boxId, box.columns.finalCents]));
}

function answer(workspace: ReturnWorkspace): boolean {
  return buildLiveGovernmentFormWorkstation(workspace).returnFace.digitalAssetsYes;
}

describe('Form 1040 digital asset question', () => {
  it('separates digital income from unrelated income for every supported year', () => {
    for (const year of [2024, 2025, 2026] as const) {
      const blank = emptyReturnWorkspace('1040', year);
      const ws = addInvestmentIncome(blank, { ...manual, stakingDate: String(year) + '-02-14' });
      const mixed = { ...ws, individual: { ...ws.individual, otherIncomeCents: 125 } };
      const live = buildLiveGovernmentFormWorkstation(mixed);
      assert.equal(live.returnFace.digitalAssetsYes, true);
      assert.equal(live.returnFace.taxYear, year);
      assert.equal(live.tieOut.rows.find((row) => row.line === '8v')?.amountCents, 675);
      const values = amounts(mixed);
      assert.equal(values.get('sch1:8v'), 675);
      assert.equal(values.get('sch1:8z'), 125);
      for (const line of ['sch1:9', 'sch1:10', '1040:8']) assert.equal(values.get(line), 800);
      assert.equal(workspaceToForm1040Input(mixed).otherIncomeCents, 800);
    }
    assert.match(renderIrsScheduleSheetsHtml(), /data-box="sch1:8v"/);
  });

  it('does not turn unrelated income or unclassified deposits into a digital asset receipt', () => {
    const cash = { ...base, individual: { ...base.individual, otherIncomeCents: 825 } };
    assert.equal(answer(cash), false);
    assert.equal(amounts(cash).get('sch1:8v'), 0);
    assert.equal(amounts(cash).get('sch1:8z'), 825);
    const deposits = activity('d,2025-06-07,EXTERNAL_CRYPTO_DEPOSIT,ABC,1,4.25,0,0,0');
    const unresolved = buildLiveGovernmentFormWorkstation({ ...cash, activity: deposits });
    assert.equal(unresolved.returnFace.digitalAssetsYes, false);
    assert.equal(unresolved.tieOut.wallet?.questions[0]?.kind, 'deposit');
  });

  it('classifies a known reward even before valuation and counts a matching manual valuation once', () => {
    const unpriced = { ...base, activity: activity(reward.replace('4.25', '')) };
    const unknown = buildLiveGovernmentFormWorkstation(unpriced);
    assert.equal(unknown.returnFace.digitalAssetsYes, true);
    assert.equal(unknown.tieOut.wallet?.questions[0]?.kind, 'staking');
    assert.equal(amounts(unpriced).get('sch1:8v'), 0);
    const imported = { ...base, activity: activity(reward) };
    assert.equal(answer(imported), true);
    assert.equal(amounts(imported).get('sch1:8v'), 425);
    const corrected = addInvestmentIncome(imported, manual);
    assert.equal(amounts(corrected).get('sch1:8v'), 675);
    assert.equal(amounts(corrected).get('sch1:8z'), 0);
    assert.equal(amounts(corrected).get('1040:8'), 675);
    assert.equal(answer(addInvestmentIncome(base, { stakingFmv: '2.50' })), true);
  });

  it('does not propagate a reward to other years just because the lot is still held', () => {
    const prior = reward.replace('2025-', '2024-');
    const future = reward.replace('2025-', '2026-').replace('r,', 'next,');
    const multiYear = { ...base, activity: activity(prior, future) };
    assert.equal(answer(multiYear), false);
    assert.equal(amounts(multiYear).get('sch1:8v'), 0);
    assert.equal(answer(rollForwardWorkspace(multiYear)), true);
    const rolled = rollForwardWorkspace(addInvestmentIncome(base, manual));
    assert.equal(rolled.lots[0]?.digitalAsset, true);
    assert.equal(answer(rolled), false);
    assert.equal(amounts(rolled).get('sch1:8v'), 0);
  });

  it('distinguishes fiat purchases and transfers between owned wallets from sales or swaps', () => {
    const purchase = { ...base, activity: activity(buy) };
    assert.equal(answer(purchase), false);
    const out = activity(buy, 'o,2025-02-04,CRYPTO_WITHDRAWAL,ABC,-1,10,0,0,0');
    const incoming = activity('i,2025-02-04,SELF_CUSTODY_DEPOSIT,ABC,1,10,0,0,0').map((r) => ({ ...r, accountId: 'B' }));
    const transfer = { ...base, activity: [...out, ...incoming] };
    assert.equal(answer(transfer), false);
    assert.equal(workspaceToForm1040Input(transfer).openSecurityLots?.length, 1);
    const sold = { ...base, activity: activity(buy, sale) };
    assert.equal(answer(sold), true);
    assert.equal(amounts(sold).get('sch1:8v'), 0);
    const swap = parseActivityCsv({
      text: ['txn_id,date,onchain_action,asset,quantity,quote_currency,swap_principal_usdc,dex_lp_fee_usdc,paymaster_gas_fee_usdc',
        'q,2025-05-03,DEX_BUY,ABC,1,USDC,5,0,0'].join('\n'),
      filename: 'swap.csv', accountId: 'A', ira: false,
    });
    const mint = activity('m,2025-05-02,USDC_MINT_CONVERSION,USDC,5,1,5,0,-5');
    assert.equal(answer({ ...base, activity: mint }), false);
    assert.equal(answer({ ...base, activity: [...mint, ...swap.activity] }), true);
  });

  it('checks the year of standalone sales and recognizes Form 1099-DA without a ticker heuristic', () => {
    const row = {
      description: 'ABC', dateSold: '2025-08-20', dateAcquired: '2025-05-01', term: 'short' as const,
      costBasisCents: 850, proceedsCents: 900, basisReportedToIrs: false,
    };
    const input = workspaceToForm1040Input(base);
    assert.equal(buildReturnFace({ ...input, forms1099B: [row] }).digitalAssetsYes, false);
    assert.equal(buildReturnFace({ ...input, forms1099B: [{ ...row, statement: '1099-DA' }] }).digitalAssetsYes, true);
    assert.equal(buildReturnFace({ ...input, forms1099B: [{ ...row, digitalAsset: true }] }).digitalAssetsYes, true);
    for (const dateSold of ['2024-12-31', '2026-01-01']) {
      const forms1099B = [{ ...row, dateSold, digitalAsset: true }];
      assert.equal(buildReturnFace({ ...input, forms1099B }).digitalAssetsYes, false);
    }
    assert.equal(buildReturnFace({ ...input, digitalAssetIncomeCents: 150, otherIncomeCents: 150 }).digitalAssetsYes, true);
  });

  it('keeps known receipts and digital sales on the draft header while withholding incomplete amounts', () => {
    const draft = { ...base, activity: activity(sale) };
    assert.equal(buildLiveGovernmentFormWorkstation(draft).boxes.length, 0);
    assert.equal(answer(draft), true);
    const stock = { ...base, activity: activity(sale).map((r) => ({ ...r, digitalAsset: false, action: 'SELL' })) };
    assert.equal(answer(stock), false);
    assert.equal(answer(addInvestmentIncome(stock, manual)), true);
    assert.equal(answer({ ...draft, activity: draft.activity.map((r) => ({ ...r, ira: true })) }), false);
  });
});
