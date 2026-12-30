import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addOpeningLot, addOwner, addW2, emptyReturnWorkspace } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace, WorkspaceActivity } from '../src/return-workspace/types.ts';

const sale: WorkspaceActivity = {
  txnId: 'sale', date: '2025-03-12', accountId: 'A', action: 'SELL', symbol: 'XYZ', quantity: '1',
  proceedsCents: 4500, costCents: 0, feeCents: 0, ira: false, sourceFile: 'synthetic.csv',
};

function checkDraft(workspace: ReturnWorkspace) {
  const draft = buildLiveGovernmentFormWorkstation(workspace);
  assert.equal(draft.liveReturn, true);
  assert.equal(draft.returnForm, workspace.form);
  assert.equal(draft.taxYear, workspace.taxYear);
  assert.equal(draft.tieOut.checks[0]?.checkId, 'draft');
  assert.equal(draft.tieOut.checks[0]?.passed, false);
  assert.deepEqual(draft.tieOut.rows, []);
  assert.deepEqual(draft.boxes, []);
  assert.deepEqual(draft.workpapers, []);
  assert.deepEqual(draft.dispositions, []);
  assert.deepEqual(draft.sources, []);
  return draft;
}

describe('Government Form draft isolation', () => {
  it('withholds partial totals until the missing opening lot is supplied, without discarding other entries', () => {
    const base = addW2(emptyReturnWorkspace('1040', 2025), { employerName: 'Test', wages: '31000', federalWithheld: '0' });
    const workspace = {
      ...base, activity: [sale],
      individual: { ...base.individual, taxpayer: { ...base.individual.taxpayer, firstName: 'Sam' } },
    };
    const before = structuredClone(workspace);
    const draft = checkDraft(workspace);
    assert.match(draft.tieOut.checks[0]!.detail, /opening lots/);
    assert.equal(draft.returnFace.taxpayer.firstName, 'Sam');
    assert.deepEqual(workspace, before);
    const repaired = addOpeningLot(workspace, {
      accountId: 'A', symbol: 'XYZ', quantity: '1', cost: '32.50', dateAcquired: '2025-01-01',
    });
    const live = buildLiveGovernmentFormWorkstation(repaired);
    assert.equal(live.boxes.find((row) => row.boxId === '1040:1a')?.columns.finalCents, 3100000);
    assert.equal(live.boxes.find((row) => row.boxId === 'schD:16')?.columns.finalCents, 1250);
    assert.equal(live.dispositions[0]?.gainOrLossCents, 1250);
    assert.ok(live.workpapers.length > 0);
    assert.equal(live.tieOut.checks.some((check) => check.checkId === 'draft'), false);
    checkDraft(workspace);
  });

  it('retains the reason for a failed 1040 validation even when transaction mapping succeeds', () => {
    const ws = emptyReturnWorkspace('1040', 2026);
    const draft = checkDraft({ ...ws, individual: { ...ws.individual, estimatedTaxPaymentsCents: -1 } });
    assert.match(draft.tieOut.checks[0]!.detail, /estimatedTaxPaymentsCents/);
    assert.equal(draft.priorTaxYear, 2025);
  });

  it('keeps an unsupported rental worksheet editable without recalculating after stripping lots', () => {
    const ws = emptyReturnWorkspace('1040', 2025);
    const draft = checkDraft({ ...ws, assets: [{
      assetId: 'asset', description: 'Equipment', placedInService: '2025-03-12',
      costCents: 100000, recoveryYears: 5, section179Cents: 0, electOutOfBonus: true,
      activity: 'schedule-e', propertyId: 'Missing', priorAccumulatedCents: 0, disposed: false,
    }] });
    assert.match(draft.tieOut.checks[0]!.detail, /rental property/);
  });

  it('keeps business and individual forms separate, including a partial ownership draft', () => {
    const ws = emptyReturnWorkspace('1120-S', 2025);
    const partial = addOwner(ws, { name: 'Alex', ownershipPercent: '45' });
    checkDraft(partial);
    const complete = addOwner(partial, { name: 'Pat', ownershipPercent: '55' });
    const live = buildLiveGovernmentFormWorkstation(complete);
    assert.ok(live.forms.includes('f1120s'));
    assert.equal(live.boxes.some((row) => row.formId === '1040'), false);
    assert.equal(live.workpapers.some((row) => row.formId === '1040'), false);
    const unsupported = live.boxes.find((row) => row.boxId === 'f1120s:23a');
    assert.equal(unsupported?.unsupported, true);
    assert.equal(live.workpapers.some((row) => row.workpaperId === unsupported?.drillDown.workpaperId), false);
    assert.deepEqual(buildLiveGovernmentFormWorkstation(emptyReturnWorkspace('1120', 2026)).boxes, []);
  });
});
