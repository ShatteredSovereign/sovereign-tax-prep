/**
 * Authentic IRS Form 1040 (2025) page 1 and page 2 paper-sheet facsimile.
 */
import { irsLine, type IrsLineSpec } from './irs-form-html.ts';

function irsPair(inner: IrsLineSpec, outer: IrsLineSpec): string {
  return `<div class="irs-pair">${irsLine(inner)}${irsLine(outer)}</div>`;
}

function masthead(): string {
  return [
    '<hr class="irs-rule" />',
    '<div class="irs-mast">',
    '<div><div class="irs-form-kicker">Form</div><div class="irs-form-no">1040</div>',
    '<div class="irs-year-span">For the year Jan. 1–Dec. 31, 2025, or other tax year beginning ______, 2025, ending ______, 20____</div></div>',
    '<div class="irs-dept">Department of the Treasury—Internal Revenue Service<strong>U.S. Individual Income Tax Return</strong></div>',
    '<div><div class="irs-year">2025</div><div class="irs-omb">OMB No. 1545-0074</div><div class="irs-use-only">IRS Use Only—Do not write or staple in this space.</div></div>',
    '</div>',
  ].join('');
}

function identityGrid(): string {
  return [
    '<table class="irs-id"><tbody>',
    '<tr><td style="width:42%"><span class="cap">Your first name and middle initial</span><span class="val" id="irs-first-name"></span></td>',
    '<td style="width:32%"><span class="cap">Last name</span><span class="val" id="irs-last-name"></span></td>',
    '<td><span class="cap">Your social security number</span><span class="val" id="irs-ssn"></span></td></tr>',
    '<tr><td><span class="cap">If joint return, spouse\'s first name and middle initial</span><span class="val" id="irs-spouse-first"></span></td>',
    '<td><span class="cap">Last name</span><span class="val" id="irs-spouse-last"></span></td>',
    '<td><span class="cap">Spouse\'s social security number</span><span class="val" id="irs-spouse-ssn"></span></td></tr>',
    '<tr><td><span class="cap">Home address (number and street). If you have a P.O. box, see instructions.</span><span class="val" id="irs-street"></span></td>',
    '<td><span class="cap">Apt. no.</span><span class="val" id="irs-apt"></span></td>',
    `<td><span class="cap">Presidential Election Campaign. Check here if you, or your spouse if filing jointly, want $3 to go to this fund. Checking a box below will not change your tax or refund.</span><span class="val" id="irs-pec-you"></span> <span class="val" id="irs-pec-spouse"></span></td></tr>`,
    '<tr><td><span class="cap">City, town, or post office. If you have a foreign address, also complete spaces below.</span><span class="val" id="irs-city"></span></td>',
    '<td><span class="cap">State</span><span class="val" id="irs-state"></span></td>',
    '<td><span class="cap">ZIP code</span><span class="val" id="irs-zip"></span></td></tr>',
    '</tbody></table>',
  ].join('');
}

function filingStatusBar(): string {
  return [
    '<div class="irs-status"><strong>Filing Status</strong> Check only one box.',
    '<span id="irs-fs-single"></span><span id="irs-fs-mfj"></span><span id="irs-fs-mfs"></span><span id="irs-fs-hoh"></span><span id="irs-fs-qss"></span>',
    '</div>',
  ].join('');
}

function dependentsGrid(): string {
  const blank = '<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>';
  return [
    '<div class="irs-q"><strong>Dependents</strong> (see instructions)</div>',
    '<table class="irs-deps"><thead><tr><th>(1) First name / Last name</th><th>(2) Social security number</th><th>(3) Relationship to you</th><th>(4) Qualifies for: Child tax credit / Credit for other dependents</th></tr></thead>',
    `<tbody id="irs-deps-body">${blank}${blank}${blank}${blank}</tbody></table>`,
  ].join('');
}

const PAGE1_HEAD: readonly IrsLineSpec[] = [
  { line: '1a', label: 'Total amount from Form(s) W-2, box 1 (see instructions)', boxId: '1040:1a' },
  { line: '1b', label: 'Household employee wages not reported on Form(s) W-2', boxId: '1040:1b' },
  { line: '1c', label: 'Tip income not reported on line 1a', boxId: '1040:1c' },
  { line: '1d', label: 'Medicaid waiver payments not reported on Form(s) W-2', boxId: '1040:1d' },
  { line: '1e', label: 'Taxable dependent care benefits from Form 2441, line 26', boxId: '1040:1e' },
  { line: '1f', label: 'Employer-provided adoption benefits from Form 8839, line 31', boxId: '1040:1f' },
  { line: '1g', label: 'Wages from Form 8919, line 6', boxId: '1040:1g' },
  { line: '1h', label: 'Other earned income (see instructions)', boxId: '1040:1h' },
  { line: '1z', label: 'Add lines 1a through 1h', boxId: '1040:1z', emph: true },
];

