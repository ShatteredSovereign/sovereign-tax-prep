/**
 * Full IRS paper-sheet facsimiles. Every official numbered line is rendered.
 * Unsupported amounts are marked on the sheet rather than omitted.
 */
import { dispositionHeader } from './investment-client.ts';
import { basisPages, ownerPicker } from './business-client.ts';
import { officerGrid } from './officer-client.ts';
import { escapeHtml } from './brand.ts';
import { irsLine, type IrsLineSpec } from './irs-form-html.ts';
import {
  FORM_1120S_K1_LINES,
  FORM_1120S_K_LINES,
  FORM_1120S_L_LINES,
  FORM_1120S_LINES,
  FORM_1120S_M1_LINES,
  FORM_1120S_M2_LINES,
  FORM_1125E_LINES,
  M2_ACCOUNTS,
  type IrsCatalogLine,
} from './irs-form-lines.ts';
import {
  FORM_1065_K1_LINES,
  FORM_1065_ITEM_L_LINES,
  FORM_1065_K_LINES,
  FORM_1065_L_LINES,
  FORM_1065_LINES,
  FORM_1065_M1_LINES,
  FORM_1065_M2_LINES,
} from './irs-form-lines-more.ts';
import {
  FORM_4562_LINES,
  FORM_4797_DRAFT_YEAR,
  form4797Lines,
  FORM_6781_LINES,
  FORM_8582_LINES,
  FORM_8949_LINES,
  PARTNER_BASIS_LINES,
} from './irs-form-lines-invest.ts';

function specs(formId: string, lines: readonly IrsCatalogLine[]): IrsLineSpec[] {
  return lines.map(([line, label]) => ({
    line: formId.endsWith('K1') ? line.split('-')[0] ?? line : line,
    label,
    boxId: `${formId}:${line}`,
    emph: line === '22' || line === '23' || line === '15' || line === '27' || line === '11' || line === '8',
  }));
}

function mast(formNo: string, title: string, schedule = false): string {
  const kicker = schedule ? 'Schedule' : 'Form';
  const omb = formNo === '6781' ? '1545-0074' : '1545-0123';
  return [
    '<hr class="irs-rule" />',
    '<div class="irs-mast">',
    `<div><div class="irs-form-kicker">${kicker}</div><div class="irs-form-no">${escapeHtml(formNo)}</div></div>`,
    `<div class="irs-dept">Department of the Treasury—Internal Revenue Service<strong>${escapeHtml(title)}</strong></div>`,
    '<div><div class="irs-year">2025</div><div class="irs-omb">OMB No. ' + omb + '</div></div>',
    '</div>',
  ].join('');
}

function sheet(formId: string, header: string, body: string, extraClass = ''): string {
  return `<article class="irs-sheet${extraClass}" data-form-sheet="${formId}" data-full-form="1" style="display:none">${header}${body}<div class="irs-foot"><span class="irs-title"></span><span class="irs-tax-year">2025</span></div></article>`;
}

function linesHtml(formId: string, title: string, lines: readonly IrsCatalogLine[]): string {
  return `<div class="irs-sec">${escapeHtml(title)}</div>${specs(formId, lines).map(irsLine).join('')}`;
}

function boyEoyLine(formId: string, line: string, label: string): string {
  const boxId = `${formId}:${line}`;
  return `<div class="irs-line irs-l-line" data-box-row="${escapeHtml(boxId)}"><span class="ln">${escapeHtml(line)}</span><span class="lbl">${escapeHtml(label)}</span><span class="irs-py" data-py="${escapeHtml(boxId)}"></span><span class="irs-amt" data-box="${escapeHtml(boxId)}"></span></div>`;
}

function scheduleLHtml(formId: string, lines: readonly IrsCatalogLine[]): string {
  const head = '<div class="irs-l-head"><span></span><span></span><span>Beginning of tax year</span><span>End of tax year</span></div>';
  return `${head}${lines.map(([line, label]) => boyEoyLine(formId, line, label)).join('')}`;
}

