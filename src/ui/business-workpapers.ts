/** Dollar workpaper controls share definitions with the server's field allowlists. */
import { FIRST_LOSS_LINE, TOTAL_LOSS_LINE } from '../federal/business-types.ts';
import { BALANCE_SHEET } from '../federal/schedule-l-lines.ts';
import { BOOK_FIELDS, INCOME_FIELDS, M2_FIELDS, SEPARATE_FIELDS } from '../return-workspace/business-fields.ts';
import { OWNER_FIELDS } from '../return-workspace/owner-fields.ts';
import { PARTNER_DEBT_PERIODS } from '../return-workspace/partner-liabilities.ts';
import { escapeHtml } from './brand.ts';
import { FORM_1120S_L_LINES } from './irs-form-lines.ts';
import { FORM_1065_L_LINES } from './irs-form-lines-more.ts';
import { FORM_7203_LINES } from './irs-form-lines-invest.ts';

type AmountField = readonly [name: string, key: string, label: string, form?: string];

function amount(id: string, [name, key, label, form]: AmountField): string {
  const scope = form ? ` data-for-return="${form}"` : '';
  const placeholder = id.startsWith('rw-l-') ? '' : name === 'dep' ? 'Use Form 4562' : name === 'off' ? 'Use Form 1125-E' : '0.00';
  return `<div class="field"${scope}><label for="${id}">${escapeHtml(label)} ($)</label><input id="${id}" data-dollar="${key}" name="${name}" inputmode="decimal" placeholder="${placeholder}" style="text-align:right;font-variant-numeric:tabular-nums" /></div>`;
}

function partnerLiabilities(): string {
  const periods = PARTNER_DEBT_PERIODS.map(({ label, input, id, amount: key, note, confirm }) => [
    '<div class="form-grid">',
    amount('rw-b-' + input, [input, key, label + ' liabilities allocated to partners']),
    '<div class="field"><label for="rw-b-' + note + '">Explain any ' + label.toLowerCase() +
      ' difference from Schedule L</label><textarea id="rw-b-' + note + '" rows="2"></textarea></div></div>',
    '<p role="status" class="rw-help" data-account-check="' + id + '"></p>',
    '<p role="status" class="rw-help" data-account-check="' + id + '-books"></p>',
    '<label hidden><input type="checkbox" data-review-check="' + id + '-books" data-review-note="' + note + '" name="' + confirm + '" /> ' +
      'I checked the revised ' + label.toLowerCase() + ' difference. The saved explanation still applies.</label>',
  ].join(''));
  return [
    '<div data-for-return="1065"><h3>Partner liabilities</h3>',
    '<p class="rw-help">Use the tax allocation schedule for each total. Include 0 for a confirmed zero. Compare the shares on Owners and basis. Save Schedule L before explaining differences from the books.</p>',
    ...periods, '</div>',
  ].join('');
}

function bookFields(): string {
  return [
    '<h3>Schedule M-1 · Reconcile books to the tax return</h3>',
    '<p class="rw-help">Use the accounting close for the book figures. Include exempt interest only when recorded on the books. Enter each difference once.</p>',
    '<p class="rw-help">Include excess business gifts in total nondeductible expenses above. For M-1, enter that portion only in the gifts field. Move it out of travel or other book expenses if already included there.</p>',
    '<div class="form-grid">',
    BOOK_FIELDS.map(([id, key, label]) => amount('rw-b-' + id, [id, key, label])).join(''),
    '<div class="field"><label for="rw-book-detail">Explain differences and identify supporting accounts</label><textarea id="rw-book-detail" rows="3"></textarea></div></div>',
    '<label><input id="rw-book-reviewed" type="checkbox" /> I reviewed the M-1 differences. Treat any blank adjustment as zero.</label>',
    '<div data-for-return="1065"><label><input id="rw-tax-basis" type="checkbox" /> Schedule L is on the tax basis. Compare both capital balances to Schedule M-2.</label></div>',
    '<p class="rw-help" data-account-check="m1-books" role="status"></p>',
  ].join('');
}

