/** Editor for a single stable engagement. Untrusted values appear only as escaped text and attributes. */
import { formatCentsAsDollars } from '../core/dollars-parse.ts';
import { formatUsd } from '../core/money.ts';
import { DEADLINE_RETURN_TYPES, STAGE_TRANSITIONS, statutoryDeadline, type DeadlineEngagement, type ExtensionDraft } from '../deadlines/index.ts';
import { escapeHtml as esc } from './brand.ts';
import { formName, stageName } from './deadline-panel.ts';

type Row = DeadlineEngagement;
type Choice = readonly [string, string];

function button(action: string, label: string, confirm = '') {
  const question = confirm ? ` data-confirm="${esc(confirm)}"` : '';
  return `<button type="button" data-dl="${action}"${question}>${label}</button>`;
}

function input(key: string, label: string, value = '', type = 'text') {
  const options = type === 'money' ? 'inputmode="decimal" maxlength="64"' : `type="${type}" maxlength="200"`;
  return `<label class="field">${label}<input name="${key}" autocomplete="off" ${options} value="${esc(value)}" /></label>`;
}

function select(key: string, label: string, choices: readonly Choice[], current = '') {
  const options = choices.map(([value, text]) => {
    return `<option value="${esc(value)}"${current === value ? ' selected' : ''}>${esc(text)}</option>`;
  });
  const empty = current ? '' : '<option value="">Choose…</option>';
  return `<label class="field">${label}<select name="${key}">${empty}${options.join('')}</select></label>`;
}

function assigned(id?: string) {
  return id === 'unassigned' ? '' : id;
}

function team(row?: Row) {
  return [
    input('clientName', 'Client name', row?.clientName),
    input('signingPartnerId', 'Signing partner', assigned(row?.signingPartnerId)),
    input('preparerId', 'Preparer', assigned(row?.preparerId)),
    input('reviewerId', 'Reviewer', assigned(row?.reviewerId)),
  ].join('');
}

function heading(text: string) {
  return `<h2>${esc(text)} ${button('close', 'Close')}</h2>`;
}

/** No client, filer, staff name, year, documents or money is preselected. */
export function newDeadlineEditor(): string {
  return [
    heading('New engagement'), '<div data-entry><div class="form-grid">',
    input('clientId', 'Client ID'), input('engagementId', 'Engagement ID (optional)'),
    input('taxYear', 'Calendar tax year (YYYY)'),
    select('returnType', 'Return', DEADLINE_RETURN_TYPES.map(type => [type, formName(type)])),
    team(), '</div>',
    '<label class="field">Requested documents · one per line<textarea rows="3" name="requestedDocuments"></textarea></label>',
    '<p class="mono">The client ID, tax year and return type identify one engagement. Leave the engagement ID blank to generate one.</p>',
    button('create', 'Create engagement'), '</div>',
  ].join('');
}

function documents(row: Row) {
  const statuses: Choice[] = [['missing', 'Missing'], ['received', 'Received'], ['waived', 'Waived']];
  const checklist = row.checklist.map(item => [
    `<div class="item item-head" data-entry data-item="${esc(item.itemId)}"><strong>${esc(item.label)}</strong>`,
    select('status', 'Document status', statuses, item.status),
    button('status', 'Save status'), button('remove-document', 'Remove', 'Remove this document request? The history will retain its last status.'), '</div>',
  ].join('')).join('');
  return [
    `<h3>Document checklist</h3>${checklist || '<p>No documents requested.</p>'}`,
    '<div class="item-head" data-entry>', input('label', 'Additional document'), button('add-document', 'Add to checklist'), '</div>',
    '<p class="mono">Missing documents block review. Reopening a missing item returns a review or ready entry to the missing documents stage.</p>',
  ].join('');
}

