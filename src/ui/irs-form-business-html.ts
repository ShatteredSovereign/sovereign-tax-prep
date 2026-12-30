/**
 * IRS paper-sheet facsimiles for Forms 1120-S, 1065, 7203, 6781, partner basis,
 * investment activity, and prior-year takeover. Dollar workpapers open from the navigator.
 */
import { irsLine, type IrsLineSpec } from './irs-form-html.ts';

function L(formId: string, line: string, label: string, emph = false): IrsLineSpec {
  return { line, label, boxId: `${formId}:${line}`, emph };
}

function mast(formNo: string, title: string): string {
  return [
    '<hr class="irs-rule" />',
    '<div class="irs-mast">',
    `<div><div class="irs-form-kicker">Form</div><div class="irs-form-no">${formNo}</div></div>`,
    `<div class="irs-dept">Department of the Treasury—Internal Revenue Service<strong>${title}</strong></div>`,
    '<div><div class="irs-year">2025</div><div class="irs-omb">OMB No. 1545-0123</div></div>',
    '</div>',
  ].join('');
}

function sheet(formId: string, header: string, lines: readonly IrsLineSpec[]): string {
  return `<article class="irs-sheet" data-form-sheet="${formId}" style="display:none">${header}${lines.map(irsLine).join('')}<div class="irs-foot"><span>${formId}</span><span>2025</span></div></article>`;
}

function dollarField(id: string, label: string): string {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" inputmode="decimal" placeholder="0.00" /></div>`;
}

function textField(id: string, label: string): string {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" /></div>`;
}

/** Render business and investment IRS sheets plus dollar workpapers. */
export function renderIrsBusinessAndInvestmentHtml(): string {
  return [
    sheet('f1120s', mast('1120-S', 'U.S. Income Tax Return for an S Corporation'), [
      L('f1120s', '1a', 'Gross receipts or sales'), L('f1120s', '1b', 'Returns and allowances'),
      L('f1120s', '7', 'Compensation of officers'), L('f1120s', '8', 'Salaries and wages'),
      L('f1120s', '11', 'Rents'), L('f1120s', '14', 'Depreciation from Form 4562'),
      L('f1120s', '19', 'Other deductions'), L('f1120s', '21', 'Ordinary business income (loss)', true),
    ]),
    sheet('f1120sK', mast('1120-S', 'Schedule K — Shareholders’ Pro Rata Share Items'), [
      L('f1120sK', '1', 'Ordinary business income (loss)'), L('f1120sK', '16c', 'Nondeductible expenses'),
      L('f1120sK', '16d', 'Distributions'),
    ]),
    sheet('f1120sL', mast('1120-S', 'Schedule L — Balance Sheets per Books'), [
      L('f1120sL', '1b', 'Cash (end of year)'), L('f1120sL', '15', 'Total assets (end of year)', true),
      L('f1120sL', '27', 'Total liabilities and shareholders’ equity', true),
    ]),
    sheet('f1120sM2', mast('1120-S', 'Schedule M-2 — Analysis of AAA'), [
      L('f1120sM2', '1', 'Balance at beginning of tax year'), L('f1120sM2', '8', 'Balance at end of tax year', true),
      L('f1120sM2', 'AEP', 'Accumulated earnings and profits'), L('f1120sM2', 'DIV', 'Dividend distributions (1099-DIV)'),
    ]),
    sheet('f7203', mast('7203', 'S Corporation Shareholder Stock and Debt Basis Limitations'), [
      L('f7203', '15', 'Stock basis at end of year', true), L('f7203', '31', 'Debt basis at end of year', true),
      L('f7203', '16d', 'Excess distribution capital gain'),
      L('f7203', '15-1', 'Stock basis at end of year — owner 1'), L('f7203', '15-2', 'Stock basis at end of year — owner 2'),
    ]),
    sheet('f1065', mast('1065', 'U.S. Return of Partnership Income'), [
      L('f1065', '1a', 'Gross receipts or sales'), L('f1065', '9', 'Salaries and wages'),
      L('f1065', '10', 'Guaranteed payments to partners'), L('f1065', '16a', 'Depreciation'),
      L('f1065', '22', 'Ordinary business income (loss)', true),
    ]),
    sheet('f1065K', mast('1065', 'Schedule K — Partners’ Distributive Share Items'), [
      L('f1065K', '1', 'Ordinary business income (loss)'), L('f1065K', '18c', 'Nondeductible expenses'),
      L('f1065K', '19a', 'Distributions of cash and marketable securities'),
    ]),
    sheet('f1065L', mast('1065', 'Schedule L — Balance Sheets per Books'), [
      L('f1065L', '15', 'Total assets (end of year)', true), L('f1065L', '21', 'Partners’ capital accounts', true),
    ]),
    sheet('partnerBasis', mast('1065', 'Partner Outside Basis and §752 Liabilities'), [
      L('partnerBasis', 'END', 'Ending outside basis', true),
      L('partnerBasis', 'END-1', 'Ending outside basis — partner 1'),
      L('partnerBasis', 'END-2', 'Ending outside basis — partner 2'),
    ]),
    sheet('f6781', mast('6781', 'Gains and Losses From Section 1256 Contracts and Straddles'), [
      L('f6781', '8', 'Short-term capital gain or (loss) — 40%', true),
      L('f6781', '9', 'Long-term capital gain or (loss) — 60%', true),
    ]),
    workpapersHtml(),
  ].join('');
}