/** Render ordinary operating amounts separately from Schedule K items. */
export function incomeFields(): string {
  const fields = (list: typeof INCOME_FIELDS | typeof SEPARATE_FIELDS) =>
    list.map(([id, key, label, form]) => amount('rw-b-' + id, [id, key, label, form])).join('');
  return [
    '<p class="rw-help">Enter annual amounts in dollars. Use a minus sign for losses.</p><div class="form-grid">',
    fields(INCOME_FIELDS),
    '<p data-for-return="1065" class="rw-help">With a blank override, enter only depreciation outside the register as claimed elsewhere. With a net override and registered deductions, the net plus depreciation elsewhere must match the register, excluding Section 179.</p>',
    '<p role="status" class="rw-help" data-account-check="depreciation-register"></p>',
    '<p data-for-return="1120-S" class="rw-help" data-account-check="officer-compensation"></p>',
    '</div><h3>Schedule K · Separately stated items</h3><div class="form-grid">',
    '<p data-for-return="1065" class="rw-help">Enter partner medical insurance in Owners and basis. Schedule K line 13e includes it automatically. Exclude it from other separately stated deductions and M-1 adjustments.</p>',
    fields(SEPARATE_FIELDS),
    '</div><div data-for-return="1120-S"><h3>Schedule M-2 · Shareholder accounts</h3>',
    '<p class="rw-help">Use prior-year endings as opening balances. Verify any blank balances before relying on the calculation. Blank amounts count as zero. Exempt income flows in from Schedule K. Enter related expenses here only.</p>',
    '<div class="form-grid">',
    M2_FIELDS.map(([id, key, label]) => amount('rw-b-' + id, [id, key, label])).join(''),
    '</div></div>',
    partnerLiabilities(), bookFields(),
    '<div data-for-return="1120-S"><h3>Schedule L · Retained earnings</h3>',
    '<p class="rw-help">Enter only direct book changes to line 24 outside net income and distributions. Use a minus sign for decreases. This affects only the reconciliation. Enter the actual closing balance separately on Schedule L.</p>',
    '<div class="form-grid">',
    amount('rw-b-equity-change', ['equityChange', 'retainedEarningsAdjustmentCents', 'Direct retained earnings adjustment']),
    '<div class="field"><label for="rw-equity-reason">Explain the adjustment and identify the book entry</label><textarea id="rw-equity-reason" rows="3"></textarea></div></div>',
    '<p class="rw-help" data-account-check="retained-earnings" role="status"></p></div>',
  ].join('');
}

/** Use the shared Schedule L definitions for both columns. */
export function balanceFields(): string {
  const corporation = new Map(FORM_1120S_L_LINES);
  const partnership = new Map(FORM_1065_L_LINES);
  return BALANCE_SHEET.map(([s, p, key, name, id]) => {
    const label = key === 'loansToOwnersCents' ? 'Loans to owners' : corporation.get(s) ?? partnership.get(p) ?? name;
    const scope = !s ? '1065' : !p ? '1120-S' : '';
    return amount('rw-l-' + id, [name, key, label, scope]);
  }).join('');
}

/** Include carryovers by loss category in the shareholder editor. */
export function ownerFields(): string {
  const carry = FORM_7203_LINES.filter(([line]) => Number(line) >= FIRST_LOSS_LINE && Number(line) < TOTAL_LOSS_LINE);
  return [
    OWNER_FIELDS.map(([id, input, key, label, form]) => {
      const field = amount('rw-o-' + id, [input, key, label, form]);
      if (input !== 'distributions') return field;
      return field + '<label hidden><input type="checkbox" id="rw-o-confirm-distribution" /> ' +
        'Older returns saved blank partner distributions as zero. I checked this entry and chose blank or a specific amount.</label>';
    }).join(''),
    '<div class="field" data-for-return="1065"><label for="rw-o-capital-note">Explain other capital adjustments</label><input id="rw-o-capital-note" /></div>',
    '<div class="field" data-for-return="1065"><label><input id="rw-o-service" type="checkbox"/> These distributions qualify for service-partner codes F and G (2025 onward)</label></div>',
    '<div class="field" data-for-return="1120-S"><label><input id="rw-o-open" type="checkbox"/> Open account debt (net advances and payments)</label></div></div>',
    '<p class="rw-help">Leave all owner distributions blank to allocate the business total by ownership. Entering any amount, including 0, uses the owner amounts instead. In that case blanks count as zero.</p>',
    '<p class="rw-help" data-for-return="1120-S">Enter only loans made directly to the corporation by the shareholder. Exclude bank debt the shareholder merely guaranteed or co-signed. Item I uses principal. Form 7203 tracks adjusted debt basis separately.</p>',
    '<p class="rw-help" data-account-check="owner-draws" role="status"></p>',
    '<div data-for-return="1065"><p class="rw-help">For each active debt category enter both shares, including 0 when confirmed. Enter the totals for all partners on Business amounts. Check guarantees and individual transfers separately.</p>',
    '<p class="rw-help" data-account-check="partner-shares" role="status"></p></div>',
    '<p class="rw-help" data-for-return="1065">Enter opening tax capital from the prior K-1 separately from outside basis. Use 0 for confirmed zero. Other capital changes exclude guaranteed payments, exempt income and nondeductible expenses. These flow in automatically. Property entries cover unencumbered property and ordinary nonliquidating distributions. Review debt transfers, marketable securities and section 737 transactions separately.</p>',
    '<div data-for-return="1120-S"><p>Enter one formal note or a single open account. Multiple formal notes need separate schedules and cannot be combined here. This workpaper uses the default basis ordering.</p>',
    '<details><summary>Prior suspended losses by Form 7203 line</summary><div class="form-grid">',
    carry.map(([line, label]) => amount('rw-o-carry' + line, ['carry' + line, 'carry' + line, line + ' · ' + label])).join(''),
    '</div></details></div><div id="rw-owner-error" class="rw-error" role="alert">',
  ].join('');
}
