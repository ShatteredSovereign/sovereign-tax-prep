/** Synthetic identity records only. No entry in the page 1 roster establishes a tax credit. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeForm1040 } from '../src/federal/form1040.ts';
import { addInvestmentIncome, emptyReturnWorkspace, rollForwardWorkspace } from '../src/return-workspace/actions.ts';
import { saveIndividualIdentity } from '../src/return-workspace/individual-identity.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { previewOpeningRefresh, applyOpeningRefresh } from '../src/return-workspace/opening-refresh.ts';
import { buildReturnFace } from '../src/workpapers/return-face.ts';

const blank = emptyReturnWorkspace('1040', 2025);
const legacy = {
  'individual.taxpayer.firstName': 'Sky T', 'individual.taxpayer.lastName': 'Example',
  'individual.taxpayer.streetAddress': '4 Sample Court', 'individual.taxpayer.city': 'Sampletown',
  'individual.taxpayer.ssn': '400-00-0011', 'individual.taxpayer.state': 'OR',
  'individual.taxpayer.zip': '00123', 'individual.filingStatus': 'single',
};
const child = {
  firstName: 'Ash', lastName: 'Example', relationship: 'Child', ssn: '400000012',
  livedWith: true, inUS: true, student: false, disabled: false, credit: 'child',
};
const details = {
  taxYear: 2025, apartment: 'N', country: '', province: '', postalCode: '',
  spouseFirst: '', spouseLast: '', spouseSsn: '', removeSpouse: false,
  digitalAssets: '', authorized: '', spouseAuthorized: '',
  childName: '', residentSpouse: '', campaign: true, spouseCampaign: false, homeUS: true, separated: false,
  deceased: '', spouseDeceased: '', lateElection: false, combatZone: '', other: '', dependents: [child],
};
const spouse = { spouseFirst: 'Lee', spouseLast: 'Example', spouseSsn: '400-00-0013' };
const record = (values: object, status = 'single') => ({ ...legacy, 'individual.filingStatus': status, details: { ...details, ...values } });

describe('Form 1040 Identity', () => {
  it('distinguishes an omitted answer, an entered answer and contrary current-year records', () => {
    const live = (ws: typeof blank) => buildLiveGovernmentFormWorkstation(ws).returnFace;
    const pending = live(blank);
    assert.equal(pending.digitalAssetsNo, false);
    assert.equal(pending.digitalAssetsYes, false);
    assert.match(pending.digitalAssetNote, /Unanswered/);
    const no = saveIndividualIdentity(blank, record({ digitalAssets: 'no' }));
    assert.equal(live(no).digitalAssetsNo, true);
    const reward = addInvestmentIncome(no, { stakingFmv: '11' });
    const conflict = live(reward);
    assert.equal(conflict.digitalAssetsYes, false);
    assert.equal(conflict.digitalAssetsNo, false);
    assert.match(conflict.digitalAssetNote, /conflicts/);
    assert.match(live(saveIndividualIdentity(reward, record({}))).digitalAssetNote, /recorded activity/);
    const yes = live(saveIndividualIdentity(blank, record({ digitalAssets: 'yes' })));
    assert.equal(yes.digitalAssetsYes, true);
    assert.equal(yes.digitalAssetsNo, false);
    assert.match(yes.digitalAssetNote, /entered/);
  });

  it('never applies a prior-year declaration and preserves the mailing lines on rollover', () => {
    const draft = record({ ...spouse, spouseCampaign: true, digitalAssets: 'yes', residentSpouse: 'Lee Example' }, 'mfj');
    const saved = saveIndividualIdentity(blank, draft);
    const current = buildLiveGovernmentFormWorkstation(saved).returnFace;
    assert.equal(current.spouse?.firstName, 'Lee');
    assert.equal(current.presidentialCampaignSpouse, true);
    assert.equal(current.annual?.residentSpouse, 'Lee Example');
    assert.deepEqual(saved.individual, saveIndividualIdentity(saved, draft).individual);
    assert.doesNotMatch(JSON.stringify(saved.audit), /Example|Sampletown|400|Lee/);
    const next = rollForwardWorkspace(saved);
    assert.equal(next.individual.personalHeader, undefined);
    assert.equal(next.individual.taxpayer.mailing?.apartment, 'N');
    assert.equal(next.individual.spouse?.lastName, 'Example');
    const face = buildReturnFace({ ...workspaceToForm1040Input(saved), taxYear: 2026 });
    assert.equal(face.annual, undefined);
    assert.equal(face.digitalAssetsYes, false);
    assert.equal(face.dependents.length, 0);
    assert.equal(face.presidentialCampaignYou, false);
  });

  it('keeps annual answers during a reviewed address correction and blocks a competing move', () => {
    const prior = saveIndividualIdentity(blank, record({}));
    const next = rollForwardWorkspace(prior);
    const saved = saveIndividualIdentity(next, record({ taxYear: 2026, authorized: 'no', digitalAssets: 'yes' }));
    const moved = saveIndividualIdentity(prior, record({ apartment: 'E' }));
    const review = previewOpeningRefresh(moved, saved);
    assert.equal(review.status, 'review', review.message);
    assert.match(review.changes.join(' '), /apartment/);
    assert.ok(review.token);
    const updated = applyOpeningRefresh(moved, saved, review.token);
    assert.equal(updated.individual.taxpayer.mailing?.apartment, 'E');
    assert.deepEqual(updated.individual.personalHeader, saved.individual.personalHeader);
    const other = saveIndividualIdentity(saved, record({ taxYear: 2026, apartment: 'W' }));
    assert.equal(previewOpeningRefresh(moved, other).status, 'blocked');
  });

  it('distinguishes mere roster entries from independently computed dependent inputs', () => {
    const business = { businessName: 'Sample', principalBusinessCode: '541430', grossReceiptsCents: 500000, operatingExpensesCents: 0 };
    const earned = { ...blank, individual: { ...blank.individual, scheduleC: [business] } };
    const options = { allowIncompleteIdentity: true };
    const base = computeForm1040(workspaceToForm1040Input(earned), options);
    assert.ok(base.eitcCents > 0);
    const saved = saveIndividualIdentity(earned, record({}));
    const input = workspaceToForm1040Input(saved);
    const result = computeForm1040(input, options);
    assert.equal(result.eitcCents, 0);
    assert.equal(result.additionalChildTaxCreditCents, 0);
    assert.ok(result.diagnostics.some(d => d.code === 'DEPENDENT_CREDITS_PENDING'));
    const sheet = buildLiveGovernmentFormWorkstation(saved);
    const boxes = new Map(sheet.boxes.map(box => [box.boxId, box]));
    for (const id of ['1040:19', '1040:27', '1040:28']) assert.equal(boxes.get(id)?.unsupported, true);
    for (const id of ['1040:21', '1040:24', '1040:33', '1040:37']) assert.equal(boxes.get(id)?.estimate, true);
    assert.equal(sheet.returnFace.dependents[0]?.childTaxCredit, true);
    assert.equal(sheet.returnFace.dependents[0]?.ssn, '400-00-0012');
    const separatelyComputed = { ...input, dependents: [{ ...child, ageAtYearEnd: 7, qualifyingChildForCtc: true, qualifyingChildForEitc: true }] };
    assert.ok(computeForm1040(separatelyComputed, options).eitcCents > base.eitcCents);
    assert.equal(buildReturnFace(separatelyComputed).dependentCreditsPending, false);
  });

  it('retains older edits and foreign addresses, and removes a spouse only on an explicit full edit', () => {
    const foreign = { ...legacy, 'individual.taxpayer.state': '', 'individual.taxpayer.zip': '' };
    const header = { ...details, ...spouse, country: 'Canada', province: 'Quebec', postalCode: 'A1A 1A1' };
    const body = { ...foreign, details: header, 'individual.filingStatus': 'mfs' };
    const saved = saveIndividualIdentity(blank, body);
    const edited = saveIndividualIdentity(saved, { ...foreign, 'individual.filingStatus': 'mfs' });
    assert.deepEqual(edited.individual, saved.individual);
    assert.equal(buildLiveGovernmentFormWorkstation(edited).returnFace.taxpayer.mailing?.country, 'Canada');
    assert.throws(() => saveIndividualIdentity(saved, foreign), /annual answers/);
    assert.throws(() => saveIndividualIdentity(saved, record({})), /removal/);
    assert.equal(saveIndividualIdentity(saved, record({ removeSpouse: true })).individual.spouse, undefined);
    assert.equal(saveIndividualIdentity(blank, record({ apartment: '' })).individual.taxpayer.mailing, undefined);
  });

  it('rejects invalid or partial payloads without substituting false, zero or someone else’s evidence', () => {
    const saved = saveIndividualIdentity(blank, record({}));
    const before = JSON.stringify(saved);
    const invalid = [
      { digitalAssets: false }, { digitalAssets: 'nope' }, { authorized: 'no' }, { campaign: 'on' }, { spouseCampaign: true },
      { taxYear: 2026 }, { spouseFirst: 'Lee' }, { childName: 'Other' }, { separated: true },
      { deceased: '2025-02-29' }, { deceased: '2024-12-31' }, { other: 'A\u202eB' }, { other: 'x'.repeat(1_100_000) },
      { country: 'Canada' }, { province: 'Province' }, { dependents: {} }, { dependents: [null] },
      ...[{ firstName: '' }, { livedWith: false }, { ssn: '400000011' }, { credit: 'automatic' }, { ssn: '40000abc0012' }]
        .map(change => ({ dependents: [{ ...child, ...change }] })),
    ];
    for (const values of invalid) assert.throws(() => saveIndividualIdentity(saved, record(values)));
    for (const body of [{ details: null }, { 'individual.taxpayer.state': 'ZZ' }, { 'individual.taxpayer.zip': '123' }]) {
      assert.throws(() => saveIndividualIdentity(saved, { ...record({}), ...body }));
    }
    assert.throws(() => saveIndividualIdentity(saved, record({ ...spouse, removeSpouse: true }, 'mfj')));
    assert.throws(() => saveIndividualIdentity(saved, record({}, 'constructor')));
    assert.throws(() => saveIndividualIdentity({ ...saved, form: '1065' }, record({})));
    assert.throws(() => saveIndividualIdentity({ ...blank, taxYear: 2024 }, record({ taxYear: 2024 })), /filing boxes/);
    assert.throws(() => saveIndividualIdentity({ ...blank, taxYear: 2024 }, record({ taxYear: 2024, homeUS: false })), /dependent fields/);
    assert.equal(JSON.stringify(saved), before);
  });

  it('preserves every entry at the roster limit and fails visibly beyond it', () => {
    const dependents = Array.from({ length: 100 }, (_, i) => ({ ...child, ssn: '', firstName: 'Sample' + String(i), credit: 'none' }));
    const current = saveIndividualIdentity(blank, record({ dependents }));
    const face = buildLiveGovernmentFormWorkstation(current).returnFace;
    assert.equal(face.dependents.length, 100);
    assert.equal(face.dependents[99]?.firstName, 'Sample99');
    assert.equal(face.dependents[99]?.otherDependentCredit, false);
    assert.throws(() => saveIndividualIdentity(current, record({ dependents: [...dependents, child] })), /100 rows/);
  });
});