function stage(row: Row) {
  const next = (STAGE_TRANSITIONS.get(row.stage) ?? []).filter(key => key !== 'extended' && key !== 'filed');
  const choices = next.map(key => [key, stageName(key)] as const);
  const filed = row.stage === 'ready_to_efile' ? recordForm('record-return', 'return') : '';
  return [
    '<h3>Workflow</h3><div class="item-head" data-entry>',
    select('stage', 'Next stage', choices), button('stage', 'Update stage'), '</div>',
    '<p class="mono">Local tracking only. Verify authorization separately. No filing or delivery occurs here.</p>', filed,
  ].join('');
}

function recordForm(action: string, kind: string) {
  return [
    `<div data-entry class="item"><strong>Historical ${kind} record</strong>`,
    input('filedOn', 'Actual filing date', '', 'date'),
    `<p><label><input type="checkbox" name="confirmed" /> I checked the filing record. This ${kind} was already filed separately.</label></p>`,
    button(action, 'Record existing ' + kind), '</div>',
  ].join('');
}

function reversal(action: string, text: string) {
  return [
    '<div class="item" data-entry>', input('reason', 'Reason for correction'),
    button(action, text, 'Correct a mistaken status entry? This does not withdraw a filing.'), '</div>',
  ].join('');
}

function money(name: string, label: string, cents?: number) {
  return input(name, label + ' ($)', cents === undefined ? '' : formatCentsAsDollars(cents), 'money');
}

function stateFields(row: Row) {
  if (row.returnType !== '1040') return '';
  const state = row.extensionDraft?.drafts[1];
  return [
    `<label><input name="includeLouisiana" type="checkbox"${state ? ' checked' : ''} /> Separate Louisiana worksheet</label>`,
    `<div data-state-fields${state ? '' : ' hidden'}><div class="form-grid">`,
    select('louisianaReturnType', 'Louisiana return', [['IT-540', 'IT-540'], ['IT-540B', 'IT-540B']], state?.returnType),
    money('louisianaEstimatedTaxLiabilityDollars', 'State estimated tax', state?.estimatedTaxLiabilityCents),
    money('louisianaPaymentsToDateDollars', 'State payments', state?.paymentsToDateCents),
    '</div><p>Separate estimate only. It does not change the tracked return date.</p></div>',
  ].join('');
}

/** Show the submitted tax and payment amounts alongside both outcomes, including an explicit zero. */
export function draftSummary(draft: ExtensionDraft, saved: boolean) {
  return draft.drafts.map(d => [
    `<div class="item"><div class="item-head"><strong>Form ${esc(d.form)} · ${formName(d.returnType)} · ${d.taxYear}</strong>`,
    `<span class="pill pill-gold">${saved ? 'Saved draft' : 'Preview · unsaved'}</span></div>`,
    `<p>Original ${d.originalDueDate} · Payment ${d.paymentDueDate} · Extended ${d.extendedDueDate}</p>`,
    `<p>Estimated tax ${formatUsd(d.estimatedTaxLiabilityCents)} · Payments ${formatUsd(d.paymentsToDateCents)}</p>`,
    `<strong>Balance due ${formatUsd(d.balanceDueWithExtensionCents)} · Overpayment ${formatUsd(d.overpaymentCents)}</strong>`,
    '</div>',
  ].join('')).join('');
}

function draftForm(row: Row) {
  const main = row.extensionDraft?.drafts[0];
  const discard = main ? button('discard-draft', 'Discard draft', 'Discard this local draft? This leaves any historical extension record intact.') : '';
  return [
    '<div class="item" data-entry><div class="form-grid">',
    money('estimatedTaxLiabilityDollars', 'Estimated tax liability', main?.estimatedTaxLiabilityCents),
    money('paymentsToDateDollars', 'Payments to date', main?.paymentsToDateCents),
    '</div>', stateFields(row), '<p>Enter 0 for a confirmed zero. Saving a draft leaves the deadline unchanged.</p>',
    button('preview', 'Preview'), ' ', button('save-draft', main ? 'Update draft' : 'Save draft'), ' ', discard,
    '<div id="dl-preview" role="status"></div></div>',
  ].join('');
}

