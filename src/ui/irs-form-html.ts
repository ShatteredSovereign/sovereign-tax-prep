/**
 * Authentic IRS paper-sheet HTML fragments for Form 1040, schedules, and supporting views.
 */
import { INVESTMENT_TAX_SECTIONS, renderInvestmentAdjustments } from './irs-8960.ts';
import { renderSpecialGains } from './special-gains.ts';
import { additionalTaxSections } from '../workpapers/additional-tax-lines.ts';
import { itemizedSections } from '../workpapers/schedule-a-lines.ts';
import { SE_TAX_LINES } from '../workpapers/schedule-se-lines.ts';
import { schedule1Workpaper } from './self-employed-client.ts';
import { escapeHtml } from './brand.ts';

/** One numbered IRS line rendered with a dotted leader and fillable amount box. */
export interface IrsLineSpec {
  readonly line: string;
  readonly label: string;
  readonly boxId: string;
  readonly emph?: boolean;
}

function amountCells(boxId: string): string {
  return `<span class="irs-py py-col" data-py="${escapeHtml(boxId)}"></span><span class="irs-amt" data-box="${escapeHtml(boxId)}"></span>`;
}

/** Render one official IRS numbered line with PY and current-year boxes. */
export function irsLine(spec: IrsLineSpec): string {
  const emph = spec.emph === true ? ' emph' : '';
  return `<div class="irs-line${emph}" data-box-row="${escapeHtml(spec.boxId)}"><span class="ln">${escapeHtml(spec.line)}</span><span class="lbl">${escapeHtml(spec.label)}</span>${amountCells(spec.boxId)}</div>`;
}

function irsLines(specs: readonly IrsLineSpec[]): string {
  return specs.map(spec => irsLine(spec) + (spec.boxId === 'sch1:17' ? schedule1Workpaper() : '')).join('');
}

function masthead(formNo: string, title: string, year: string, extraLeft = ''): string {
  return [
    '<hr class="irs-rule" />',
    '<div class="irs-mast">',
    `<div><div class="irs-form-kicker">Form</div><div class="irs-form-no">${escapeHtml(formNo)}</div>${extraLeft}</div>`,
    `<div class="irs-dept">Department of the Treasury—Internal Revenue Service<strong>${escapeHtml(title)}</strong></div>`,
    `<div><div class="irs-year">${escapeHtml(year)}</div><div class="irs-omb">OMB No. 1545-0074</div><div class="irs-use-only">IRS Use Only—Do not write or staple in this space.</div></div>`,
    '</div>',
  ].join('');
}

function scheduleMast(schedule: string, title: string, year: string): string {
  return [
    '<hr class="irs-rule" />',
    '<div class="irs-mast">',
    `<div><div class="irs-form-kicker">${escapeHtml(schedule)}</div><div class="irs-form-no" style="font-size:18px;">(Form 1040)</div></div>`,
    `<div class="irs-dept">Department of the Treasury—Internal Revenue Service<strong>${escapeHtml(title)}</strong><div>Attach to Form 1040.</div></div>`,
    `<div><div class="irs-year">${escapeHtml(year)}</div><div class="irs-omb">OMB No. 1545-0074</div></div>`,
    '</div>',
  ].join('');
}

function sheet(formId: string, header: string, sections: readonly { readonly title: string; readonly lines: readonly IrsLineSpec[] }[]): string {
  const body = sections.map((sec) => `<div class="irs-sec">${escapeHtml(sec.title)}</div>${irsLines(sec.lines)}`).join('');
  return `<article class="irs-sheet" data-form-sheet="${escapeHtml(formId)}" style="display:none">${header}${body}<div class="irs-foot"><span class="irs-title"></span><span class="irs-tax-year">2025</span></div></article>`;
}

function L(formId: string, line: string, label: string, emph = false): IrsLineSpec {
  return { line, label, boxId: `${formId}:${line}`, emph };
}