function identityAndIncomePapers(): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-identity" style="display:none"><h2>Taxpayer / Entity Identity</h2>',
    '<div class="form-grid">',
    textField('rw-first', 'First name'), textField('rw-last', 'Last name'), textField('rw-ssn', 'SSN'),
    textField('rw-street', 'Street'), textField('rw-city', 'City'), textField('rw-state', 'State'), textField('rw-zip', 'ZIP'),
    '<div class="field"><label for="rw-fs">Filing status</label><select id="rw-fs"><option value="single">Single</option><option value="mfj">Married filing jointly</option><option value="hoh">Head of household</option></select></div>',
    textField('rw-entity', 'Entity name'), textField('rw-ein', 'EIN'),
    '</div><button id="rw-save-identity" type="button" class="btn-accent">Save identity</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-w2" style="display:none"><h2>Form W-2</h2><div class="form-grid">',
    textField('rw-w2-emp', 'Employer'), dollarField('rw-w2-wages', 'Box 1 wages ($)'), dollarField('rw-w2-wh', 'Federal income tax withheld ($)'),
    '</div><button id="rw-add-w2" type="button" class="btn-accent">Add W-2</button><div id="rw-w2-list" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-schc" style="display:none"><h2>Schedule C dollar workpaper</h2><div class="form-grid">',
    textField('rw-c-name', 'Business name'), dollarField('rw-c-gross', 'Gross receipts ($)'),
    dollarField('rw-c-returns', 'Returns and allowances ($)'), dollarField('rw-c-exp', 'Operating expenses ($)'),
    '</div><button id="rw-save-c" type="button" class="btn-accent">Save Schedule C</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-sche" style="display:none"><h2>Schedule E property workpaper</h2><div class="form-grid">',
    textField('rw-e-addr', 'Property address'), dollarField('rw-e-rents', 'Rents received ($)'), dollarField('rw-e-exp', 'Expenses including depreciation already computed ($)'),
    '<div class="field"><label><input id="rw-e-passive" type="checkbox" checked /> Passive activity (uncheck for STR with material participation)</label></div>',
    '</div><button id="rw-add-e" type="button" class="btn-accent">Save property</button><div id="rw-e-list" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-4562" style="display:none"><h2>Form 4562 asset register</h2><div class="form-grid">',
    textField('rw-a-desc', 'Description'), textField('rw-a-date', 'Placed in service (YYYY-MM-DD)'),
    dollarField('rw-a-cost', 'Cost ($)'), textField('rw-a-life', 'Recovery years (5, 7, 15, 27.5, 39)'),
    dollarField('rw-a-179', 'Section 179 ($)'),
    '<div class="field"><label><input id="rw-a-bonus-out" type="checkbox" /> Elect out of bonus depreciation</label></div>',
    '</div><button id="rw-add-asset" type="button" class="btn-accent">Add asset</button><div id="rw-asset-list" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-4797" style="display:none"><h2>Form 4797 dispositions</h2><div class="form-grid">',
    textField('rw-d-desc', 'Description'), textField('rw-d-date', 'Date sold'),
    dollarField('rw-d-proc', 'Proceeds ($)'), dollarField('rw-d-cost', 'Cost ($)'), dollarField('rw-d-accum', 'Accumulated depreciation ($)'),
    '</div><button id="rw-add-disp" type="button" class="btn-accent">Add disposition</button></article>',
  ].join('');
}

