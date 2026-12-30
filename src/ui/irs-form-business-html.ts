/**
 * Dollar workpapers for the live return. Full IRS sheets are rendered separately.
 */
import { balanceFields, incomeFields, ownerFields } from './business-workpapers.ts';
import { renderFullBusinessFormsHtml, renderFullInvestmentFormsHtml } from './irs-full-forms-html.ts';

function dollarField(id: string, label: string): string {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" inputmode="decimal" placeholder="0.00" /></div>`;
}

function textField(id: string, label: string): string {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" /></div>`;
}

/** Render full IRS sheets plus dollar workpapers. */
export function renderIrsBusinessAndInvestmentHtml(): string {
  return `${renderFullBusinessFormsHtml()}${renderFullInvestmentFormsHtml()}${workpapersHtml()}`;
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
    dollarField('rw-c-returns', 'Returns and allowances ($)'),
    dollarField('rw-c-meals', 'Deductible meals after 50% ($)'), dollarField('rw-c-gifts', 'Deductible gifts ($)'),
    dollarField('rw-c-int', 'Interest expense ($)'), dollarField('rw-c-rent', 'Rent expense ($)'),
    dollarField('rw-c-exp', 'Other operating expenses ($)'),
    dollarField('rw-c-est', 'Estimated income tax payments ($)'),
    '</div><button id="rw-save-c" type="button" class="btn-accent">Save Schedule C</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-sche" style="display:none"><h2>Schedule E property workpaper</h2><div class="form-grid">',
    textField('rw-e-addr', 'Property address'), dollarField('rw-e-rents', 'Rents received ($)'),
    dollarField('rw-e-mort', 'Mortgage interest ($)'), dollarField('rw-e-tax', 'Taxes and insurance ($)'),
    dollarField('rw-e-exp', 'Other shared expenses ($)'), dollarField('rw-e-dep', 'Depreciation already computed ($)'),
    dollarField('rw-e-direct', 'Rental-only expenses ($)'),
    textField('rw-e-days', 'Days rented at fair value'), textField('rw-e-personal', 'Personal days'),
    '<p class="rw-help">For mixed use, enter full shared costs. Only the rental share of those costs and depreciation is deducted. Leave manual depreciation empty if using the register.</p>',
    '<label><input id="rw-e-active" type="checkbox" /> Eligible for the active participation allowance</label>',
    '<div class="field"><label><input id="rw-e-passive" type="checkbox" checked /> Passive activity (uncheck for STR with material participation)</label></div>',
    '</div><button id="rw-add-e" type="button" class="btn-accent">Save property</button><div role="alert" class="rw-error" id="rw-e-error"></div><div id="rw-e-list" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-4562" style="display:none"><h2>Form 4562 asset register</h2><div class="form-grid">',
    '<div class="field"><label for="rw-a-property">Activity or rental property</label><select id="rw-a-property"></select></div>',
    textField('rw-a-acquired', 'Acquisition date (YYYY-MM-DD)'),
    dollarField('rw-a-prior', 'Prior accumulated depreciation ($)'),
    '<label><input id="rw-a-defer" type="checkbox" /> Register only for a pre-depreciation workpaper</label>',
    textField('rw-a-desc', 'Description'), textField('rw-a-date', 'Placed in service (YYYY-MM-DD)'),
    dollarField('rw-a-cost', 'Cost ($)'), textField('rw-a-life', 'Recovery years (5, 7, 15, 27.5, 39)'),
    dollarField('rw-a-179', 'Section 179 ($)'),
    '<div class="field"><label><input id="rw-a-bonus-out" type="checkbox" /> Elect out of bonus depreciation</label></div>',
    '</div><button id="rw-add-asset" type="button" class="btn-accent">Add asset</button><div role="alert" class="rw-error" id="rw-a-error"></div><div id="rw-asset-list" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-4797" style="display:none"><h2>Form 4797 dispositions</h2><div class="form-grid">',
    '<div class="field"><label for="rw-d-asset">Asset sold</label><select id="rw-d-asset"></select></div>',
    textField('rw-d-desc', 'Description'), textField('rw-d-date', 'Date sold'),
    dollarField('rw-d-proc', 'Proceeds ($)'), dollarField('rw-d-cost', 'Cost ($)'), dollarField('rw-d-accum', 'Accumulated depreciation ($)'),
    '</div><button id="rw-add-disp" type="button" class="btn-accent">Add disposition</button><div role="alert" class="rw-error" id="rw-d-error"></div><div id="rw-d-list"></div></article>',
  ].join('');
}