const PAGE1_TAIL: readonly IrsLineSpec[] = [
  { line: '7a', label: 'Capital gain or (loss). Attach Schedule D if required', boxId: '1040:7' },
  { line: '8', label: 'Additional income from Schedule 1, line 10', boxId: '1040:8' },
  { line: '9', label: 'Add lines 1z, 2b, 3b, 4b, 5b, 6b, 7a, and 8. This is your total income', boxId: '1040:9', emph: true },
  { line: '10', label: 'Adjustments to income from Schedule 1, line 26', boxId: '1040:10' },
  { line: '11a', label: 'Subtract line 10 from line 9. This is your adjusted gross income', boxId: '1040:11', emph: true },
];

function page1Income(): string {
  return [
    PAGE1_HEAD.map(irsLine).join(''),
    irsPair(
      { line: '2a', label: 'Tax-exempt interest', boxId: '1040:2a' },
      { line: '2b', label: 'Taxable interest. Attach Sch. B if required', boxId: '1040:2b' },
    ),
    irsPair(
      { line: '3a', label: 'Qualified dividends', boxId: '1040:3a' },
      { line: '3b', label: 'Ordinary dividends. Attach Sch. B if required', boxId: '1040:3b' },
    ),
    irsPair(
      { line: '4a', label: 'IRA distributions', boxId: '1040:4a' },
      { line: '4b', label: 'Taxable amount', boxId: '1040:4b' },
    ),
    irsPair(
      { line: '5a', label: 'Pensions and annuities', boxId: '1040:5a' },
      { line: '5b', label: 'Taxable amount', boxId: '1040:5b' },
    ),
    irsPair(
      { line: '6a', label: 'Social security benefits', boxId: '1040:6a' },
      { line: '6b', label: 'Taxable amount', boxId: '1040:6b' },
    ),
    PAGE1_TAIL.map(irsLine).join(''),
  ].join('');
}

function page1Html(): string {
  return [
    '<article class="irs-sheet" id="irs-1040-page1" data-form-sheet="1040">',
    masthead(),
    '<div class="irs-q"><strong>Draft estimates</strong> Totals include supported entries only. Review all applicable lines marked Unsupported before relying on these amounts.</div>',
    identityGrid(),
    filingStatusBar(),
    '<div class="irs-q"><strong>Digital Assets.</strong> At any time during 2025, did you: (a) receive (as a reward, award, or payment for property or services); or (b) sell, exchange, or otherwise dispose of a digital asset (or a financial interest in a digital asset)? <span id="irs-digital-yes"></span> <span id="irs-digital-no"></span></div>',
    dependentsGrid(),
    '<div class="irs-income"><div class="irs-vert">Income</div><div>',
    page1Income(),
    '</div></div>',
    '<div class="irs-foot"><span>For Disclosure, Privacy Act, and Paperwork Reduction Act Notice, see separate instructions.</span><span>Cat. No. 11320B</span><span>Form 1040 (2025)</span></div>',
    '</article>',
  ].join('');
}

const PAGE2_AGI: IrsLineSpec = { line: '11b', label: 'Amount from line 11a (adjusted gross income)', boxId: '1040:11', emph: true };

const PAGE2_STD: readonly IrsLineSpec[] = [
  { line: '12e', label: 'Standard deduction or itemized deductions (from Schedule A)', boxId: '1040:12' },
  { line: '12f', label: 'Charitable contributions for non-itemizers', boxId: '1040:12f' },
  { line: '13a', label: 'Qualified business income deduction from Form 8995 or Form 8995-A', boxId: '1040:13a' },
  { line: '13b', label: 'Additional deductions from Schedule 1-A, line 38', boxId: '1040:13b' },
  { line: '14', label: 'Add lines 12e, 13a, and 13b', boxId: '1040:14' },
  { line: '15', label: 'Subtract line 14 from line 11b. If zero or less, enter -0-. This is your taxable income', boxId: '1040:15', emph: true },
];

const PAGE2_TAX: readonly IrsLineSpec[] = [
  { line: '16', label: 'Tax (see instructions). Check if any from Form(s): 8814 4972', boxId: '1040:16' },
  { line: '17', label: 'Amount from Schedule 2, line 3', boxId: '1040:17' },
  { line: '18', label: 'Add lines 16 and 17', boxId: '1040:18' },
  { line: '19', label: 'Child tax credit or credit for other dependents from Schedule 8812', boxId: '1040:19' },
  { line: '20', label: 'Amount from Schedule 3, line 8 (includes Form 1116 FTC)', boxId: '1040:20' },
  { line: '21', label: 'Add lines 19 and 20', boxId: '1040:21' },
  { line: '22', label: 'Subtract line 21 from line 18. If zero or less, enter -0-', boxId: '1040:22' },
  { line: '23', label: 'Other taxes, including self-employment tax, from Schedule 2, line 21', boxId: '1040:23' },
  { line: '24', label: 'Add lines 22 and 23. This is your total tax', boxId: '1040:24', emph: true },
  { line: '24b', label: 'First installment from Form 1062, line 15', boxId: '1040:24b' },
  { line: '24c', label: 'Combine lines 24a and 24b', boxId: '1040:24c', emph: true },
];

