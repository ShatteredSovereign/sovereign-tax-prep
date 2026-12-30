/** A reviewed shareholder gain uses the distribution columns on Form 8949, outside the broker ledger. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import {
  addOwner, addW2, applyOpeningRefresh, emptyReturnWorkspace, previewOpeningRefresh, rollForwardWorkspace,
  saveIndividualK1, workspaceReview,
} from '../src/return-workspace/actions.ts';
import { saveBusinessAmounts } from '../src/return-workspace/business-fields.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { INDIVIDUAL_K1_CLIENT, individualK1Workpaper } from '../src/ui/individual-k1.ts';
import { INVESTMENT_CLIENT } from '../src/ui/investment-client.ts';

const blank = emptyReturnWorkspace('1040', 2025);
const received = {
  entryId: '', entityName: 'Example Studio', entityEin: '', entityType: '1120-S', businessActivity: 'active',
  rentalActivity: 'passive', ordinary: '40', rents: '', interest: '', exempt: '', dividends: '', qualified: '',
  exemptDividends: '', shortTerm: '', longTerm: '', se: '', qbi: '',
};
const paper = {
  ...received, stockBefore: '140', box16D: '175', box16C: '6', ownerNote: '30', holdingPeriod: 'long',
  ownerReviewed: true, ownerEvidence: 'Reviewed basis worksheet and distribution register',
};
const posted = saveIndividualK1(blank, paper);
const edit = { ...paper, entryId: 'k1-1' };
function view(ws: ReturnWorkspace) {
  const grid = buildLiveGovernmentFormWorkstation(ws);
  const fields = new Map(grid.boxes.filter(b => !b.unsupported).map(b => [b.boxId, b.columns.finalCents]));
  const amounts = (...ids: string[]) => ids.map(id => fields.get(id));
  const pending = grid.tieOut.checks.find(c => c.checkId.startsWith('owner-distribution-'));
  return { grid, amounts, pending };
}

describe('S corporation nondividend distribution on a received K-1', () => {
  it('reconciles the corporate and individual workpapers without using debt or nondeductibles as stock basis', () => {
    const company = saveBusinessAmounts(emptyReturnWorkspace('1120-S', 2025), { gross: '40', nd: '6' });
    const issued = view(addOwner(company, {
      name: 'Owner', ownershipPercent: '100', stockBasis: '100', distributions: '175', loanAdvances: '30',
    }));
    assert.deepEqual(issued.amounts('f7203:5', 'f7203:6', 'f1120sK1:16C', 'f1120sK1:16D', 'f1120sK1:I-end', 'f7203:31'),
      [14000, 17500, 600, 17500, 3000, 2400]);
    const { grid, amounts, pending } = view(posted);
    const stockGain = issued.grid.tieOut.rows.find(r => r.line === '6 less 5')?.amountCents;
    assert.equal(stockGain, 3500);
    assert.equal(grid.tieOut.rows.find(r => r.section === 'Form 8949' && r.line === 'F')?.amountCents, stockGain);
    assert.deepEqual(amounts('f8949:II-2d', 'f8949:II-2h', 'f8949:gain', 'schD:10', 'schD:15', 'schD:16', '1040:7'),
      Array(7).fill(stockGain));
    assert.deepEqual(amounts('schD:5', 'schD:12', 'schD:13', 'schE:32', '1040:9'), [0, 0, 0, 4000, 7500]);
    assert.equal(pending, undefined);
    assert.deepEqual(grid.dispositions, [{
      source: 'form-7203', description: paper.entityName, term: 'long', proceedsCents: 3500, gainOrLossCents: 3500, reportingBox: 'F',
    }]);
    assert.deepEqual(posted.individual.forms1099B, []);
    assert.deepEqual(posted.activity, []);
    assert.deepEqual(posted.lots, []);
    assert.equal(grid.tieOut.checks.find(c => c.checkId === 'capital')?.differenceCents, 0);
  });

  it('edits the same annual gain once, changes holding period and clears it after a supported correction', () => {
    const updated = { ...edit, box16D: '170.01', holdingPeriod: 'short', ownerNote: '999', box16C: '200' };
    const saved = saveIndividualK1(saveIndividualK1(posted, updated), updated);
    const { grid, amounts } = view(JSON.parse(JSON.stringify(saved)) as ReturnWorkspace);
    assert.equal(grid.dispositions?.length, 1);
    assert.equal(grid.dispositions?.[0]?.reportingBox, 'C');
    assert.deepEqual(amounts('f8949:I-2d', 'f8949:I-2h', 'schD:3', 'schD:7', 'schD:10', '1040:7'), [3001, 3001, 3001, 3001, 0, 3001]);
    for (const box16D of ['140', '120', '0']) {
      const corrected = view(saveIndividualK1(saved, { ...edit, box16D }));
      assert.equal(corrected.pending, undefined);
      assert.equal(corrected.grid.dispositions?.length, 0);
      assert.deepEqual(corrected.amounts('schD:16', '1040:7'), [0, 0]);
    }
    const next = rollForwardWorkspace(saved);
    assert.equal(view(next).grid.dispositions?.length, 0);
    const again = view(saveIndividualK1(next, { ...paper, stockBefore: '0', box16D: '15' }));
    assert.deepEqual(again.amounts('schD:10', '1040:7'), [1500, 1500]);
  });

  it('keeps annual K-1 portfolio gain, other dispositions and prior loss offsets distinct', () => {
    const ws = saveIndividualK1(blank, { ...paper, longTerm: '19', shortTerm: '-2' });
    const broker = { term: 'short' as const, statement: '1099-B' as const, description: 'Index',
      dateAcquired: '2025-01-01', dateSold: '2025-03-02', proceedsCents: 300, costBasisCents: 100, basisReportedToIrs: true };
    const { grid, amounts } = view({ ...ws, individual: {
      ...ws.individual, forms1099B: [broker], longTermCapitalLossCarryforwardCents: 700,
    } });
    assert.equal(grid.dispositions?.length, 2);
    assert.deepEqual(amounts('schD:1b', 'schD:3', 'schD:5', 'schD:10', 'schD:12', 'f8949:gain', '1040:7'),
      [200, 0, -200, 3500, 1900, 3700, 4700]);
  });

  it('distinguishes missing amounts and mixed stock from zero and keeps pending gain out of the return', () => {
    assert.equal(view(saveIndividualK1(blank, received)).pending?.passed, false);
    for (const changes of [{}, { box16D: '' }, { stockBefore: '' }, { ownerEvidence: '' }, { holdingPeriod: '' }, { holdingPeriod: 'mixed' }]) {
      const pending = saveIndividualK1(posted, { ...edit, ...changes, ownerReviewed: false });
      const review = view(pending);
      assert.equal(review.pending?.passed, false);
      assert.equal(review.grid.dispositions?.length, 0);
      assert.deepEqual(review.amounts('f8949:gain', '1040:7'), [0, 0]);
    }
    const zero = view(saveIndividualK1(blank, { ...paper, box16D: '0', stockBefore: '', ownerReviewed: false }));
    assert.equal(zero.pending, undefined);
    assert.equal(zero.grid.dispositions?.length, 0);
  });

  it('rejects incomplete confirmation, duplicate issuer transfers, stale form changes and invalid evidence', () => {
    for (const invalid of [
      { stockBefore: '' }, { box16D: '' }, { box16C: '-1' }, { ownerNote: '-2' }, { stockBefore: '-1' }, { box16D: '1.001' },
      { ownerEvidence: '' }, { ownerEvidence: 'ID 12-3456789' }, { ownerEvidence: 'x'.repeat(301) }, { holdingPeriod: 'mixed' },
      { holdingPeriod: '' }, { holdingPeriod: 'auto' }, { entityType: '1065' }, { box16C: undefined },
    ]) assert.throws(() => saveIndividualK1(blank, { ...paper, ...invalid }));
    assert.throws(() => saveIndividualK1(posted, { ...paper, separateEntry: true }), /only once/);
    const named = saveIndividualK1(blank, { ...paper, entityEin: '12-3456789' });
    assert.throws(() => saveIndividualK1(named, { ...paper, entityName: 'New name', entityEin: '123456789', separateEntry: true }), /only once/);
    const switchForm = { ...received, entryId: 'k1-1', entityType: '1041' };
    assert.throws(() => saveIndividualK1(posted, switchForm), /saved/);
    assert.equal(view(saveIndividualK1(posted, { ...switchForm, removeOwner: true })).grid.dispositions?.length, 0);
    assert.equal(view(posted).grid.dispositions?.length, 1);
  });
});

describe('prior-year distribution review before carrying capital losses', () => {
  const prior = { ...paper, longTerm: '-10000', stockBefore: '0', box16D: '6000' };
  const pending = saveIndividualK1(blank, { ...prior, ownerReviewed: false });
  const confirmed = saveIndividualK1(pending, { ...prior, entryId: 'k1-1' });
  const zero = saveIndividualK1(blank, { ...prior, box16D: '0', ownerReviewed: false });
  const later = addW2(rollForwardWorkspace(zero), { employerName: 'Another employer', wages: '88000', federalWithheld: '2200' });

  it('refuses an unconfirmed, mixed or unavailable review while accepting documented gain or explicit zero', () => {
    assert.equal(later.individual.longTermCapitalLossCarryforwardCents, 700000);
    assert.equal(rollForwardWorkspace(confirmed).individual.longTermCapitalLossCarryforwardCents, 100000);
    const mixed = saveIndividualK1(blank, { ...prior, holdingPeriod: 'mixed', ownerReviewed: false });
    const missing = saveIndividualK1(blank, received);
    for (const incomplete of [pending, mixed, missing]) {
      assert.throws(() => rollForwardWorkspace(incomplete), /2025 received Schedule K-1.*Form 7203/);
      const review = previewOpeningRefresh(incomplete, later);
      assert.equal(review.status, 'blocked');
      assert.equal(review.token, undefined);
      assert.match(review.message, /2025 received Schedule K-1.*Form 7203/);
    }
    assert.match(previewOpeningRefresh(missing, later).message, /box 16D/);
  });

  it('blocks stale approval without replacing later-year entries and supports an explicit correction after review', () => {
    const before = JSON.stringify(later);
    const review = previewOpeningRefresh(confirmed, later);
    assert.equal(review.status, 'review', review.message);
    assert.ok(review.token);
    assert.throws(() => applyOpeningRefresh(pending, later, review.token!), /Form 7203/);
    assert.equal(JSON.stringify(later), before);
    const updated = applyOpeningRefresh(confirmed, later, review.token);
    assert.equal(updated.individual.longTermCapitalLossCarryforwardCents, 100000);
    assert.deepEqual(updated.individual.w2s, later.individual.w2s);
    assert.equal(previewOpeningRefresh(confirmed, updated).status, 'current');
    assert.equal(previewOpeningRefresh(pending, updated).status, 'blocked');
  });
});

describe('review controls for a shareholder distribution', () => {
  it('renders the three required columns, with no artificial dates, cost or adjustment', () => {
    const lot = view(posted).grid.dispositions?.[0];
    const script = new Script(INVESTMENT_CLIENT + '\ngfDispositionRow(lot);');
    const html = script.runInNewContext({ lot, esc: String, gfMoney: (n: number) => (n / 100).toFixed(2) }) as string;
    const cells = [...html.matchAll(/<span>(.*?)<\/span>/g)].map(m => m[1]);
    assert.deepEqual(cells, [paper.entityName, '', '', '35.00', '', '', '', '35.00']);
  });

  it('preserves entered zero and clears confirmation when the source changes', () => {
    const elements = new Map([...individualK1Workpaper().matchAll(/id="rw-k1-([^"]+)"/g)].map(m => [
      m[1]!, { value: '', checked: false, hidden: false, oninput: undefined as (() => void) | undefined },
    ]));
    const entry = workspaceReview(saveIndividualK1(blank, { ...paper, ownerNote: '0' }), true).individual.scheduleK1s?.[0];
    const context = {
      entry, document: { getElementById: (id: string) => elements.get(id.slice('rw-k1-'.length)) },
      gfMoney: (n: number) => '$' + (n / 100).toFixed(2),
    };
    elements.get('type')!.value = '1120-S';
    const script = new Script(INDIVIDUAL_K1_CLIENT + '\nrwK1OwnerFill(entry); rwK1OwnerStatus(entry.distributionReview);');
    assert.match(script.runInNewContext(context) as string, /35\.00.*8949 box F.*Schedule D line 10/);
    assert.equal(elements.get('owner')?.hidden, false);
    assert.equal(elements.get('ownerNote')?.value, '0.00');
    assert.equal(elements.get('ownerReviewed')?.checked, true);
    elements.get('box16D')!.oninput!();
    assert.equal(elements.get('ownerReviewed')?.checked, false);
    const sent = new Script(INDIVIDUAL_K1_CLIENT + "\nvar body = {entityType:'1120-S'}; rwK1OwnerInput(body); body;");
    const values = sent.runInNewContext(context) as Record<string, unknown>;
    assert.equal(values['box16D'], '175.00');
    assert.equal(values['ownerReviewed'], false);
    assert.equal(values['holdingPeriod'], 'long');
  });
});
