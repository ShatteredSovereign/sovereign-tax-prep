/**
 * Dollar workpapers for the live return. Full IRS sheets are rendered separately.
 */
import { incomeSchedules } from './rental-client.ts';
import { itemizedPapers } from './itemized-client.ts';
import { assetPapers } from './asset-client.ts';
import { investmentPickers } from './investment-client.ts';
import { custodyPapers } from './custodial-cash-client.ts';
import { passiveWorkpaper } from './passive-client.ts';
import { balanceFields, incomeFields, ownerFields } from './business-workpapers.ts';
import { renderFullBusinessFormsHtml, renderFullInvestmentFormsHtml } from './irs-full-forms-html.ts';

function dollarField(id: string, label: string): string {
  const placeholder = id.startsWith('rw-w2-') ? '' : '0.00';
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" inputmode="decimal" placeholder="${placeholder}" /></div>`;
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
    '<div class="field"><label for="rw-fs">Filing status</label><select id="rw-fs"><option value="single">Single</option><option value="mfj">Married filing jointly</option><option value="mfs">Married filing separately</option><option value="hoh">Head of household</option><option value="qss">Qualifying surviving spouse</option></select></div>',
    textField('rw-entity', 'Entity name'), textField('rw-ein', 'EIN'),
    '</div><button id="rw-save-identity" type="button" class="btn-accent">Save identity</button><div class="rw-error" id="rw-identity-error" role="status"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-w2" style="display:none"><h2>Form W-2</h2><label>W-2 to edit<select id="rw-w2-choice"></select></label><div class="form-grid">',
    textField('rw-w2-emp', 'Employer'), dollarField('rw-w2-wages', 'Box 1 wages ($)'), dollarField('rw-w2-wh', 'Box 2 federal income tax withheld ($)'),
    dollarField('rw-w2-ss', 'Box 3 Social Security wages ($)'),
    dollarField('rw-w2-medicare', 'Box 5 Medicare wages and tips ($)'), dollarField('rw-w2-medicare-wh', 'Box 6 Medicare tax withheld ($)'),
    dollarField('rw-w2-tips', 'Box 7 Social Security tips, if reported ($)'),
    '<p class="rw-help">Leave unknown amounts blank. Missing Box 2 leaves Form 1040 withholding and payments provisional. Schedule SE uses Box 1 provisionally for a missing Box 3 and adds reported Box 7 tips.</p>',
    '<p class="rw-help">Blank Box 5 uses Box 1 for a provisional calculation. Enter Boxes 5 and 6 for every W-2 to reconcile Additional Medicare withholding on Form 8959. Enter zero only if reported.</p>',
    '</div><button id="rw-add-w2" type="button" class="btn-accent">Add W-2</button><div class="rw-error" id="rw-w2-error" role="alert"></div><div id="rw-w2-list" class="mono"></div></article>',
    itemizedPapers(dollarField),
    incomeSchedules(dollarField, textField),
  ].join('');
}