function taxLayout(form: 'sch2' | 'f8959', year: number): string {
  return additionalTaxSections(form, year).map(section => {
    const rows = section.rows.map(([line, label, , emph]) => L(form, line, label, emph));
    return '<div class="irs-sec">' + escapeHtml(section.title) + '</div>' + irsLines(rows);
  }).join('');
}

function annualTaxSheet(form: 'sch2' | 'f8959', mast: string): string {
  const note = form === 'sch2'
    ? 'Only calculated taxes appear in the totals. Review other tax additions and employment taxes separately.'
    : 'Review railroad compensation, unreported tips and Form 8919 separately. These amounts are excluded.';
  const header = mast + '<div class="irs-std-note">' + note + '</div><div class="rw-review" data-medicare-note hidden></div>';
  const current = '<div data-tax-edition="combined">' + taxLayout(form, 2025) + '</div>';
  const alternate = '<template>' + taxLayout(form, 2026) + '</template>';
  return sheet(form, header + current + alternate, []);
}

const PARTIAL_TOTALS = '<div class="irs-std-note">Estimates include supported entries only. Review any applicable unsupported lines separately.</div>';

function renderSchedules123Html(): string {
  return [
    sheet('sch1', scheduleMast('SCHEDULE 1', 'Additional Income and Adjustments to Income', '2025') + PARTIAL_TOTALS, [
      { title: 'Part I — Additional Income', lines: [L('sch1', '1', 'Taxable refunds, credits, or offsets of state and local income taxes'), L('sch1', '2a', 'Alimony received'), L('sch1', '3', 'Business income or (loss). Attach Schedule C'), L('sch1', '4', 'Other gains or (losses). Attach Form 4797'), L('sch1', '5', 'Rental real estate, royalties, partnerships, S corporations, trusts, etc.'), L('sch1', '6', 'Farm income or (loss). Attach Schedule F'), L('sch1', '7', 'Unemployment compensation'), L('sch1', '8v', 'Ordinary income from digital assets'), L('sch1', '8z', 'Other income'), L('sch1', '9', 'Total other income'), L('sch1', '10', 'Additional income. Combine lines 1 through 7 and 9', true)] },
      { title: 'Part II — Adjustments to Income', lines: [L('sch1', '11', 'Educator expenses'), L('sch1', '13', 'Health savings account deduction'), L('sch1', '15', 'Deductible part of self-employment tax'), L('sch1', '16', 'Self-employed SEP, SIMPLE, and qualified plans'), L('sch1', '17', 'Self-employed health insurance deduction'), L('sch1', '20', 'IRA deduction'), L('sch1', '21', 'Student loan interest deduction'), L('sch1', '26', 'Adjustments to income', true)] },
    ]),
    annualTaxSheet('sch2', scheduleMast('SCHEDULE 2', 'Additional Taxes', '2025')),
    sheet('sch3', scheduleMast('SCHEDULE 3', 'Additional Credits and Payments', '2025') + PARTIAL_TOTALS, [
      { title: 'Part I — Nonrefundable Credits', lines: [L('sch3', '1', 'Foreign tax credit. Attach Form 1116 if required'), L('sch3', '2', 'Credit for child and dependent care expenses'), L('sch3', '3', 'Education credits from Form 8863'), L('sch3', '4', 'Retirement savings contributions credit'), L('sch3', '6z', 'Other nonrefundable credits'), L('sch3', '8', 'Total nonrefundable credits', true)] },
      { title: 'Part II — Other Payments and Refundable Credits', lines: [L('sch3', '9', 'Net premium tax credit. Attach Form 8962'), L('sch3', '15', 'Total other payments and refundable credits', true)] },
    ]),
  ].join('');
}

function itemizedLayout(year: number): string {
  const note = year === 2026
    ? '<p class="rw-review">Draft 2026 form. Review charitable gifts and Form 1040 line 12f separately. The workpaper excludes these gifts.</p>'
    : '';
  return note + itemizedSections(year).map(section => {
    const rows = section.rows.map(([line, label, total]) => L('schA', line, label, total));
    return '<div class="irs-sec">' + escapeHtml(section.title) + '</div>' + irsLines(rows);
  }).join('');
}