function businessAndInvestPapers(): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-invest" style="display:none"><h2>Brokerage, crypto, wash sales, RSUs, staking</h2>',
    '<p class="mono">Import source CSV files. Trades are matched FIFO within each account. Do not key hundreds of lots by hand.</p>',
    '<div class="form-grid">',
    textField('rw-acct', 'Account id'),
    '<div class="field"><label><input id="rw-ira" type="checkbox" /> Retirement account (IRA / Roth)</label></div>',
    '<div class="field"><label>Source CSV<input id="rw-csv" type="file" accept=".csv,text/csv" /></label></div>',
    textField('rw-lot-sym', 'Opening lot symbol'), textField('rw-lot-qty', 'Quantity'), textField('rw-lot-date', 'Date acquired'),
    dollarField('rw-lot-cost', 'Cost basis ($)'),
    dollarField('rw-1256', 'Section 1256 net gain or (loss) ($)'),
    textField('rw-stake-sym', 'Staking symbol'), dollarField('rw-stake-fmv', 'Staking FMV ($)'),
    textField('rw-rsu-sym', 'RSU symbol'), dollarField('rw-rsu-fmv', 'RSU FMV per share ($)'), textField('rw-rsu-sh', 'RSU shares'),
    '</div>',
    '<div class="actions"><button id="rw-import-csv" type="button" class="btn-accent">Import source CSV</button>',
    '<button id="rw-add-lot" type="button" class="btn-sm">Add opening lot</button>',
    '<button id="rw-save-invest" type="button" class="btn-sm">Save 6781 / staking / RSU</button></div>',
    '<div id="rw-invest-status" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-8582" style="display:none"><h2>Form 8582</h2><div class="form-grid">',
    dollarField('rw-magi', 'MAGI ($)'), dollarField('rw-pal', 'Prior-year suspended passive loss ($)'),
    '</div><button id="rw-save-8582" type="button" class="btn-accent">Save Form 8582</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-biz" style="display:none"><h2>Business income and deductions (dollars)</h2><div class="form-grid">',
    dollarField('rw-b-gross', 'Gross receipts ($)'), dollarField('rw-b-returns', 'Returns and allowances ($)'),
    dollarField('rw-b-off', 'Officer compensation ($)'), dollarField('rw-b-wages', 'Salaries and wages ($)'),
    dollarField('rw-b-rent', 'Rent ($)'), dollarField('rw-b-dep', 'Depreciation override ($, leave 0 to use Form 4562)'),
    dollarField('rw-b-other', 'Other deductions ($)'), dollarField('rw-b-nd', 'Nondeductible expenses ($)'),
    dollarField('rw-b-dist', 'Distributions ($)'), dollarField('rw-b-aaa', 'Beginning AAA ($)'), dollarField('rw-b-aep', 'Beginning AE&amp;P ($)'),
    '</div><button id="rw-save-biz" type="button" class="btn-accent">Save business amounts</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-schl" style="display:none"><h2>Schedule L dollar workpaper</h2>',
    '<p class="mono">Enter beginning and ending balances in dollars. The internal check reports whether assets equal liabilities and equity.</p>',
    '<div class="form-grid">',
    '<div class="field"><label for="rw-l-col">Column</label><select id="rw-l-col"><option value="beginning">Beginning of year</option><option value="ending">End of year</option></select></div>',
    dollarField('rw-l-cash', 'Cash ($)'), dollarField('rw-l-bldg', 'Buildings and depreciable assets ($)'),
    dollarField('rw-l-accum', 'Accumulated depreciation ($)'), dollarField('rw-l-land', 'Land ($)'),
    dollarField('rw-l-oa', 'Other assets ($)'), dollarField('rw-l-ap', 'Accounts payable ($)'),
    dollarField('rw-l-ocl', 'Other current liabilities ($)'), dollarField('rw-l-loan', 'Loans from owners ($)'),
    dollarField('rw-l-mtg', 'Mortgages, notes, bonds ($)'), dollarField('rw-l-stock', 'Capital stock ($)'),
    dollarField('rw-l-apic', 'Additional paid-in capital ($)'), dollarField('rw-l-re', 'Retained earnings / partners capital ($)'),
    '</div><button id="rw-save-l" type="button" class="btn-accent">Save Schedule L column</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-owner" style="display:none"><h2>Shareholder / partner basis</h2><div class="form-grid">',
    textField('rw-o-name', 'Name'), textField('rw-o-tin', 'TIN'), textField('rw-o-pct', 'Ownership percent'),
    dollarField('rw-o-stock', 'Beginning stock basis ($)'), dollarField('rw-o-debt', 'Beginning debt basis ($)'),
    dollarField('rw-o-out', 'Beginning outside basis ($)'), dollarField('rw-o-gp', 'Guaranteed payments ($)'),
    dollarField('rw-o-dist', 'Distributions / draws ($)'), dollarField('rw-o-rec', 'Recourse liability share ($)'),
    dollarField('rw-o-nr', 'Nonrecourse liability share ($)'), dollarField('rw-o-qnr', 'Qualified nonrecourse share ($)'),
    dollarField('rw-o-adv', 'Shareholder loan advances ($)'), dollarField('rw-o-rep', 'Shareholder loan repayments ($)'),
    '</div><button id="rw-add-owner" type="button" class="btn-accent">Add owner</button><div id="rw-owner-list" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-takeover" style="display:none"><h2>Prior-year takeover</h2>',
    '<p class="mono">Enter ending balances from the prior-year return. These become beginning balances for the current year.</p>',
    '<div class="form-grid">',
    textField('rw-to-year', 'Prior tax year'), dollarField('rw-to-aaa', 'Ending AAA ($)'), dollarField('rw-to-aep', 'Ending AE&amp;P ($)'),
    dollarField('rw-to-st', 'Short-term capital loss carryforward ($)'), dollarField('rw-to-lt', 'Long-term capital loss carryforward ($)'),
    dollarField('rw-to-pal', 'Suspended passive loss ($)'), dollarField('rw-to-cash', 'Ending cash ($)'),
    dollarField('rw-to-re', 'Ending retained earnings / capital ($)'),
    '</div><button id="rw-save-takeover" type="button" class="btn-accent">Apply takeover balances</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-tieout" style="display:none"><h2>Internal checks</h2>',
    '<p class="mono">These checks test the return against itself. They are not an external grader result.</p>',
    '<div id="rw-tieout"></div></article>',
  ].join('');
}

function workpapersHtml(): string {
  return `${identityAndIncomePapers()}${businessAndInvestPapers()}`;
}