function contractPapers(): string {
  return [
    '<div class="rw-group"><h3>3. Section 1256 contracts (Form 6781)</h3>',
    '<p class="rw-help">Use one method per year. Saving replaces the previous Section 1256 entries. Enter losses as negative amounts. Equity options stay on Form 8949.</p>',
    '<label>Source for Part I<select id="rw-1256-method"><option value="net">Combined net</option>',
    '<option value="detail">Accounts or transactions</option></select></label>',
    '<div id="rw-1256-net"><p class="rw-help">Enter the combined realized and year-end mark-to-market amount. This supplies the net only.</p>',
    dollarField('rw-1256', 'Section 1256 net gain or (loss) ($)'), '</div>',
    '<div id="rw-1256-detail" hidden><p class="rw-help">Enter each broker’s Form 1099-B box 11 amount once. List transactions separately only if the broker did not report them for this year.</p>',
    '<div id="rw-1256-accounts"></div><button type="button" class="btn-sm" id="rw-1256-add">Add account or transaction</button>',
    '<div class="form-grid">', dollarField('rw-1256-adjustment', 'Line 4 adjustment, if any ($)'),
    textField('rw-1256-explanation', 'Adjustment explanation for the statement'), '</div></div>',
    '<p class="rw-help">No box D loss carryback election is applied. Review carryback eligibility separately.</p>',
    '<label><input type="checkbox" id="rw-4952" /> Filing Form 4952 for investment interest</label></div>',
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
    '<div id="rw-invest-status" class="rw-help"></div><div id="rw-batch-result" class="rw-help" role="status"></div><div id="rw-import-result"></div></div>',
    '<div class="rw-group"><h3>2. Opening lots</h3><p class="rw-help">Enter lots held on January 1. If an IRA or Roth statement omits cost, select Retirement account above and leave cost basis blank. Taxable holdings require a cost. Enter 0 only for a known zero basis.</p><label>Opening lot to edit<select id="rw-lot-choice"></select></label><div class="form-grid">',
    textField('rw-lot-sym', 'Opening lot symbol'), textField('rw-lot-qty', 'Quantity'), textField('rw-lot-date', 'Date acquired'),
    dollarField('rw-lot-cost', 'Cost basis ($)'),
    '</div><label><input id="rw-lot-duplicate" type="checkbox" /> Record an intentional duplicate of an identical opening lot</label> <button id="rw-add-lot" type="button" class="btn-sm">Add opening lot</button><div id="rw-lot-error" class="rw-error" role="alert"></div></div>',
    contractPapers(),
    investmentPickers(),
    '<div class="rw-group"><h3>4. Staking rewards</h3><p class="rw-help">Enter each reward’s fair market value on the credit date. That amount is ordinary income and the lot’s cost basis.</p><div class="form-grid">',
    textField('rw-stake-sym', 'Staking symbol'), textField('rw-stake-date', 'Credit date'), textField('rw-stake-qty', 'Units credited'),
    dollarField('rw-stake-fmv', 'Receipt FMV ($)'),
    '</div></div>',
    '<div class="rw-group"><h3>5. RSU vestings</h3><p class="rw-help">Enter the vest-date fair market value. Shares withheld for tax are not delivered. Net shares take that FMV as basis.</p><div class="form-grid">',
    textField('rw-rsu-sym', 'RSU symbol'), textField('rw-rsu-date', 'Vest date'), dollarField('rw-rsu-fmv', 'RSU FMV per share ($)'),
    textField('rw-rsu-sh', 'Gross shares vested'), textField('rw-rsu-net', 'Net shares delivered'),
    '</div><button id="rw-save-invest" type="button" class="btn-sm">Save 6781 / staking / RSU</button>',
    '<div id="rw-invest-save-status" role="status" class="rw-help"></div><div id="rw-invest-save-error" class="rw-error" role="alert"></div></div>',
    custodyPapers(),
    '</article>',
  ].join('');
}

function businessIncomePapers(): string {
  return [
    passiveWorkpaper(dollarField),
    '<article class="support-sheet" data-form-sheet="wp-biz" style="display:none"><h2>Business income and deductions (dollars)</h2>',
    incomeFields(),
    '<button id="rw-save-biz" type="button" class="btn-accent">Save business amounts</button>',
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
    '<article class="support-sheet" data-form-sheet="wp-owner" style="display:none"><h2>Shareholder / partner basis</h2>',
    '<p class="rw-help">Enter beginning stock or outside basis, plus debt basis for an outstanding shareholder loan. Enter 0 to confirm zero. Blank required amounts leave the basis calculation pending.</p>',
    '<label>Owner <select id="rw-edit-owner"><option value="">New owner</option></select></label><div class="form-grid">',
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
    '</div><button id="rw-save-takeover" type="button" class="btn-accent">Apply takeover balances</button><div class="rw-error" id="rw-takeover-error" role="alert"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-tieout" style="display:none"><h2>Internal checks</h2>',
    '<p class="mono">These checks test the return against itself. They are not an external grader result.</p>',
    '<div id="rw-tieout"></div></article>',
  ].join('');
}

function businessAndInvestPapers(): string {
  return `${investPapers()}${businessIncomePapers()}${businessBalancePapers()}`;
}

function workpapersHtml(): string {
  return `${identityAndIncomePapers()}${assetPapers(textField, dollarField)}${businessAndInvestPapers()}`;
}