function itemizedSheet(): string {
  const header = scheduleMast('SCHEDULE A', 'Itemized Deductions', '2025');
  const note = '<div class="irs-std-note">Estimate from entered deductions only. Blank lines are excluded. See Schedule A workpaper to enter amounts. Form 1040 uses the larger of the standard and itemized deductions.</div>';
  const current = '<div data-tax-edition="combined">' + itemizedLayout(2025) + '</div>';
  const alternate = '<template>' + itemizedLayout(2026) + '</template>';
  return sheet('schA', header + note + current + alternate, []);
}

function renderSchedulesAtoCHtml(): string {
  return [
    itemizedSheet(),
    sheet('schB', scheduleMast('SCHEDULE B', 'Interest and Ordinary Dividends', '2025'), [
      { title: 'Part I — Interest', lines: [L('schB', '2', 'Add the amounts on line 1'), L('schB', '4', 'Subtract line 3 from line 2', true)] },
      { title: 'Part II — Ordinary Dividends', lines: [L('schB', '6', 'Add the amounts on line 5', true)] },
    ]),
    sheet('schC', scheduleMast('SCHEDULE C', 'Profit or Loss From Business', '2025'), [
      { title: 'Part I — Income', lines: [L('schC', '1', 'Gross receipts or sales'), L('schC', '2', 'Returns and allowances'), L('schC', '3', 'Subtract line 2 from line 1'), L('schC', '4', 'Cost of goods sold'), L('schC', '5', 'Gross profit'), L('schC', '7', 'Gross income', true)] },
      { title: 'Part II — Expenses / Net Profit', lines: [L('schC', '13', 'Depreciation and section 179 expense deduction'), L('schC', '24b', 'Deductible meals'), L('schC', '28', 'Total expenses'), L('schC', '31', 'Net profit or (loss)', true)] },
    ]),
  ].join('');
}

function renderScheduleD(): string {
  return [
    renderSpecialGains(),
    sheet('schD', scheduleMast('SCHEDULE D', 'Capital Gains and Losses', '2025') + '<div class="irs-std-note">Sales are listed on Form 8949. Review special rate gains and investment interest separately before relying on the tax estimate.</div>', [
      { title: 'Part I — Short-Term Capital Gains and Losses', lines: [
        L('schD', '1a', 'Totals for all short-term transactions reported on Form 1099-B for which basis was reported to the IRS and for which you have no adjustments'),
        L('schD', '1b', 'Totals for all transactions reported on Form 8949 with Box A or G checked'),
        L('schD', '2', 'Totals for all transactions reported on Form 8949 with Box B or H checked'),
        L('schD', '3', 'Totals for all transactions reported on Form 8949 with Box C or I checked'),
        L('schD', '4', 'Short-term gain from Form 6252 and short-term gain or (loss) from Forms 4684, 6781, and 8824'),
        L('schD', '5', 'Net short-term gain or (loss) from partnerships, S corporations, estates, and trusts from Schedule(s) K-1'),
        L('schD', '6', 'Short-term capital loss carryover'),
        L('schD', '7', 'Net short-term capital gain or (loss). Combine lines 1a through 6', true),
      ] },
      { title: 'Part II — Long-Term Capital Gains and Losses', lines: [
        L('schD', '8a', 'Totals for all long-term transactions reported on Form 1099-B for which basis was reported to the IRS and for which you have no adjustments'),
        L('schD', '8b', 'Totals for all transactions reported on Form 8949 with Box D or J checked'),
        L('schD', '9', 'Totals for all transactions reported on Form 8949 with Box E or K checked'),
        L('schD', '10', 'Totals for all transactions reported on Form 8949 with Box F or L checked'),
        L('schD', '11', 'Gain from Form 4797, Part I; long-term gain from Forms 2439 and 6252; and long-term gain or (loss) from Forms 4684, 6781, and 8824'),
        L('schD', '12', 'Net long-term gain or (loss) from partnerships, S corporations, estates, and trusts from Schedule(s) K-1'),
        L('schD', '13', 'Capital gain distributions'),
        L('schD', '14', 'Long-term capital loss carryover'),
        L('schD', '15', 'Net long-term capital gain or (loss). Combine lines 8a through 14', true),
      ] },
      { title: 'Part III — Summary', lines: [
        L('schD', '16', 'Combine lines 7 and 15', true),
        L('schD', '17', 'Are lines 15 and 16 both gains?'),
        L('schD', '18', '28% rate gain'),
        L('schD', '19', 'Unrecaptured section 1250 gain'),
        L('schD', '20', 'Are lines 18 and 19 both zero or blank, with no Form 4952 filed?'),
        L('schD', '21', 'If line 16 is a loss, enter the smaller of the loss or ($3,000)'),
        L('schD', '22', 'Qualified dividends on Form 1040 line 3a?'),
      ] },
    ]),
  ].join('');
}

