/** Local review of consent scope and already signed paper copies, independent of return preparation. */
import { listProviders } from '../compliance/consent/providers.ts';
import { escapeHtml } from './brand.ts';
import { LETTER_FIELDS } from './compliance-client.ts';

function field(key: string, label: string, type = 'text') {
  return '<div class="field"><label for="cmp-' + key + '">' + label + '</label>' +
    '<input type="' + type + '" id="cmp-' + key + '" autocomplete="off" /></div>';
}

function select(key: string, label: string, options: readonly (readonly string[])[]) {
  return '<div class="field"><label for="cmp-' + key + '">' + label + '</label><select id="cmp-' + key + '">' +
    options.map(([id, text]) => '<option value="' + escapeHtml(id ?? '') + '">' + escapeHtml(text ?? '') + '</option>').join('') +
    '</select></div>';
}

function check(key: string, label: string) {
  return '<p><label><input type="checkbox" id="cmp-' + key + '" /> ' + label + '</label></p>';
}

function action(key: string, label: string) {
  const id = key === 'check' ? 'cmpGateBtn' : 'cmp-' + key;
  return '<button type="button" class="btn-accent" id="' + id + '" data-consent-action="' + key + '">' + label + '</button>';
}

function scopeFields() {
  const providers = listProviders().map(p => [p.id, p.locality === 'local' ? 'Assistant on this computer' : p.recipientNames.join(', ')]);
  return [
    '<h2>Client consent · IRC §7216</h2>',
    '<p>Check a proposed disclosure on this computer. No provider is contacted. Enter the firm and client IDs used on the consent record, without tax identification numbers.</p>',
    '<div class="form-grid">',
    field('firm', 'Firm ID'), field('client', 'Client ID'),
    select('year', 'Tax year', [['', 'Choose a year'], ['2024', '2024'], ['2025', '2025'], ['2026', '2026']]),
    select('category', 'Taxpayer', [['form1040', 'Form 1040'], ['entity', 'Business entity'], ['fiduciary', 'Fiduciary'], ['exempt', 'Exempt organization']]),
    select('provider', 'Proposed processing', [['', 'Choose a recipient or processing method'], ['deterministic', 'Calculations on this computer'],
      ...providers, ['named-recipient', 'Other named recipient']]),
    '<div id="cmp-downstream-area" hidden>', field('downstream', 'Downstream recipient’s legal name'), '</div>',
    '<div id="cmp-recipient-area" hidden>', field('recipient', 'Recipient’s legal name'),
    select('location', 'Access outside the United States', [['', 'Choose'], ['possible', 'Possible'], ['domestic', 'US only']]), '</div>',
    field('purposeCode', 'Purpose ID · use the same ID on repeat checks'),
    field('purpose', 'Specific purpose'), field('information', 'Information covered · describe categories only'),
    '</div><p>Use masked information only. For a cloud service, a blank purpose ID, purpose and information use the standard cloud assistance scope shown in the preview.</p>',
    action('check', 'Check client consent'), ' ', action('records', 'Show saved records'), ' ',
    '<button id="cmp-clear" type="button">Clear client</button>',
    '<div id="cmp-out" role="status" aria-live="polite" style="margin-top:12px;white-space:pre-wrap"></div>',
    '<div id="cmp-history"></div>',
  ].join('');
}

function consentFields() {
  return [
    '<h3>Prepare a separate paper copy</h3><div class="form-grid">',
    field('firmName', 'Firm name'), field('email', 'Firm email for the document', 'email'),
    field('taxpayer', 'Taxpayer or entity name'),
    '<div id="cmp-joint-area">', check('joint', 'Joint return'), '<div id="cmp-spouse-area" hidden>', field('spouse', 'Spouse name'), '</div></div>',
    '<div id="cmp-entity-area" hidden>', field('title', 'Authorized signer’s title'), '</div>',
    field('expires', 'Optional end date', 'date'),
    '</div><p>For a use consent or a named recipient, enter the purpose ID, specific purpose and information above. A use consent cannot authorize a disclosure.</p>',
    action('disclose', 'Preview disclosure'), ' ', action('use', 'Preview use'),
  ].join('');
}

function evidenceFields() {
  return [
    '<div id="cmp-evidence" hidden><h3>Record an existing paper consent</h3>',
    '<p>Use the signed original. This records evidence only. Keep the signed paper with the client file.</p>',
    '<div class="form-grid">', field('signer', 'Name on signed copy'), field('signedDate', 'Date signed', 'date'), '</div>',
    check('affirmed', 'I verified the handwritten signature and the affirmative selection on this exact copy.'),
    '<div id="cmp-second" hidden><div class="form-grid">',
    field('secondSigner', 'Spouse name on signed copy'), field('secondDate', 'Spouse date signed', 'date'), '</div>',
    check('secondAffirmed', 'I verified the spouse’s handwritten signature and affirmative selection.'), '</div>',
    check('copyProvided', 'The taxpayer received a copy at signing.'),
    action('record', 'Record signed paper consent'), '</div>',
  ].join('');
}

function relatedDocuments() {
  const yesNo = [['', 'Choose'], ['yes', 'Yes'], ['no', 'No']];
  return [
    '<details style="margin-top:18px"><summary>Separate engagement letter and GLBA privacy notice</summary>',
    '<p>Use the firm, client and year above. These are independent drafts. Neither grants consent.</p>',
    '<div class="form-grid">',
    select('cloudUse', 'Does the engagement involve third-party cloud AI?', yesNo),
    select('sharing', 'Does the firm share beyond the privacy rule exceptions?', yesNo),
    select('noticeType', 'Notice type', [['initial', 'Initial'], ['annual', 'Annual']]),
    '</div>', action('glba', 'Preview privacy notice'),
    '<h3>Tax preparation engagement</h3><div class="form-grid">',
    ...LETTER_FIELDS.map(([key, label, type]) => field(key, label, type)),
    '</div><div id="cmp-business-letter" hidden><div class="form-grid">',
    field('entityType', 'Entity type'), field('authorized', 'Authorized representative'),
    select('entityForm', 'Business return', [['', 'Choose'], ['1065', 'Form 1065'], ['1120S', 'Form 1120-S'], ['1120', 'Form 1120']]),
    '</div></div>', action('engagement', 'Preview engagement letter'), '</details>',
  ].join('');
}

/** The review controls are deliberately separate from the software license and onboarding. */
export const COMPLIANCE_PANEL_HTML = [
  '<section id="panel-compliance" class="hidden"><div id="compliance-card" class="card">',
  scopeFields(), consentFields(), relatedDocuments(),
  '<div id="cmp-preview" hidden><p id="cmp-review-note"></p>',
  '<pre id="cmp-document" tabindex="0" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:55vh;overflow:auto;font:inherit;line-height:1.55;background:white;color:#141414;padding:20px"></pre>',
  '<button id="cmp-save" type="button">Save local copy</button>', evidenceFields(), '</div>',
  '<p id="cmp-action-status" role="status" aria-live="polite"></p>',
  '</div></section>',
].join('');