function form6781Html(): string {
  const part = (ids: string[]) => FORM_6781_LINES.filter(([line]) => ids.includes(line));
  return [
    '<div class="irs-sec">Part I — Section 1256 contracts marked to market</div>',
    '<table class="wp-grid" style="width:100%;table-layout:fixed"><thead><tr><th style="width:6%">Line</th>',
    '<th style="width:48%">(a) Account or transaction</th><th class="num">(b) Loss</th><th class="num">(c) Gain</th></tr></thead>',
    '<tbody data-6781-accounts><tr><td>1</td><td colspan="3">No accounts entered.</td></tr></tbody>',
    '<tfoot><tr><th>2</th><th>Column totals</th><td><span class="irs-amt" data-box="f6781:2b"></span></td>',
    '<td><span class="irs-amt" data-box="f6781:2c"></span></td></tr></tfoot></table>',
    specs('f6781', part(['3', '4'])).map(irsLine).join(''),
    '<div data-6781-statement style="overflow-wrap:anywhere"></div>',
    specs('f6781', part(['5', '6', '7', '8', '9'])).map(irsLine).join(''),
    linesHtml('f6781', 'Part II — Gains and losses from straddles', part(['10', '11a', '11b', '12', '13a', '13b'])),
    linesHtml('f6781', 'Part III — Unrecognized gains', part(['14'])),
  ].join('');
}

function form8949Html(): string {
  const cols = dispositionHeader();
  return [
    linesHtml('f8949', 'Part I — Short-term and Part II — Long-term totals', FORM_8949_LINES),
    '<div class="irs-sec">Transactions (columns a through h)</div>',
    '<template id="gf-8949-head">' + cols + '</template>',
    '<div id="gf-8949-lots" class="irs-8949-lots">No dispositions yet.</div>',
  ].join('');
}

function shareholderAccountsHtml(): string {
  const headers = M2_ACCOUNTS.map(([, title]) => '<th scope="col">' + escapeHtml(title) + '</th>').join('');
  const rows = FORM_1120S_M2_LINES.map(([line, label]) => {
    const cells = M2_ACCOUNTS.map(([suffix, , applicable]) => {
      if (!applicable.includes(line)) return '<td aria-label="Not applicable" style="background:#eee"></td>';
      const id = 'f1120sM2:' + line + suffix;
      return '<td class="num" style="padding:2px;white-space:nowrap"><span class="irs-amt" data-box="' + id + '"></span></td>';
    }).join('');
    return '<tr><th scope="row" style="text-align:left">' + line + ' · ' + escapeHtml(label) + '</th>' + cells + '</tr>';
  });
  return [
    '<div class="irs-sec">Analysis of shareholder accounts</div>',
    '<div style="overflow-x:auto"><table class="wp-grid" style="font-size:11px"><thead><tr><th scope="col">Line</th>',
    headers, '</tr></thead><tbody>', ...rows, '</tbody></table></div>',
    '<p>AAA is accumulated adjustments. PTI is pre-1983 income previously taxed. AE&amp;P is accumulated earnings and profits. OAA is other adjustments. Subtract reductions and distributions shown as positive amounts.</p>',
    '<p data-account-check="pti-owners"></p>',
  ].join('');
}

function reconciliationNote(): string {
  return '<p data-account-check="m1-books"></p><p data-book-explanation style="white-space:pre-wrap"></p>';
}