function renderSchedulesDtoSeHtml(): string {
  return [
    renderScheduleD(),
    sheet('schE', scheduleMast('SCHEDULE E', 'Supplemental Income and Loss', '2025'), [
      { title: 'Part I — Income or Loss From Rental Real Estate and Royalties', lines: [L('schE', '3', 'Rents received'), L('schE', '18', 'Depreciation expense or depletion'), L('schE', '20', 'Total expenses'), L('schE', '21', 'Income or loss before passive loss limits'), L('schE', '26', 'Total rental real estate and royalty income or (loss)', true)] },
      { title: 'Part II — Partnerships and S Corporations', lines: [L('schE', '32', 'Total partnership and S corporation income or (loss)', true)] },
      { title: 'Part III — Estates and Trusts', lines: [L('schE', '37', 'Total estate and trust income or (loss)', true)] },
      { title: 'Part V — Summary', lines: [L('schE', '41', 'Total income or (loss) to Schedule 1, line 5', true)] },
    ]),
    sheet('schF', scheduleMast('SCHEDULE F', 'Profit or Loss From Farming', '2025'), [
      { title: 'Farm Income and Expenses', lines: [L('schF', '9', 'Gross income'), L('schF', '33', 'Total expenses'), L('schF', '34', 'Net farm profit or (loss)', true)] },
    ]),
    sheet('schSE', scheduleMast('SCHEDULE SE', 'Self-Employment Tax', '2025') +
      '<div class="rw-review" data-wage-note="schSE:8a" hidden></div>' +
      '<div class="irs-std-note">Regular method only. Review church wages, railroad compensation, Forms 4137 and 8919 separately. If line 8a reaches the wage base, skip to line 11.</div>', [
      { title: 'Self-Employment Tax', lines: [L('schSE', '1a', 'Net farm profit or loss'), L('schSE', '2', 'Net profit or (loss) from Schedule C and partnership earnings'), L('schSE', '3', 'Combine farm and nonfarm earnings'), L('schSE', '4a', 'Net earnings after the 92.35% adjustment'),
        ...SE_TAX_LINES.map(([line, label]) => L('schSE', line, label, line === '12'))] },
    ]),
  ].join('');
}

/** Render every schedule and supplemental form as an IRS paper sheet. */
export function renderIrsScheduleSheetsHtml(): string {
  return [renderSchedules123Html(), renderSchedulesAtoCHtml(), renderSchedulesDtoSeHtml(), renderSupplementalFormsHtml()].join('');
}

