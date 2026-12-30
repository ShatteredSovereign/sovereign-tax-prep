/** Synthetic business editor actions exercise the same review controls as the live workpapers. */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { Script } from 'node:vm';
import { saveBusinessAmounts } from '../src/return-workspace/business-fields.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { addOwner, saveScheduleL } from '../src/return-workspace/more-edits.ts';
import { BUSINESS_CLIENT } from '../src/ui/business-client.ts';
import { incomeFields, ownerFields } from '../src/ui/business-workpapers.ts';

const base = emptyReturnWorkspace('1065', 2025);

it('requires a new decision for each older partner and never confirms old debt zeros on an unrelated edit', () => {
  assert.match(ownerFields(), /id="rw-o-confirm-distribution"/);
  const confirmation = { checked: true, parentNode: { hidden: true } };
  const document = { getElementById: (id: string) => id === 'rw-o-confirm-distribution' ? confirmation : null };
  const paint = new Script(BUSINESS_CLIENT + '\nrwPartnerDefaults(owner, values);');
  const original = { distributionsCents: 0, recourseLiabilitiesShareCents: 0, beginningRecourseLiabilitiesShareCents: 8000 };
  const values = { ...original };
  paint.runInNewContext({ document, owner: { ...original, reviewDistribution: true }, values });
  assert.equal(confirmation.checked, false);
  assert.equal(confirmation.parentNode.hidden, false);
  assert.equal(values.distributionsCents, undefined);
  assert.equal(values.recourseLiabilitiesShareCents, undefined);
  assert.equal(values.beginningRecourseLiabilitiesShareCents, 8000);
  confirmation.checked = true;
  const next = { ...original };
  paint.runInNewContext({ document, owner: { ...original, explicitLiabilityZeros: true }, values: next });
  assert.equal(confirmation.checked, false);
  assert.equal(confirmation.parentNode.hidden, true);
  assert.deepEqual(next, original);
  assert.match(BUSINESS_CLIENT, /confirmDistribution: rwChecked\('rw-o-confirm-distribution'\)/);
});

const notes = {
  debtStart: '30', debtEnd: '30',
  beginningDebtExplanation: 'Opening accrual excluded',
  endingDebtExplanation: 'Closing accrual excluded',
};

function reviewField(beginning: boolean) {
  const name = beginning ? 'reviewBeginningDifferenceCents' : 'reviewEndingDifferenceCents';
  const reviewCheck = beginning ? 'partner-liabilities-beginning-books' : 'partner-liabilities-books';
  const reviewNote = beginning ? 'beginningDebtExplanation' : 'endingDebtExplanation';
  assert.ok(incomeFields().includes('data-review-check="' + reviewCheck + '" data-review-note="' + reviewNote + '" name="' + name + '"'));
  return { name, value: '', checked: false, disabled: false, parentNode: { hidden: true }, dataset: { reviewCheck, reviewNote } };
}

function reviewControls() {
  const begin = reviewField(true);
  const end = reviewField(false);
  const document = {
    getElementById: () => ({}), querySelector: () => null,
    querySelectorAll: (selector: string) => selector.includes('[data-review-check]') ? [begin, end] : [],
  };
  const paint = new Script(BUSINESS_CLIENT + '\nrwPaintAccounts(ws);');
  const submit = new Script(BUSINESS_CLIENT + "\nrwReadFields('wp-biz', body);");
  const show = (ws: typeof base) => {
    const { tieOut } = buildLiveGovernmentFormWorkstation(ws);
    paint.runInNewContext({ document, ws, gfState: { data: { tieOut } } });
  };
  const save = (ws: typeof base) => {
    const body = { ...notes, gross: '100' };
    submit.runInNewContext({ document, body });
    return saveBusinessAmounts(ws, body);
  };
  return { begin, end, show, save };
}

it('confirms only the displayed period and signed amount and clears confirmations on a client change', () => {
  const owner = addOwner(base, { name: 'Sample', ownershipPercent: '100', outsideBasis: '100', beginningRecourse: '30', recourse: '30' });
  const first = { cash: '35', mortgages: '30', accountsPayable: '5' };
  const prior = saveBusinessAmounts(saveScheduleL(saveScheduleL(owner, 'beginning', first), 'ending', first), notes);
  const revised = { ...first, cash: '36', accountsPayable: '6' };
  const edited = saveScheduleL(saveScheduleL(prior, 'beginning', revised), 'ending', revised);
  const { begin, end, show, save } = reviewControls();
  show(edited);
  assert.equal(begin.parentNode.hidden, false);
  assert.equal(end.value, '-600');
  const untouched = save(edited);
  assert.equal(untouched.business.endingDebtDifferenceCents, undefined);
  end.checked = true;
  const reviewed = save(edited);
  assert.equal(reviewed.business.beginningDebtDifferenceCents, undefined);
  assert.equal(reviewed.business.endingDebtDifferenceCents, -600);
  const stale = saveScheduleL(edited, 'ending', { ...first, cash: '37', accountsPayable: '7' });
  assert.equal(save(stale).business.endingDebtDifferenceCents, undefined);
  show(reviewed);
  assert.equal(end.checked, false);
  assert.equal(end.parentNode.hidden, true);
  assert.equal(begin.parentNode.hidden, false);
  begin.checked = true;
  show(base);
  assert.equal(begin.checked, false);
  assert.equal(begin.parentNode.hidden, true);
  assert.equal(begin.value, '');
});
