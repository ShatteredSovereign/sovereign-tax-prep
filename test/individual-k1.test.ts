/** Synthetic received Schedule K-1 diagnostics. No installed app, customer records or network. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { dollars } from '../src/core/money.ts';
import { computeForm1040 } from '../src/federal/form1040.ts';
import { emptyReturnWorkspace, rollForwardWorkspace, saveIndividualK1, workspaceReview } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { renderGovernmentFormPanelHtml } from '../src/ui/government-form-panel.ts';
import { INDIVIDUAL_K1_CLIENT } from '../src/ui/individual-k1.ts';
import { RETURN_WORKSPACE_CLIENT_SCRIPT } from '../src/ui/return-workspace-client.ts';
import { sampleWorkstation1040 } from '../src/workpapers/sample.ts';
import { buildForm1040Worksheets } from '../src/worksheets/builders-1040.ts';

const draft = emptyReturnWorkspace('1040', 2025);
const ws = { ...draft, individual: { ...draft.individual, otherIncomeCents: dollars(290_000) } };
const entry = {
  entryId: '', entityName: 'Studio', entityType: '1065', entityEin: '', businessActivity: 'active', rentalActivity: 'passive',
  ordinary: '20,000', rents: '-1000', interest: '500', exempt: '100', dividends: '200', qualified: '120', exemptDividends: '75',
  shortTerm: '-4100', longTerm: '100', se: '1000', qbi: '3000',
};

function review(workspace: ReturnWorkspace) {
  const sheets = buildLiveGovernmentFormWorkstation(workspace);
  const input = workspaceToForm1040Input(workspace);
  const result = computeForm1040(input, { allowIncompleteIdentity: true });
  const values = new Map(sheets.boxes.map(row => [row.boxId, row.columns.finalCents]));
  return { sheets, values, result, input };
}

describe('Form 1040 received Schedule K-1', () => {
  it('separates rental, business, portfolio, QBI and self-employment income and sends K-1 sales directly to Schedule D', () => {
    const first = saveIndividualK1(ws, entry);
    assert.equal(first.individual.scheduleK1s?.[0]?.entityEin, '');
    const { sheets, values, result, input } = review(first);
    assert.equal(input.scheduleK1s?.[0]?.qbiEligibleCents, dollars(3_000));
    assert.equal(result.form8582DisallowedLossCents, dollars(1_000));
    assert.equal(values.get('schE:26'), 0);
    assert.equal(values.get('schE:32'), dollars(20_000));
    assert.equal(values.get('schE:41'), dollars(20_000));
    assert.equal(values.get('sch1:5'), dollars(20_000));
    assert.equal(values.get('1040:2a'), dollars(175));
    assert.equal(values.get('1040:2b'), dollars(500));
    assert.equal(values.get('1040:3a'), dollars(120));
    assert.equal(values.get('1040:3b'), dollars(200));
    assert.equal(values.get('schD:5'), dollars(-4_100));
    assert.equal(values.get('schD:12'), dollars(100));
    assert.equal(values.get('schD:16'), dollars(-4_000));
    assert.equal(values.get('schD:21'), dollars(-3_000));
    assert.equal(values.get('schSE:2'), dollars(1_000));
    assert.equal(values.get('schSE:4a'), 92350);
    assert.equal(values.get('f8960:4c'), 0);
    assert.equal(sheets.dispositions?.length, 0);
    assert.equal(sheets.tieOut.checks.find(c => c.checkId === 'capital')?.differenceCents, 0);
    assert.equal(result.salyCarryforwards.shortTermCapitalLossCents, dollars(1_000));
    const next = rollForwardWorkspace(first);
    assert.equal(next.individual.scheduleK1s?.length ?? 0, 0);
    assert.equal(next.individual.shortTermCapitalLossCarryforwardCents, dollars(1_000));
    assert.equal(next.individual.passiveActivityLossCarryforwardCents, dollars(1_000));
    const bundle = buildForm1040Worksheets({ ...input, taxpayer: sampleWorkstation1040().taxpayer });
    assert.equal(bundle.worksheetMap.get('1040:L11')?.computedTotalCents, result.agiCents);
  });

  it('keeps estate and partnership losses in separate sections and removes a prior suspension only when permitted', () => {
    const first = saveIndividualK1(ws, { ...entry, ordinary: '0', rents: '-2000', se: '0', qbi: '' });
    const second = saveIndividualK1(first, { ...entry, ordinary: '0', entityType: '1041', rents: '-500', se: '0', qbi: '' });
    const { values, result, input } = review(second);
    assert.equal(input.scheduleK1s?.[0]?.qbiEligibleCents, 0);
    assert.equal(result.form8582DisallowedLossCents, dollars(2_500));
    assert.equal(values.get('schE:32'), 0);
    assert.equal(values.get('schE:37'), 0);
    const income = saveIndividualK1(second, { ...entry, entryId: 'k1-2', entityType: '1041', rents: '3,000', ordinary: '0', se: '0' });
    assert.equal(review(income).values.get('schE:37'), dollars(3_000));
    assert.equal(review(income).values.get('schE:41'), dollars(1_000));
  });

  it('masks saved identifiers in the review and never fabricates one on an incomplete return', () => {
    const first = saveIndividualK1(ws, { ...entry, entityEin: '123456789' });
    const shown = workspaceReview(first, true);
    assert.equal(shown.individual.scheduleK1s?.[0]?.entityEin, '••-•••6789');
    assert.ok(!JSON.stringify(shown).includes('12-3456789'));
    const updated = saveIndividualK1(first, { ...entry, entryId: 'k1-1', interest: '25.17' });
    assert.equal(updated.individual.scheduleK1s?.length, 1);
    assert.equal(updated.individual.scheduleK1s?.[0]?.entityEin, '12-3456789');
    assert.equal(review(updated).values.get('1040:2b'), 2517);
    assert.equal(saveIndividualK1(updated, { ...entry, entryId: 'k1-1', clearEin: true }).individual.scheduleK1s?.[0]?.entityEin, '');
    assert.ok(!JSON.stringify(review(updated).sheets.sources).includes('12-3456789'));
  });

  it('prevents accidental duplicate issuers and itemizes distinct entries in drill-down', () => {
    const first = saveIndividualK1(ws, entry);
    assert.throws(() => saveIndividualK1(first, { ...entry, entityName: ' studio ' }), /already exists/);
    const multiple = saveIndividualK1(first, { ...entry, separateEntry: true });
    const revised = saveIndividualK1(multiple, { ...entry, entryId: 'k1-2', dividends: '900' });
    const { sheets, values } = review(revised);
    assert.equal(values.get('1040:3b'), dollars(1_100));
    const row = sheets.workpapers.find(w => w.formId === '1040' && w.line === '3b');
    assert.deepEqual(row?.rows.map(r => r.columns.autoFlowCents), [dollars(200), dollars(900)]);
    assert.deepEqual(row?.rows.map(r => r.source?.sourceId), ['schedule-k1-0', 'schedule-k1-1']);
    assert.equal(sheets.sources.filter(s => s.kind === 'k1').length, 2);
  });

  it('supports farm earnings on SE line 1a and tests the filing threshold after the 92.35 percent adjustment', () => {
    const first = saveIndividualK1(ws, { ...entry, farm: true, se: '400' });
    const { values, input, result } = review(first);
    assert.equal(values.get('schSE:1a'), dollars(400));
    assert.equal(values.get('schSE:2'), 0);
    assert.equal(values.get('schSE:4a'), 36940);
    assert.equal(result.selfEmploymentTaxCents, 0);
    const withFarm = computeForm1040({ ...input, scheduleF: {
      farmName: 'Farm', principalProduct: 'Soy', grossFarmIncomeCents: dollars(650), totalFarmExpensesCents: dollars(50),
    } }, { allowIncompleteIdentity: true });
    // Separate cent rounding on Social Security ($114.51) and Medicare ($26.78).
    assert.equal(withFarm.selfEmploymentTaxCents, 14129);
    const loss = saveIndividualK1(first, { ...entry, entryId: 'k1-1', se: '-250' });
    assert.equal(review(loss).values.get('schSE:4a'), dollars(-250));
  });

  it('carries only nonzero qualified business losses without repeating annual K-1 inputs', () => {
    const rolled = rollForwardWorkspace(saveIndividualK1(ws, { ...entry, ordinary: '-350', qbi: '-350', se: '0' }));
    assert.equal(rolled.individual.qbiLossCarryforwardCents, dollars(350));
    assert.equal(rolled.individual.scheduleK1s, undefined);
    assert.equal(workspaceToForm1040Input(rolled).priorYearSaly?.qbiLossCarryforwardCents, dollars(350));
    assert.equal(rollForwardWorkspace(ws).individual.qbiLossCarryforwardCents, undefined);
  });

  it('rejects partial, ambiguous and inconsistent entries without changing the saved return', () => {
    for (const bad of [
      { entityName: '' }, { entityName: 'Studio 12-3456789' }, { entryId: 'unknown' }, { entityType: '1120' },
      { entityEin: 'bad' }, { entityEin: '12-3456789', clearEin: true }, { se: '4', entityType: '1120-S' },
      { interest: '-1' }, { qualified: '201' }, { shortTerm: '$' }, { longTerm: '2.337' },
      { businessActivity: 'maybe' }, { rentalActivity: '' }, { interest: undefined },
    ]) assert.throws(() => saveIndividualK1(ws, { ...entry, ...bad }));
    assert.throws(() => saveIndividualK1(emptyReturnWorkspace('1065', 2025), entry));
    assert.equal(ws.individual.scheduleK1s, undefined);
  });

  it('provides a 1040-only navigator workpaper with matched form controls and a save action', () => {
    const html = renderGovernmentFormPanelHtml();
    assert.match(html, /data-form="wp-k1" data-returns="1040"/);
    assert.match(html, /data-form-sheet="wp-k1"/);
    assert.match(html, /id="rw-k1-ein" type="password"/);
    for (const key of ['ordinary', 'rents', 'se', 'qbi', 'interest', 'exempt', 'dividends', 'qualified', 'exemptDividends', 'shortTerm', 'longTerm']) {
      assert.ok(html.includes('data-k1-key="' + key + '"'));
    }
    assert.ok(RETURN_WORKSPACE_CLIENT_SCRIPT.includes("rwBind('rw-save-k1', rwSaveK1)"));
    assert.ok(RETURN_WORKSPACE_CLIENT_SCRIPT.includes("action: 'individual-k1'"));
    assert.doesNotThrow(() => new Script(INDIVIDUAL_K1_CLIENT));
  });
});