const PAGE2_PAY: readonly IrsLineSpec[] = [
  { line: '25a', label: 'Federal income tax withheld from Form(s) W-2', boxId: '1040:25a' },
  { line: '25b', label: 'Federal income tax withheld from Form(s) 1099', boxId: '1040:25b' },
  { line: '25c', label: 'Federal income tax withheld from other forms', boxId: '1040:25c' },
  { line: '25d', label: 'Add lines 25a through 25c', boxId: '1040:25d', emph: true },
  { line: '26', label: '2025 estimated tax payments and amount applied from 2024 return', boxId: '1040:26' },
  { line: '27a', label: 'Earned income credit (EIC)', boxId: '1040:27' },
  { line: '28', label: 'Additional child tax credit from Schedule 8812', boxId: '1040:28' },
  { line: '29', label: 'American opportunity credit from Form 8863, line 8', boxId: '1040:29' },
  { line: '30', label: 'Refundable adoption credit from Form 8839, line 13', boxId: '1040:30' },
  { line: '31', label: 'Amount from Schedule 3, line 15', boxId: '1040:31' },
  { line: '32', label: 'Add lines 27a, 28, 29, 30, and 31. These are your total other payments and refundable credits', boxId: '1040:32', emph: true },
  { line: '32b', label: 'Amount from Schedule 3-A', boxId: '1040:32b' },
  { line: '32c', label: 'Subtract line 32b from line 32a', boxId: '1040:32c', emph: true },
  { line: '33', label: 'Add lines 25d, 26, and 32. These are your total payments', boxId: '1040:33', emph: true },
];

const PAGE2_REFUND: readonly IrsLineSpec[] = [
  { line: '34', label: 'If line 33 is more than line 24, subtract line 24 from line 33. This is the amount you overpaid', boxId: '1040:34', emph: true },
  { line: '35a', label: 'Amount of line 34 you want refunded to you', boxId: '1040:35a', emph: true },
  { line: '36', label: 'Amount of line 34 you want applied to your 2026 estimated tax', boxId: '1040:36' },
  { line: '37', label: 'Subtract line 33 from line 24. This is the amount you owe', boxId: '1040:37', emph: true },
  { line: '38', label: 'Estimated tax penalty (see instructions)', boxId: '1040:38' },
];

function page2Html(): string {
  return [
    '<div class="irs-page-break" data-form-sheet="1040">Form 1040 (2025) · Page 2</div>',
    '<article class="irs-sheet" id="irs-1040-page2" data-form-sheet="1040">',
    '<div class="irs-page2-head"><span>Form 1040 (2025)</span><span>Page 2</span></div>',
    '<div class="irs-sec">Tax and Credits</div>',
    irsLine(PAGE2_AGI),
    '<div class="irs-q" id="irs-std-checks"><strong>Standard Deduction</strong> See the instructions for dependents, age and blindness.</div>',
    '<div class="irs-std-note" id="irs-standard-amounts"></div>',
    PAGE2_STD.map(irsLine).join(''),
    PAGE2_TAX.map(irsLine).join(''),
    '<div class="irs-std-note" data-annual-estimate hidden>Estimates exclude any Form 1062 installment on 24b and Schedule 3-A adjustment on 32b. Check these before using the refund or balance due.</div>',
    '<div class="irs-sec">Payments</div>',
    '<div class="rw-review" data-wage-note="1040:25a" hidden></div>',
    '<div class="rw-review" data-wage-note="schSE:8a" hidden></div>',
    '<div class="rw-review" data-medicare-note hidden></div>',
    PAGE2_PAY.map(irsLine).join(''),
    '<div class="irs-sec">Refund / Amount You Owe</div>',
    PAGE2_REFUND.map(irsLine).join(''),
    '<div class="irs-sign"><div class="box"><strong>Sign Here</strong><div>Under penalties of perjury, I declare that I have examined this return and accompanying schedules and statements, and to the best of my knowledge and belief, they are true, correct, and complete.</div><div>Your signature / Date / Your occupation / Identity Protection PIN</div><div>Spouse\'s signature / Date / Spouse\'s occupation / Identity Protection PIN</div><div>Phone no. / Email address</div></div>',
    '<div class="box"><strong>Paid Preparer Use Only</strong><div id="irs-preparer-name">Preparer\'s name</div><div id="irs-preparer-ptin">PTIN</div><div id="irs-preparer-firm">Firm\'s name / EIN / Address / Phone</div></div></div>',
    '<div class="irs-foot"><span>Go to www.irs.gov/Form1040 for instructions and the latest information.</span><span>Form 1040 (2025)</span></div>',
    '</article>',
  ].join('');
}