function extension(row: Row) {
  const dates = statutoryDeadline(row.returnType, row.taxYear);
  const due = row.extensionFiled ? dates.extendedDueDate : dates.originalDueDate;
  const draft = row.extensionDraft ? draftSummary(row.extensionDraft, true) : '<p>No saved extension draft.</p>';
  const record = row.extensionFiled
    ? reversal('undo-extension', 'Correct extension status') : recordForm('record-extension', 'extension');
  const filed = row.extensionRecordedOn ? ' on ' + row.extensionRecordedOn : '';
  return [
    `<h3>Form ${dates.extensionForm} · ${formName(row.returnType)} · ${row.taxYear}</h3>`,
    `<p>Original ${dates.originalDueDate} · Payment ${dates.originalDueDate} · Extended ${dates.extendedDueDate}</p>`,
    `<p><strong>Tracked deadline ${due}</strong> · ${row.extensionFiled ? 'Extension recorded' + filed : 'No extension recorded'}</p>`,
    '<p>Planning worksheet for a calendar-year return. Verify dates independently, especially for trusts and state returns. No form or payment is sent.</p>',
    draft, row.stage === 'filed' ? '' : draftForm(row) + record,
  ].join('');
}

function history(row: Row) {
  const entries = [...(row.history ?? [])].reverse().map(event =>
    `<div class="item"><div class="mono">${esc(event.at)} · ${esc(event.event)}</div>${esc(event.detail)}</div>`);
  return '<h3>Saved activity</h3>' + (entries.join('') || '<p>No recorded edits on this older entry.</p>');
}

function scope(row: Row) {
  return `data-engagement="${esc(row.engagementId)}" data-client-id="${esc(row.clientId)}" data-return="${esc(row.returnType)}" data-year="${row.taxYear}" data-revision="${row.history?.length ?? 0}"`;
}

/** An archived entry may be restored under its original key. It is excluded from every active queue. */
export function archivedEntries(rows: readonly Row[]) {
  const archived = rows.filter(row => row.archived).map(row =>
    `<div class="item item-head" ${scope(row)}>${esc(row.clientName)} · ${esc(row.clientId)} · ${row.taxYear} · ${formName(row.returnType)} ${button('restore', 'Restore')}</div>`);
  return heading('Archived engagements') + (archived.join('') || '<p>No archived engagements.</p>');
}

function teamEditor(row: Row) {
  return [
    '<h3>Client and team</h3><div data-entry><div class="form-grid">', team(row), '</div>',
    button('details', 'Save client and team'), '</div>',
    '<p>Archive and create a new engagement to correct the client ID, return type or tax year.</p>',
  ].join('');
}

/** Render from one validated row, never from submitted names or client-side draft totals. */
export function deadlineEditor(row: Row) {
  const scopeLabel = [row.clientName, formName(row.returnType), String(row.taxYear), stageName(row.stage)].join(' · ');
  const filed = row.stage === 'filed';
  return [
    heading(scopeLabel), `<div ${scope(row)}>`,
    `<p class="mono">Client ID ${esc(row.clientId)} · Engagement ${esc(row.engagementId)}</p>`,
    '<div class="actions">', button('manage', 'Workflow'), button('extension', 'Extension'), button('team', 'Team and history'), '</div>',
    '<div data-section="manage">', filed ? reversal('reopen', 'Correct return status') : stage(row) + documents(row), '</div>',
    '<div data-section="extension" hidden>', extension(row), '</div>',
    '<div data-section="team" hidden>', filed ? '' : teamEditor(row),
    button('archive', 'Archive engagement', 'Archive this engagement and remove it from the active queues? You can restore it later.'),
    history(row), '</div></div>',
  ].join('');
}
