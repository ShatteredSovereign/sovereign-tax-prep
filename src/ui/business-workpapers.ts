/** Dollar workpaper controls share definitions with the server's field allowlists. */
import { FIRST_LOSS_LINE, TOTAL_LOSS_LINE } from '../federal/business-types.ts';
import { BALANCE_SHEET } from '../federal/schedule-l-lines.ts';
import { INCOME_FIELDS, SEPARATE_FIELDS } from '../return-workspace/business-fields.ts';
import { OWNER_FIELDS } from '../return-workspace/owner-fields.ts';
import { escapeHtml } from './brand.ts';
import { FORM_1120S_L_LINES } from './irs-form-lines.ts';
import { FORM_1065_L_LINES } from './irs-form-lines-more.ts';
import { FORM_7203_LINES } from './irs-form-lines-invest.ts';

type AmountField = readonly [name: string, key: string, label: string, form?: string];

function amount(id: string, [name, key, label, form]: AmountField): string {
  const scope = form ? ` data-for-return="${form}"` : '';
  const placeholder = name === 'dep' ? 'Use Form 4562' : '0.00';
  return `<div class="field"${scope}><label for="${id}">${escapeHtml(label)} ($)</label><input id="${id}" data-dollar="${key}" name="${name}" inputmode="decimal" placeholder="${placeholder}" style="text-align:right;font-variant-numeric:tabular-nums" /></div>`;
}

/** Render ordinary operating amounts separately from Schedule K items. */
export function incomeFields(): string {
  const fields = (list: typeof INCOME_FIELDS | typeof SEPARATE_FIELDS) =>
    list.map(([id, key, label, form]) => amount('rw-b-' + id, [id, key, label, form])).join('');
  return [
    '<p class="rw-help">Enter annual amounts in dollars. Use a minus sign for losses.</p><div class="form-grid">',
    fields(INCOME_FIELDS),
    amount('rw-b-aaa', ['aaa', 'beginningAaaCents', 'Beginning AAA', '1120-S']),
    amount('rw-b-aep', ['aep', 'accumulatedEarningsAndProfitsCents', 'Beginning AE&P', '1120-S']),
    '</div><h3>Schedule K · Separately stated items</h3><div class="form-grid">',
    fields(SEPARATE_FIELDS),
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
    OWNER_FIELDS.map(([id, input, key, label, form]) => amount('rw-o-' + id, [input, key, label, form])).join(''),
    '<div class="field" data-for-return="1120-S"><label><input id="rw-o-open" type="checkbox"/> Open account debt (net advances and payments)</label></div></div>',
    '<div data-for-return="1120-S"><p>Enter one formal note or a single open account. Multiple formal notes need separate schedules and cannot be combined here. This workpaper uses the default basis ordering.</p>',
    '<details><summary>Prior suspended losses by Form 7203 line</summary><div class="form-grid">',
    carry.map(([line, label]) => amount('rw-o-carry' + line, ['carry' + line, 'carry' + line, line + ' · ' + label])).join(''),
    '</div></details></div><div id="rw-owner-error" class="rw-error" role="alert">',
  ].join('');
}