function investPapers(): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-invest" style="display:none"><h2>Brokerage and digital assets</h2><h3 id="rw-invest-year"></h3><div id="rw-invest-review" aria-live="polite"></div>',
    '<p class="rw-help">Use the same account name on opening lots and imports. Import each account separately, including January purchases for wash sales. Import 1099-B and 1099-DA files to identify reported basis.</p>',
    '<div class="rw-group"><h3>1. Import source files</h3><div class="form-grid">',
    textField('rw-acct', 'Account or wallet name'),
    '<div class="field"><label><input id="rw-ira" type="checkbox" /> Retirement account (IRA / Roth)</label></div>',
    '<div class="field"><label>Source CSV files<input id="rw-csv" type="file" accept=".csv,text/csv" multiple /></label></div>',
    '</div><button id="rw-import-csv" type="button" class="btn-accent">Import source CSV</button>',
    '<div id="rw-invest-error" class="rw-error" role="alert"></div>',
    '<div id="rw-invest-status" class="rw-help"></div><div id="rw-import-result"></div></div>',
    '<div class="rw-group"><h3>2. Opening lots</h3><p class="rw-help">Enter lots held on January 1. Cost basis is in dollars.</p><div class="form-grid">',
    textField('rw-lot-sym', 'Opening lot symbol'), textField('rw-lot-qty', 'Quantity'), textField('rw-lot-date', 'Date acquired'),
    dollarField('rw-lot-cost', 'Cost basis ($)'),
    '</div><button id="rw-add-lot" type="button" class="btn-sm">Add opening lot</button><div id="rw-lot-error" class="rw-error" role="alert"></div></div>',
    '<div class="rw-group"><h3>3. Section 1256 contracts (Form 6781)</h3><p class="rw-help">Enter the combined realized and year-end mark-to-market gain or loss. Equity options stay on Form 8949.</p><div class="form-grid">',
    dollarField('rw-1256', 'Section 1256 net gain or (loss) ($)'),
    '<label><input type="checkbox" id="rw-4952" /> Filing Form 4952 for investment interest</label>',
    '</div></div>',
    '<div class="rw-group"><h3>4. Staking rewards</h3><p class="rw-help">Enter each reward’s fair market value on the credit date. That amount is ordinary income and the lot’s cost basis.</p><div class="form-grid">',
    textField('rw-stake-sym', 'Staking symbol'), textField('rw-stake-date', 'Credit date'), textField('rw-stake-qty', 'Units credited'),
    dollarField('rw-stake-fmv', 'Receipt FMV ($)'),
    '</div></div>',
    '<div class="rw-group"><h3>5. RSU vestings</h3><p class="rw-help">Enter the vest-date fair market value. Shares withheld for tax are not delivered. Net shares take that FMV as basis.</p><div class="form-grid">',
    textField('rw-rsu-sym', 'RSU symbol'), textField('rw-rsu-date', 'Vest date'), dollarField('rw-rsu-fmv', 'RSU FMV per share ($)'),
    textField('rw-rsu-sh', 'Gross shares vested'), textField('rw-rsu-net', 'Net shares delivered'),
    '</div><button id="rw-save-invest" type="button" class="btn-sm">Save 6781 / staking / RSU</button>',
    '<div id="rw-invest-save-status" role="status" class="rw-help"></div><div id="rw-invest-save-error" class="rw-error" role="alert"></div></div></article>',
  ].join('');
}

function businessIncomePapers(): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-8582" style="display:none"><h2>Form 8582</h2><div class="form-grid">',
    dollarField('rw-magi', 'MAGI ($)'), dollarField('rw-pal', 'Prior-year suspended passive loss ($)'),
    '</div><button id="rw-save-8582" type="button" class="btn-accent">Save Form 8582</button></article>',
    '<article class="support-sheet" data-form-sheet="wp-biz" style="display:none"><h2>Business income and deductions (dollars)</h2>',
    incomeFields(),
    '</div><button id="rw-save-biz" type="button" class="btn-accent">Save business amounts</button>',
    '<div id="rw-biz-error" class="rw-error" role="alert"></div></article>',
  ].join('');
}

function businessBalancePapers(): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-schl" style="display:none"><h2>Schedule L dollar workpaper</h2>',
    '<p class="rw-help">Enter beginning and ending balances in dollars. The internal check reports whether assets equal liabilities and equity.</p>',
    '<div class="form-grid">',
    '<div class="field"><label for="rw-l-col">Column</label><select id="rw-l-col"><option value="beginning">Beginning of year</option><option value="ending">End of year</option></select></div>',
    balanceFields(),
    '</div><button id="rw-save-l" type="button" class="btn-accent">Save Schedule L column</button>',
    '<div id="rw-l-error" class="rw-error" role="alert"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-owner" style="display:none"><h2>Shareholder / partner basis</h2><label>Owner <select id="rw-edit-owner"><option value="">New owner</option></select></label><div class="form-grid">',
    textField('rw-o-name', 'Name'), textField('rw-o-tin', 'TIN'), textField('rw-o-pct', 'Ownership percent'),
    ownerFields(),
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

function businessAndInvestPapers(): string {
  return `${investPapers()}${businessIncomePapers()}${businessBalancePapers()}`;
}

function workpapersHtml(): string {
  return `${identityAndIncomePapers()}${businessAndInvestPapers()}`;
}