/** Render full business-return IRS sheets. */
export function renderFullBusinessFormsHtml(): string {
  return [
    sheet('f1120s', mast('1120-S', 'U.S. Income Tax Return for an S Corporation'), linesHtml('f1120s', 'Income, deductions, tax and payments', FORM_1120S_LINES) +
      '<p data-account-check="sale-period"></p><p data-account-check="officer-compensation"></p>'),
    sheet('f1125e', mast('1125-E', 'Compensation of Officers'), officerGrid() +
      linesHtml('f1125e', 'Compensation and allocation', FORM_1125E_LINES) + '<p data-account-check="officer-compensation"></p>'),
    sheet('f1120sK', mast('1120-S', 'Schedule K — Shareholders’ Pro Rata Share Items', true), linesHtml('f1120sK', 'Shareholders’ pro rata share items', FORM_1120S_K_LINES)),
    sheet('f1120sL', mast('1120-S', 'Schedule L — Balance Sheets per Books', true), scheduleLHtml('f1120sL', FORM_1120S_L_LINES) +
      '<p data-account-check="retained-earnings"></p><p data-equity-reason style="white-space:pre-wrap"></p>' +
      '<p data-account-check="shareholder-loans-beginning"></p><p data-account-check="shareholder-loans"></p>' +
      '<p data-account-check="prior-close"></p>', ' irs-boy-eoy'),
    sheet('f1120sM1', mast('1120-S', 'Schedule M-1 — Reconciliation of Income (Loss) per Books', true), linesHtml('f1120sM1', 'Book-to-tax reconciliation', FORM_1120S_M1_LINES) + reconciliationNote()),
    sheet('f1120sM2', mast('1120-S', 'Schedule M-2 — Analysis of AAA, PTI, AE&P, and OAA', true),
      shareholderAccountsHtml()),
    sheet('f1120sK1', mast('1120-S', 'Schedule K-1 — Shareholder’s Share of Income', true), ownerPicker() + linesHtml('f1120sK1', 'Shareholder K-1', FORM_1120S_K1_LINES)),
    sheet('f7203', mast('7203', 'S Corporation Shareholder Stock and Debt Basis Limitations'), basisPages(linesHtml)),
    sheet('f1065', mast('1065', 'U.S. Return of Partnership Income'), linesHtml('f1065', 'Income, deductions, tax and payments', FORM_1065_LINES) +
      '<p data-account-check="sale-period"></p>'),
    sheet('f1065K', mast('1065', 'Schedule K — Partners’ Distributive Share Items', true),
      '<p data-account-check="partner-shares" role="status"></p>' +
      linesHtml('f1065K', 'Partners’ distributive share items', FORM_1065_K_LINES) + '<p data-account-check="partner-earnings"></p>'),
    sheet('f1065L', mast('1065', 'Schedule L — Balance Sheets per Books', true), scheduleLHtml('f1065L', FORM_1065_L_LINES), ' irs-boy-eoy'),
    sheet('f1065M1', mast('1065', 'Schedule M-1 — Reconciliation of Income (Loss) per Books', true), linesHtml('f1065M1', 'Book-to-tax reconciliation', FORM_1065_M1_LINES) + reconciliationNote()),
    sheet('f1065M2', mast('1065', 'Schedule M-2 — Analysis of Partners’ Capital Accounts', true),
      linesHtml('f1065M2', 'Partners’ tax-basis capital', FORM_1065_M2_LINES) +
      '<p data-account-check="m2-capital"></p><p data-account-check="capital-start"></p><p data-account-check="capital-end"></p>'),
    sheet('f1065K1', mast('1065', 'Schedule K-1 — Partner’s Share of Income', true), ownerPicker() +
      '<p data-account-check="partner-shares" role="status"></p>' +
      linesHtml('f1065K1', 'Part II · Item L · Tax-basis capital account', FORM_1065_ITEM_L_LINES) +
      '<p data-capital-explanation style="white-space:pre-wrap"></p>' + linesHtml('f1065K1', 'Part III · Partner’s share', FORM_1065_K1_LINES)),
    sheet('partnerBasis', mast('1065', 'Partner Outside Basis and §752 Liabilities'), ownerPicker() +
      '<p data-account-check="partner-shares" role="status"></p>' + linesHtml('partnerBasis', 'Outside basis rollforward', PARTNER_BASIS_LINES)),
  ].join('');
}

const FORM_4797_BASE_YEAR = 2025;

/** Render full Forms 4562, 4797, 8582, 6781, and 8949. */
export function renderFullInvestmentFormsHtml(): string {
  return [
    sheet('f4562', mast('4562', 'Depreciation and Amortization'), linesHtml('f4562', 'Parts I through VI', FORM_4562_LINES) +
      '<p data-account-check="depreciation-register"></p>'),
    sheet('f4797', mast('4797', 'Sales of Business Property'),
      '<div data-tax-edition="combined" data-draft-year="' + String(FORM_4797_DRAFT_YEAR) + '">' +
      linesHtml('f4797', 'Parts I through IV', form4797Lines(FORM_4797_BASE_YEAR)) + '</div>' +
      '<template><p class="rw-review">2026 draft line numbers. Review the final form before filing.</p>' +
      linesHtml('f4797', 'Parts I through IV', form4797Lines(FORM_4797_DRAFT_YEAR)) + '</template>' +
      '<p>Equipment sales only. Review real property, livestock and other dispositions separately.</p>' +
      '<p data-account-check="sale-period"></p><p data-account-check="depreciation-register"></p>'),
    sheet('f8582', mast('8582', 'Passive Activity Loss Limitations'), linesHtml('f8582', 'Parts I through III', FORM_8582_LINES) + '<div id="gf-8582-rentals"></div>'),
    sheet('f6781', mast('6781', 'Gains and Losses From Section 1256 Contracts and Straddles'), form6781Html()),
    sheet('f8949', mast('8949', 'Sales and Other Dispositions of Capital Assets'), form8949Html()),
  ].join('');
}
