/** Synthetic two-year corrections. A preview must never mutate either year. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addOpeningLot, addW2, emptyReturnWorkspace, upsertScheduleC } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { applyOpeningRefresh, previewOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { rollForwardWorkspace } from '../src/return-workspace/rollover.ts';
import type { ReturnWorkspace, WorkspaceActivity } from '../src/return-workspace/types.ts';

const start = emptyReturnWorkspace('1040', 2025);
const lot = { symbol: 'XYZ', accountId: 'A', quantity: '1', cost: '9000', dateAcquired: '2025-10-01' };
const wages = { employerName: 'Employer', wages: '55000', federalWithheld: '1000' };
function trade(txnId: string, date: string, action: string, proceedsCents: number): WorkspaceActivity {
  return { txnId, date, action, proceedsCents, accountId: 'A', symbol: 'XYZ', quantity: '1', ira: false,
    costCents: 0, feeCents: 0, sourceFile: 'source.csv' };
}
const sale = trade('sale', '2025-12-24', 'SELL', 400000);
const purchase = trade('purchase', '2026-01-03', 'BUY', -410000);
const resale = trade('resale', '2026-07-10', 'SELL', 1100000);
const before = { ...addOpeningLot(start, lot), activity: [sale] };
const after = { ...before, activity: [sale, purchase] };

function persisted<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
function refresh(prior: ReturnWorkspace, later: ReturnWorkspace) {
  const preview = previewOpeningRefresh(prior, later);
  assert.equal(preview.status, 'review', preview.message);
  assert.ok(preview.token);
  return applyOpeningRefresh(prior, later, preview.token);
}
function blocked(prior: ReturnWorkspace, later: ReturnWorkspace, message: RegExp) {
  const preview = previewOpeningRefresh(prior, later);
  assert.equal(preview.status, 'blocked');
  assert.equal(preview.token, undefined);
  assert.match(preview.message, message);
  assert.throws(() => applyOpeningRefresh(prior, later, 'unreviewed'), message);
}
function line(ws: ReturnWorkspace, box: string) {
  return buildLiveGovernmentFormWorkstation(ws).boxes.find(b => b.boxId === box)?.columns.finalCents;
}

describe('corrected investment openings', () => {
  it('reviews a late January buy, matches an independently imported file once and preserves later wages and sale', () => {
    const saved = addW2({ ...rollForwardWorkspace(before), activity: [{ ...purchase, sourceFile: 'renamed.csv' }, resale] }, wages);
    const original = JSON.stringify([after, saved]);
    const preview = previewOpeningRefresh(after, saved);
    assert.equal(preview.status, 'review');
    assert.match(preview.changes.join(' '), /Short-term.*2,000\.00 to \$0\.00.*Match existing.*deferred \$5,000\.00/);
    assert.equal(JSON.stringify([after, saved]), original);
    const ws = applyOpeningRefresh(persisted(after), persisted(saved), preview.token!);
    assert.deepEqual(ws.activity, saved.activity);
    assert.deepEqual(ws.individual.w2s, saved.individual.w2s);
    assert.deepEqual(ws.replacementBasis, [{ txnId: purchase.txnId, extraCents: 500000 }]);
    assert.equal(line(saved, 'schD:16'), 490000);
    assert.equal(line(ws, 'schD:16'), 190000);
    assert.equal(ws.audit.at(-1)?.action, 'refresh-opening');
    assert.equal(previewOpeningRefresh(after, ws).status, 'current');
    assert.throws(() => applyOpeningRefresh(after, ws, preview.token!), /review changed/);
    const reversed = refresh(before, persisted(ws));
    assert.deepEqual(reversed.activity, saved.activity);
    assert.deepEqual(reversed.replacementBasis, []);
    assert.equal(line(reversed, 'schD:16'), 490000);
  });

  it('updates unsold basis, retains newly entered lots, and preserves a later-year business and prior audit', () => {
    const first = addOpeningLot(start, lot);
    const corrected = addOpeningLot(first, { ...lot, editLot: 'lot-1', cost: '8400' });
    const rolled = addOpeningLot(rollForwardWorkspace(first), { ...lot, symbol: 'NEW', cost: '35', dateAcquired: '2026-01-01' });
    const later = upsertScheduleC(rolled, { businessName: 'Studio', grossReceipts: '800', returnsAndAllowances: '50', operatingExpenses: '150' });
    const review = previewOpeningRefresh(corrected, later).changes.join(' ');
    assert.match(review, /A · XYZ · 1 unit · 2025-10-01.*9,000\.00.*8,400\.00/);
    assert.doesNotMatch(review, /lot-1/);
    const updated = refresh(corrected, later);
    assert.deepEqual(updated.lots.map(r => [r.costCents, r.manualEntryYear]), [[840000, 2025], [3500, 2026]]);
    assert.deepEqual(updated.individual.scheduleC, later.individual.scheduleC);
    assert.deepEqual(updated.audit.slice(0, -1), later.audit);
    const removed = refresh(before, updated);
    assert.deepEqual(removed.lots, [later.lots[1]]);
    assert.equal(removed.individual.shortTermCapitalLossCarryforwardCents, 200000);
  });

  it('preserves independent same-day FIFO order when matching a previously imported January trade', () => {
    const first = { ...purchase, txnId: 'earlier', proceedsCents: -300000 };
    const later = { ...rollForwardWorkspace(before), activity: [first, purchase, resale] };
    const revised = refresh(after, later);
    assert.deepEqual(revised.activity.map(r => r.txnId), ['earlier', 'purchase', 'resale']);
    assert.equal(line(revised, 'f8949:I-2h'), 800000);
    const stillEarlier = { ...purchase, txnId: 'new' };
    const latest = refresh({ ...after, activity: [sale, purchase, stillEarlier] }, revised);
    assert.deepEqual(latest.activity.map(r => r.txnId), ['earlier', 'purchase', 'new', 'resale']);
    blocked({ ...after, activity: [sale, stillEarlier, purchase] }, latest, /different order/);
  });

  it('carries both loss terms, including a corrected long-term holding period', () => {
    const first = { ...addOpeningLot(start, { ...lot, dateAcquired: '2023-10-01' }), activity: [sale] };
    const saved = rollForwardWorkspace(first);
    assert.equal(saved.individual.longTermCapitalLossCarryforwardCents, 200000);
    const changed = refresh(before, saved);
    assert.equal(changed.individual.shortTermCapitalLossCarryforwardCents, 200000);
    assert.equal(changed.individual.longTermCapitalLossCarryforwardCents, 0);
    const purchased = refresh(after, changed);
    assert.deepEqual(purchased.activity, [purchase]);
    assert.equal(purchased.individual.shortTermCapitalLossCarryforwardCents, 0);
  });

  it('refuses changed source, changed destination, cross-client and stale approval requests', () => {
    const saved = rollForwardWorkspace(before);
    const review = previewOpeningRefresh(after, saved);
    assert.throws(() => applyOpeningRefresh(after, addW2(saved, wages), review.token!), /review changed/);
    assert.throws(() => applyOpeningRefresh(addW2(after, wages), saved, review.token!), /review changed/);
    assert.throws(() => applyOpeningRefresh(after, saved, ''), /review changed/);
    blocked({ ...before, returnId: 'one' }, { ...saved, returnId: 'two' }, /same client/);
    blocked(before, { ...saved, form: '1065' }, /same client/);
    blocked(before, before, /consecutive/);
    blocked(after, { ...saved, investmentOpening: undefined }, /predates/);
    blocked(after, { ...saved, investmentOpening: { ...saved.investmentOpening!, sourceYear: 2024 } }, /incomplete/);
    assert.equal(previewOpeningRefresh(before, { ...saved, investmentOpening: undefined }).status, 'current');
  });

  it('offers reviewed taxpayer corrections only when the saved identity was not independently edited', () => {
    const named = { ...before, individual: { ...before.individual, taxpayer: { ...before.individual.taxpayer, firstName: 'Ari', city: 'Lincoln' } } };
    const saved = addW2(persisted(rollForwardWorkspace(before)), wages);
    const preview = previewOpeningRefresh(named, saved);
    assert.equal(preview.status, 'review');
    assert.match(preview.changes.join(' '), /first name, city/);
    assert.doesNotMatch(preview.changes.join(' '), /Ari|Lincoln/);
    const revised = refresh(named, saved);
    assert.equal(revised.individual.taxpayer.firstName, 'Ari');
    assert.deepEqual(revised.individual.w2s, saved.individual.w2s);
    assert.equal(previewOpeningRefresh(named, revised).status, 'current');
    const changed = { ...saved, individual: { ...saved.individual, taxpayer: { ...saved.individual.taxpayer, city: 'Boise' } } };
    blocked(named, changed, /Other opening data/);
    assert.throws(() => applyOpeningRefresh(named, changed, preview.token!));
  });

  it('blocks conflicting current entries, invalid revisions and changes outside investment openings', () => {
    const saved = rollForwardWorkspace(before);
    assert.equal(previewOpeningRefresh(before, saved).status, 'current');
    blocked(after, { ...saved, activity: [{ ...purchase, proceedsCents: -700000 }] }, /Both years changed transaction/);
    blocked(after, { ...saved, individual: { ...saved.individual, shortTermCapitalLossCarryforwardCents: 100 } }, /Both years changed/);
    blocked({ ...after, individual: { ...after.individual, filingStatus: 'mfj' } }, saved, /Other opening data/);
    blocked({ ...before, activity: [sale, sale, { ...sale, txnId: 'excess' }] }, saved, /incomplete/);
    blocked(after, { ...saved, activity: [{ ...resale, quantity: '10' }] }, /Resolve the later/);
    const withLot = addOpeningLot(start, lot);
    const revised = addOpeningLot(withLot, { ...lot, editLot: 'lot-1', cost: '8123' });
    const later = rollForwardWorkspace(withLot);
    blocked(revised, { ...later, lots: [] }, /Both years changed lot/);
    blocked(revised, { ...later, lots: later.lots.map(r => ({ ...r, costCents: 100 })) }, /Both years changed lot/);
    blocked(revised, { ...later, lots: [...later.lots, ...later.lots] }, /duplicate lot/);
  });

  it('blocks an independently entered opening even if it has a different local lot ID', () => {
    const current = addOpeningLot(rollForwardWorkspace(start), lot);
    const incoming = { ...start, activity: [trade('other-id', lot.dateAcquired, 'BUY', -900000)] };
    blocked(incoming, current, /matches a manual opening/);
    const changed = { ...after, activity: [sale, { ...purchase, proceedsCents: -420000 }] };
    const saved = rollForwardWorkspace(after);
    assert.equal(refresh(changed, saved).activity[0]?.proceedsCents, -420000);
    blocked(changed, { ...saved, activity: [] }, /Both years changed transaction/);
  });

  it('keeps split reports together and preserves later-only income and account details', () => {
    const report = { saleTxnId: 'split', description: 'XYZ', term: 'short' as const, dateAcquired: '2026-01-01',
      dateSold: '2026-02-01', quantity: 1, costBasisCents: 500, proceedsCents: 700, basisReportedToIrs: true };
    const receipt = { rewardId: 'reward', date: '2026-04-01', accountId: 'wallet', symbol: 'TKN', fmvCents: 400, quantity: '' };
    const vest = { vestId: 'vest', symbol: 'XYZ', vestDate: '2026-05-01', shares: '1', fmvPerShareCents: 100, wagesIncludedInW2: true };
    const entered = {
      ...start, accounts: [{ accountId: 'wallet', kind: 'wallet' as const, label: 'New' }],
      individual: { ...start.individual, forms1099B: [report, report], stakingRewards: [receipt], rsuVests: [vest] },
    };
    const saved = rollForwardWorkspace(start);
    const applied = refresh(entered, saved);
    assert.deepEqual(applied.individual.forms1099B, [report, report]);
    assert.deepEqual(applied.individual.stakingRewards, [receipt]);
    assert.deepEqual(applied.individual.rsuVests, [vest]);
    assert.deepEqual(applied.accounts, entered.accounts);
    assert.equal(previewOpeningRefresh(entered, applied).status, 'current');
    const corrected = { ...entered, accounts: [{ ...entered.accounts[0]!, label: 'Revised' }] };
    assert.equal(refresh(corrected, applied).accounts[0]?.label, 'Revised');
  });

  it('rejects corrupted identifiers and duplicate baseline records without changing this year', () => {
    const current = rollForwardWorkspace(after);
    const original = current.investmentOpening!;
    const invalid = { ...original, rows: [...original.rows, ...original.rows] };
    const prior = { ...after, accounts: [{ accountId: '', label: 'Missing ID', kind: 'taxable' as const }] };
    blocked(prior, current, /missing identifier/);
    blocked(after, { ...current, investmentOpening: invalid }, /incomplete/);
    assert.equal(current.investmentOpening?.rows.length, 2);
    assert.equal(previewOpeningRefresh(after, current).status, 'current');
    const unidentified = { dateSold: '2026-03-09', description: 'XYZ', dateAcquired: '2026-01-10', term: 'short' as const,
      basisReportedToIrs: false, costBasisCents: 100, proceedsCents: 110, quantity: 1 };
    const report = { ...start, individual: { ...start.individual, forms1099B: [unidentified] } };
    const restored = refresh(report, rollForwardWorkspace(start));
    assert.deepEqual(restored.individual.forms1099B, [unidentified]);
  });
});