function renderSupplementalFormsHtml(): string {
  return [
    sheet('f1116', masthead('1116', 'Foreign Tax Credit', '2025'), [
      { title: 'Part I / Part II / Part III', lines: [L('f1116', '1a', 'Gross income from sources within the country'), L('f1116', '6', 'Total deductions'), L('f1116', '8', 'Foreign taxes paid or accrued'), L('f1116', '14', 'Total foreign taxes available for credit'), L('f1116', '21', 'Limitation'), L('f1116', '24', 'Foreign tax credit', true), L('f1116', 'credit', 'Credit allowed (workpaper tie-out)', true)] },
    ]),
    '<div class="f1116-recon" data-form-sheet="f1116" style="display:none"><h3 style="margin:0 0 6px;">Unified Form 1116 FTC Reconciliation Workpaper</h3><div class="mono" style="color:#333;margin-bottom:6px;">Basket → Country (incl. RIC) → Source · PY | Auto-Flow | Override | Delta | Final · 10-year carryforwards</div><div id="gf-1116"></div></div>',
    sheet('f6251', masthead('6251', 'Alternative Minimum Tax—Individuals', '2025'), [
      { title: 'Part I / Part II', lines: [L('f6251', '4', 'Alternative minimum taxable income'), L('f6251', '11', 'Tentative minimum tax', true)] },
    ]),
    annualTaxSheet('f8959', masthead('8959', 'Additional Medicare Tax', '2025')),
    renderInvestmentAdjustments(),
    sheet('f8960', masthead('8960', 'Net Investment Income Tax', '2025'), INVESTMENT_TAX_SECTIONS.map(section => ({
      title: section.title,
      lines: section.rows.map(([line, label]) => L('f8960', line, label, ['8', '11', '12', '17'].includes(line))),
    }))),
    sheet('f8995A', masthead('8995-A', 'Qualified Business Income Deduction', '2025'), [
      { title: 'Qualified Business Income Deduction', lines: [L('f8995A', '39', 'Qualified business income deduction', true)] },
    ]),
  ].join('');
}

/** Supporting input / statement / CPA queue views that live in the form navigator. */
export function renderIrsSupportViewsHtml(): string {
  return [
    '<article class="support-sheet" data-form-sheet="los" style="display:none"><h2>Oil &amp; Gas Lease Operating Statements</h2><div id="gf-los"></div></article>',
    '<article class="support-sheet" data-form-sheet="statements" style="display:none"><h2>Match a custom statement to your tax return</h2>',
    '<div class="form-grid"><div class="field"><label for="gf-payer">Payer</label><input id="gf-payer" value="Crescent Talent LLC" /></div>',
    '<div class="field"><label for="gf-map-field">Tax field</label><select id="gf-map-field"><option value="scheduleC.grossReceiptsCents">Schedule C: Gross receipts</option><option value="scheduleC.operatingExpensesCents">Schedule C: Commissions and business expenses</option><option value="scheduleC.netPayableCents">Schedule C: Net payment</option><option value="scheduleE.grossRentsCents">Schedule E: Gross rents</option><option value="scheduleE.royaltiesCents">Schedule E: Royalties</option><option value="scheduleE.expensesCents">Schedule E: Expenses</option><option value="federalTaxWithheldCents">Federal tax withheld</option><option value="stateTaxWithheldCents">State tax withheld</option></select><label for="gf-map-custom">Other tax field (optional)</label><input id="gf-map-custom" placeholder="Overrides the selection above" /></div></div>',
    '<textarea id="gf-statement" rows="5" style="width:100%"></textarea>',
    '<div class="actions" style="margin-top:8px;"><button id="gf-tokenize" type="button" class="btn-sm">Show amounts to match</button>',
    '<button id="gf-save-template" type="button" class="btn-sm">Save Payer Template</button></div>',
    '<div id="gf-tokens" style="margin-top:8px;"></div><div id="gf-templates" class="mono"></div></article>',
    '<article class="support-sheet" data-form-sheet="cpa-queue" style="display:none"><h2>CPA Review Queue — Override Adjustments</h2><div id="gf-review-queue" class="mono">No override adjustments.</div>',
    '<h2 style="margin-top:16px;">Workpaper Binder Audit</h2><div id="gf-audit" class="mono">No workpaper audit events.</div></article>',
  ].join('');
}
