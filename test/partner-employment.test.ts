/** Form 1065 self-employment worksheet, lines 1d and 2. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeForm1065, computeForm1120S } from '../src/federal/business.ts';
import { addDisposition, addOwner, emptyReturnWorkspace } from '../src/return-workspace/actions.ts';
import { saveBusinessAmounts, selectOwner } from '../src/return-workspace/business-fields.ts';
import { reconciliationChecks } from '../src/return-workspace/business-schedules.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';

function equipmentSale(acquisitionDate: string, proceeds: string, accumulated: string): ReturnWorkspace {
  const paper = saveBusinessAmounts(emptyReturnWorkspace('1065', 2025), { gross: '10000' });
  const first = addOwner(paper, { name: 'Quill', ownershipPercent: '75', outsideBasis: '0', openingCapital: '0' });
  const second = addOwner(first, { name: 'Elm', ownershipPercent: '25', outsideBasis: '0', openingCapital: '0' });
  return addDisposition(second, {
    description: 'Machine', dateSold: '2025-09-01', acquisitionDate, proceeds, cost: '2700', accumulated,
  });
}

function cents(ws: ReturnWorkspace, keys: string[]) {
  const lines = new Map(buildLiveGovernmentFormWorkstation(ws).boxes.map(row => [row.boxId, row]));
  return keys.map(key => {
    const box = lines.get(key);
    assert.ok(box && !box.unsupported, key);
    return box.columns.finalCents;
  });
}

function earningsCheck(ws: ReturnWorkspace) {
  const check = buildLiveGovernmentFormWorkstation(ws).tieOut.checks.find(c => c.checkId === 'partner-earnings');
  assert.ok(check);
  return check;
}

const enterprise = {
  taxYear: 2025, entityName: 'Workshop', ein: '', grossReceiptsCents: 10001,
  owners: [
    { name: 'A', tin: '', ownershipBps: 5000, generalPartner: true },
    { name: 'B', tin: '', ownershipBps: 5000, generalPartner: true },
  ],
} as const;

describe('Partnership disposition and self-employment reporting', () => {
  it('keeps both short and long equipment gains in box 1 and out of K 14a and both partners’ box 14', () => {
    for (const [date, line] of [['2024-09-01', '10'], ['2024-08-31', '13']] as const) {
      const sale = equipmentSale(date, '800', '2700');
      assert.deepEqual(cents(sale, ['f4797:' + line, 'f4797:17', 'f1065:6', 'f1065:23', 'f1065K:1', 'f1065K:14a']),
        [80000, 80000, 80000, 1080000, 1080000, 1000000]);
      const ownerLines = ['f1065K1:1', 'f1065K1:14', 'f1065K1:L-end', 'partnerBasis:9'];
      assert.deepEqual(cents(selectOwner(sale, { index: 0 }), ownerLines), [810000, 750000, 810000, 810000]);
      assert.deepEqual(cents(sale, ownerLines), [270000, 250000, 270000, 270000]);
      const check = earningsCheck(sale);
      assert.match(check.label, /Internal check.*14a/);
      assert.equal(check.differenceCents, 0);
      assert.equal(check.rightCents, 1000000);
    }
  });

  it('adds back a short-term ordinary loss without adding a separately stated loss twice', () => {
    const short = equipmentSale('2025-03-04', '1900', '0');
    const long = equipmentSale('2023-02-03', '1900', '0');
    const keys = ['f4797:17', 'f1065K:1', 'f1065K:10', 'f1065K:14a', 'f1065K1:14'];
    assert.deepEqual(cents(short, keys), [-80000, 920000, 0, 1000000, 250000]);
    assert.deepEqual(cents(long, keys), [0, 1000000, -80000, 1000000, 250000]);
    assert.equal(earningsCheck(short).differenceCents, 0);
    assert.match(earningsCheck(short).detail, /4797 line 17 .*800\.00/);
  });

  it('withholds the internal earnings comparison when owner or rental facts need review', () => {
    const draft = emptyReturnWorkspace('1065', 2025);
    const none = earningsCheck(draft);
    assert.equal(none.passed, false);
    assert.equal(none.differenceCents, null);
    const owners = enterprise.owners.map(o => ({ ...o, generalPartner: false }));
    const limited = { ...draft, business: { ...draft.business, owners } };
    assert.match(earningsCheck(limited).detail, /limited partner/);
    const rental = saveBusinessAmounts(equipmentSale('2024-01-01', '800', '2700'), { 'rent-cost': '5' });
    assert.match(earningsCheck(rental).detail, /rental/);
    assert.equal(earningsCheck(rental).passed, false);
  });

  it('flags an independent difference if K-1 earnings disagree with the signed disposition worksheet', () => {
    const draft = emptyReturnWorkspace('1065', 2025);
    const papers = { ...draft.business, owners: enterprise.owners };
    const result = computeForm1065({ ...enterprise, ordinaryDispositionCents: -112 });
    const wrong = result.k1s.map(k1 => ({ ...k1, selfEmploymentEarningsCents: k1.ordinaryBusinessIncomeCents }));
    const checks = reconciliationChecks(papers, { ...result, k1s: wrong }, -112);
    const mismatch = checks.find(c => c.checkId === 'partner-earnings');
    assert.equal(mismatch?.differenceCents, -112);
    assert.equal(mismatch?.passed, false);
    const missing = reconciliationChecks(papers, result).find(c => c.checkId === 'partner-earnings');
    assert.equal(missing?.differenceCents, null);
  });

  it('allocates adjusted earnings at the cent boundary independently of rounded ordinary shares', () => {
    for (const taxYear of [2024, 2025, 2026] as const) {
      for (const ordinaryDispositionCents of [-50001, -1, 0, 1, 50001]) {
        const result = computeForm1065({ ...enterprise, taxYear, ordinaryDispositionCents });
        assert.deepEqual(result.k1s.map(k => k.selfEmploymentEarningsCents), [5001, 5000]);
        assert.equal(result.ordinaryBusinessIncomeCents, enterprise.grossReceiptsCents + ordinaryDispositionCents);
      }
    }
  });

  it('preserves guaranteed payments and restricts limited partners to service payments', () => {
    const owners = [
      { ...enterprise.owners[0], guaranteedPaymentsCents: 1000, partnerMedicalCents: 400 },
      { ...enterprise.owners[1], guaranteedPaymentsCents: 600, guaranteedCapitalCents: 200, generalPartner: false },
    ];
    const input = { ...enterprise, owners, ordinaryDispositionCents: -700 };
    const result = computeForm1065(input);
    assert.deepEqual(result.k1s.map(k => k.selfEmploymentEarningsCents), [5101, 600]);
    assert.equal(result.ordinaryBusinessIncomeCents, 7501);
    assert.equal(result.analysisIncomeCents, 8901);
    const corporate = computeForm1120S(input);
    assert.equal(corporate.analysisIncomeCents, 9301);
    assert.deepEqual(corporate.k1s.map(k => k.selfEmploymentEarningsCents), [0, 0]);
    assert.ok(corporate.k1s.every(k => k.partnerMedicalCents === undefined && k.guaranteedCapitalCents === undefined));
  });

  it('rejects malformed partner premiums and unsafe signed disposition amounts', () => {
    for (const partnerMedicalCents of [-1, 101, 1.5, Number.NaN, Infinity]) {
      const owners = [{ name: 'A', tin: '', ownershipBps: 10000, guaranteedPaymentsCents: 100, partnerMedicalCents }];
      assert.throws(() => computeForm1065({ ...enterprise, owners }), /negative|medical insurance|safe integer/);
    }
    for (const ordinaryDispositionCents of [Number.NaN, Infinity, Number.MAX_SAFE_INTEGER, 0.1]) {
      assert.throws(() => computeForm1065({ ...enterprise, ordinaryDispositionCents }), /safe integer/);
    }
  });
});
