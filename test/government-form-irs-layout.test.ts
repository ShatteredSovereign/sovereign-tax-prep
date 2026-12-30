import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildGovernmentFormWorkstation,
  buildReturnFace,
  buildSampleGovernmentFormWorkstation,
  dollars,
  renderWebUiHtml,
  sampleForm1116Lines,
  sampleFtcCarryforwards,
  sampleOilGasLos,
  samplePriorYearBoxes,
  sampleWorkstation1040,
} from '../src/index.ts';
import { countBoxesForForm } from '../src/workpapers/government-form-boxes.ts';

const FORM_1040_LINES = [
  '1a', '1b', '1c', '1d', '1e', '1f', '1g', '1h', '1z',
  '2a', '2b', '3a', '3b', '4a', '4b', '5a', '5b', '6a', '6b',
  '7', '8', '9', '10', '11', '12', '13a', '13b', '14', '15',
  '16', '17', '18', '19', '20', '21', '22', '23', '24',
  '25a', '25b', '25c', '25d', '26', '27', '28', '29', '30', '31', '32',
  '33', '34', '35a', '36', '37', '38',
] as const;

describe('Authentic IRS Form 1040 workstation layout', () => {
  it('renders the CPA shell, IRS masthead, and every official Form 1040 line', () => {
    const html = renderWebUiHtml();
    assert.ok(html.includes('gov-nav'));
    assert.ok(html.includes('data-form="1040"'));
    assert.ok(html.includes('data-form="schB"'));
    assert.ok(html.includes('data-form="f1116"'));
    assert.ok(html.includes('data-form="los"'));
    assert.ok(html.includes('data-form="statements"'));
    assert.ok(html.includes('data-form="cpa-queue"'));
    assert.ok(html.includes('U.S. Individual Income Tax Return'));
    assert.ok(html.includes('Department of the Treasury—Internal Revenue Service'));
    assert.ok(html.includes('IRS Use Only—Do not write or staple in this space.'));
    assert.ok(html.includes('Married filing jointly'));
    assert.ok(html.includes('Your first name and middle initial'));
    assert.ok(html.includes('Presidential Election Campaign'));
    assert.ok(html.includes('digital asset'));
    assert.ok(html.includes('born before January 2, '));
    assert.ok(html.includes('face.seniorCutoff'));
    assert.ok(!html.includes('born before January 2, 1961'));
    assert.ok(html.includes('(1) First name / Last name'));
    assert.ok(html.includes('irs-pair'));
    assert.ok(html.includes('11a'));
    assert.ok(html.includes('12e'));
    assert.ok(html.includes('Cat. No. 11320B'));
    const page1Start = html.indexOf('id="irs-1040-page1"');
    const page2Start = html.indexOf('id="irs-1040-page2"');
    const agi = html.indexOf('This is your adjusted gross income');
    const taxable = html.indexOf('This is your taxable income');
    assert.ok(page1Start >= 0 && page2Start > page1Start && agi > page1Start && agi < page2Start && taxable > page2Start);
    assert.ok(html.includes('Sign Here'));
    assert.ok(html.includes('Paid Preparer Use Only'));
    assert.ok(html.includes('SCHEDULE B'));
    assert.ok(html.includes('Interest and Ordinary Dividends'));
    assert.ok(html.includes('Unified Form 1116 FTC Reconciliation Workpaper'));
    for (const line of FORM_1040_LINES) {
      assert.ok(html.includes(`data-box="1040:${line}"`), `missing Form 1040 line ${line}`);
    }
    const stacked1116 = html.indexOf('Unified Form 1116 FTC Reconciliation Workpaper');
    const page1 = html.indexOf('irs-1040-page1');
    assert.ok(page1 >= 0 && stacked1116 > page1);
    assert.equal(html.includes('>LINE</span>'), false);
  });

  it('keeps the form navigator from covering the IRS form in stacked layouts', () => {
    const html = renderWebUiHtml();
    const at = html.indexOf('@media(max-width:1100px){.gov-nav{');
    assert.ok(at >= 0, 'stacked layout must disable sticky navigator and drawer');
    const narrow = html.slice(at, html.indexOf('.gov-form-paper', at));
    assert.match(narrow, /\.gov-nav\{position:(?:static|relative);top:auto;/, 'navigator must scroll away with the page');
    assert.match(narrow, /\.gov-drawer\{position:static;top:auto/, 'drawer must scroll away with the page');
    assert.doesNotMatch(narrow, /overflow(?:-y)?:(?:auto|scroll)|max-height:\d/, 'stacked navigator and drawer must use the page scroll');
    const nav = html.indexOf('.gov-nav{background:');
    const drawer = html.indexOf('.gov-drawer{background:');
    assert.ok(nav >= 0 && drawer >= 0 && at > nav && at > drawer, 'narrow override must follow base rules');
    assert.ok(html.slice(nav, html.indexOf('}', nav)).includes('position:sticky'), 'wide layout keeps sticky navigator');
  });

  it('stacks paired income lines on narrow screens so descriptions do not overlap amounts', () => {
    const html = renderWebUiHtml();
    const rule = '@media screen and (max-width:1000px){.irs-pair{grid-template-columns:minmax(0,1fr);gap:1px}.irs-pair .irs-line{grid-template-columns:2.1rem minmax(0,1fr) 5.6rem 6.6rem}.irs-sheet.gov-nopy .irs-pair .irs-line,.irs-pair .irs-line.gov-nopy-line{grid-template-columns:2.1rem minmax(0,1fr) 6.6rem}}';
    const at = html.indexOf(rule);
    assert.ok(at > html.indexOf('.irs-pair{display:grid'), 'narrow-screen override must follow the paired-line rules');
    assert.ok(html.includes('@media screen and (max-width:1000px)'));
  });

  it('aligns paired prior-year and current-year columns with full-width lines on wide screens', () => {
    const html = renderWebUiHtml();
    const rule = "@media screen and (min-width:1001px){.irs-pair{grid-template-columns:2.1rem minmax(0,1fr) 4.4rem 5.2rem 4px 2.1rem minmax(0,1fr) 5.6rem 6.6rem;gap:4px}.irs-pair>.irs-line:first-child{grid-column:1 / span 4}.irs-pair>.irs-line:last-child{grid-column:6 / span 4}.irs-sheet.gov-nopy .irs-pair,.irs-pair:has(>.irs-line.gov-nopy-line:first-child):has(>.irs-line.gov-nopy-line:last-child){grid-template-columns:2.1rem minmax(0,1fr) 5.2rem 4px 2.1rem minmax(0,1fr) 6.6rem}.irs-sheet.gov-nopy .irs-pair>.irs-line:first-child,.irs-pair:has(>.irs-line.gov-nopy-line:first-child):has(>.irs-line.gov-nopy-line:last-child)>.irs-line:first-child{grid-column:1 / span 3}.irs-sheet.gov-nopy .irs-pair>.irs-line:last-child,.irs-pair:has(>.irs-line.gov-nopy-line:first-child):has(>.irs-line.gov-nopy-line:last-child)>.irs-line:last-child{grid-column:5 / span 3}.irs-pair>.irs-line,.irs-sheet.gov-nopy .irs-pair>.irs-line,.irs-pair>.irs-line.gov-nopy-line{grid-template-columns:subgrid}}";
    const at = html.indexOf(rule);
    assert.ok(at > html.indexOf('.irs-pair .irs-line{grid-template-columns:'), 'shared-column rule must follow the base paired-line rules');
    assert.ok(rule.includes('5.6rem 6.6rem'));
  });

  it('catalogs every Form 1040 line and keeps 1a / 3b drill-down behavior', () => {
    const ws = buildSampleGovernmentFormWorkstation();
    for (const line of FORM_1040_LINES) {
      assert.ok(ws.boxes.some((box) => box.formId === '1040' && box.line === line), `missing box 1040:${line}`);
    }
    assert.equal(ws.boxes.find((box) => box.boxId === '1040:1a')?.drillDown.kind, 'source');
    assert.equal(ws.boxes.find((box) => box.boxId === '1040:3b')?.drillDown.kind, 'workpaper');
    assert.equal(ws.returnFace.taxpayer.firstName, 'Jordan');
    assert.equal(ws.returnFace.taxpayer.ssn, '123-45-6789');
    assert.equal(ws.returnFace.filingStatus, 'single');
    assert.ok(ws.boxes.some((box) => box.formId === 'schA' && box.line === '17'));
    assert.ok(ws.boxes.some((box) => box.formId === 'f1116' && box.line === '24'));
    assert.ok(countBoxesForForm(ws.boxes, '1040') >= 50);
  });

  it('builds return-face identity for spouse, dependents, preparer, and senior checkboxes', () => {
    const base = sampleWorkstation1040();
    const face = buildReturnFace({
      ...base,
      filingStatus: 'mfj',
      taxpayer: { ...base.taxpayer, dob: '1958-06-01', ssn: '123456789', age65OrOlder: true, blind: true },
      spouse: {
        firstName: 'Riley',
        lastName: 'Hale',
        ssn: '987654321',
        dob: '1961-01-01',
        streetAddress: '400 Ryan St',
        city: 'Lake Charles',
        state: 'LA',
        zip: '70601',
      },
      dependents: [{
        firstName: 'Casey',
        lastName: 'Hale',
        ssn: '111223333',
        relationship: 'Daughter',
        ageAtYearEnd: 10,
        qualifyingChildForCtc: true,
      }],
      paidPreparer: {
        method: 'practitioner-pin',
        ptin: 'P12345678',
        efin: '123456',
        firmName: 'Hale CPA LLC',
        firmEin: '72-0000000',
        preparerName: 'Jordan Hale CPA',
        firmPhone: '337-555-0100',
        firmAddress: '1 Main St',
        practitionerPin: '12345',
        selfEmployed: true,
      },
    });
    assert.equal(face.filingStatus, 'mfj');
    assert.equal(face.taxpayer.ssn, '123-45-6789');
    assert.equal(face.taxpayer.bornBeforeJan2Cutoff, true);
    assert.equal(face.taxpayer.blind, true);
    assert.equal(face.spouse?.ssn, '987-65-4321');
    assert.equal(face.spouse?.bornBeforeJan2Cutoff, true);
    assert.equal(face.dependents[0]?.childTaxCredit, true);
    assert.equal(face.paidPreparer?.ptin, 'P12345678');
    assert.equal(face.paidPreparer?.selfEmployed, true);

    const young = buildReturnFace({
      ...base,
      taxpayer: { ...base.taxpayer, dob: 'not-a-date', ssn: '12' },
      dependents: [{
        firstName: 'Pat',
        lastName: 'Hale',
        ssn: '444556666',
        relationship: 'Parent',
        ageAtYearEnd: 70,
        qualifyingChildForCtc: false,
      }],
    });
    assert.equal(young.taxpayer.ssn, '12');
    assert.equal(young.taxpayer.bornBeforeJan2Cutoff, false);
    assert.equal(young.dependents[0]?.otherDependentCredit, true);

    const cutoff = buildReturnFace({
      ...base,
      taxpayer: { ...base.taxpayer, dob: '1960-01-01' },
    });
    assert.equal(cutoff.taxpayer.bornBeforeJan2Cutoff, true);
    const after = buildReturnFace({
      ...base,
      taxpayer: { ...base.taxpayer, dob: '1961-01-02' },
    });
    assert.equal(after.taxpayer.bornBeforeJan2Cutoff, false);
    const laterMonth = buildReturnFace({
      ...base,
      taxpayer: { ...base.taxpayer, dob: '1961-02-01' },
    });
    assert.equal(laterMonth.taxpayer.bornBeforeJan2Cutoff, false);
    const janFirst = buildReturnFace({
      ...base,
      taxpayer: { ...base.taxpayer, dob: '1961-01-01' },
    });
    assert.equal(janFirst.taxpayer.bornBeforeJan2Cutoff, true);
  });

  it('rolls 1099-R IRA/pension amounts and 1099 withholding onto Form 1040 boxes', () => {
    const current = {
      ...sampleWorkstation1040(),
      forms1099Int: [{ payerName: 'Gulf Coast Credit Union', taxableInterestCents: dollars(420), federalWithheldCents: dollars(10) }],
      forms1099Div: [{
        payerName: 'Vanguard Total Intl',
        ordinaryDividendsCents: dollars(1_800),
        qualifiedDividendsCents: dollars(1_200),
        foreignTaxPaidCents: dollars(180),
        federalWithheldCents: dollars(20),
      }],
      forms1099Nec: [{ payerName: 'Client Co', nonemployeeCompensationCents: dollars(100), federalWithheldCents: dollars(5) }],
      forms1099R: [
        { payerName: 'IRA Custodian', grossDistributionCents: dollars(4_000), taxableAmountCents: dollars(4_000), isIraDistribution: true, federalWithheldCents: dollars(400) },
        { payerName: 'Pension Trust', grossDistributionCents: dollars(2_000), taxableAmountCents: dollars(1_500), isIraDistribution: false, federalWithheldCents: dollars(150) },
      ],
    };
    const ws = buildGovernmentFormWorkstation({
      current,
      priorBoxes: samplePriorYearBoxes(),
      form1116Lines: sampleForm1116Lines(),
      carryforwards: sampleFtcCarryforwards(),
      oilGas: sampleOilGasLos(),
      adjustments: [],
      audit: [],
      payerTemplates: [],
      showPyColumn: true,
    });
    assert.equal(ws.boxes.find((box) => box.boxId === '1040:4a')?.columns.autoFlowCents, dollars(4_000));
    assert.equal(ws.boxes.find((box) => box.boxId === '1040:5a')?.columns.autoFlowCents, dollars(2_000));
    assert.equal(ws.boxes.find((box) => box.boxId === '1040:5b')?.columns.autoFlowCents, dollars(1_500));
    assert.equal(ws.boxes.find((box) => box.boxId === '1040:25b')?.columns.autoFlowCents, dollars(585));
  });
});