/** Render Form 1040 page 1 and page 2 as authentic IRS paper sheets. */
export function renderIrsForm1040Html(): string {
  return `${page1Html()}${page2Html()}`;
}

/** Year-specific Form 1040 labels for both the workstation and its detached form. */
export const FORM_YEAR_CLIENT = `
  function gfDisplayAmount(box, prior, format) {
    var amount = prior ? box.columns.pyCents : box.columns.finalCents;
    var estimate = prior ? box.priorEstimate : box.estimate;
    return (estimate && amount != null ? 'Est. ' : '') + format(amount);
  }
  function gfApplyFormYear(face, boxes) {
    if (!face || !face.taxYear) return;
    document.querySelectorAll('[data-wage-note]').forEach(function (el) {
      var entry = (boxes || []).find(function (b) { return b.boxId === el.getAttribute('data-wage-note'); });
      el.textContent = (entry && entry.provisionalReason) || '';
      el.hidden = !el.textContent;
    });
    var pending = (boxes || []).some(function (b) { return b.boxId === '1040:25c' && b.unsupported; });
    document.querySelectorAll('[data-medicare-note]').forEach(function (el) {
      el.hidden = !pending;
      el.textContent = pending ? 'Enter Boxes 5 and 6 for every W-2. Blank Box 5 uses Box 1 provisionally. Payments exclude unconfirmed Additional Medicare withholding.' : '';
    });
    var year = face.taxYear;
    var updated = year === 2026;
    document.querySelectorAll('[data-annual-estimate]').forEach(function (el) { el.hidden = !updated; });
    var legacy = year === 2024;
    var note = document.getElementById('irs-standard-amounts');
    var limits = face.standardDeductions;
    function whole(cents) { return '$' + (cents / 100).toLocaleString('en-US'); }
    if (note && limits) note.textContent = 'Standard deduction · Single or married filing separately ' +
      whole(limits.single) + ' · Joint or qualifying surviving spouse ' + whole(limits.mfj) + ' · Head of household ' + whole(limits.hoh);
    document.querySelectorAll('.irs-year,.irs-tax-year,.irs-year-span,.irs-page2-head span:first-child,.irs-page-break,.irs-foot span:last-child,.irs-q').forEach(function (el) {
      Array.from(el.childNodes).forEach(function (node) {
        if (node.nodeType !== 3) return;
        if (!node.originalYearText) node.originalYearText = node.textContent;
        node.textContent = node.originalYearText.replace(/2025|2024/g, function (value) { return String(value === '2025' ? year : year - 1); });
      });
    });
    var grid = document.querySelectorAll('[data-box-row^="1040:"]');
    grid.forEach(function (row) {
      var id = row.getAttribute('data-box-row');
      var line = id.slice(5);
      var box = (boxes || []).find(function (b) { return b.boxId === id; });
      var number = row.querySelector('.ln');
      var label = row.querySelector('.lbl');
      if (!number || !label) return;
      if (!row.baseLine) { row.baseLine = number.textContent; row.baseLabel = label.textContent; }
      number.textContent = row.baseLine;
      label.textContent = row.baseLabel;
      var newLine = ['12f','24b','24c','32b','32c'].includes(line);
      var omit = legacy && (row.baseLine === '11b' || line === '13b' || line === '30');
      row.style.display = (newLine && !updated) || omit ? 'none' : '';
      if (box && ['13a','13b','26','36'].includes(line)) label.textContent = box.label;
      if (legacy) {
        if (['7','11','12','27'].includes(line)) number.textContent = line;
        if (line === '13a') number.textContent = '13';
        if (line === '9') label.textContent = row.baseLabel.replace('7a', '7');
        if (line === '14') label.textContent = 'Add lines 12 and 13';
        if (line === '15') label.textContent = row.baseLabel.replace('11b', '11');
        if (line === '32') label.textContent = 'Add lines 27, 28, 29 and 31';
      }
      if (!updated) return;
      if (line === '14') label.textContent = 'Add lines 12e, 12f, 13a and 13b';
      if (line === '24' || line === '32') number.textContent = line + 'a';
      if (line === '32') label.textContent = 'Add lines 27a, 28, 29, 30 and 31';
      if (line === '33') label.textContent = row.baseLabel.replace('32.', '32c.');
      if (line === '34' || line === '37') label.textContent = row.baseLabel.replace(/line 24/g, 'line 24c');
    });
  }
`;
