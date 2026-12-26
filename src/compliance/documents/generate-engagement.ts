/**
 * CPA engagement letter generator: individual Form 1040, business/entity, and bookkeeping/CAS + payroll.
 * Engagement letters never carry section 7216 consent language or consent signature lines (FM-C2).
 */
import { fail } from '../../core/errors.ts';
import {
  assertFormat, assertSafeComplianceInput, optionalText, requireBoundedInt, requireIsoDate, requireText, requireYear, validateFirm, MAX_ID_LENGTH, MAX_NAME_LENGTH } from './input-guards.ts';
import { assembleDocument } from './output.ts';
import { escapeMarkdown, escapePlain, renderTemplate, type TemplateValue } from './render-template.ts';
import {
  ENGAGEMENT_1040_TEMPLATE, ENGAGEMENT_CAS_PAYROLL_TEMPLATE, ENGAGEMENT_ENTITY_TEMPLATE, ENGAGEMENT_TEMPLATE_VERSION,
} from './templates-engagement.ts';
import type { EngagementKind, EngagementLetterInput, GeneratedDocument, OutputFormat } from './types.ts';

const TEMPLATES: ReadonlyMap<EngagementKind, string> = new Map<EngagementKind, string>([
  ['individual-1040', ENGAGEMENT_1040_TEMPLATE],
  ['business-entity', ENGAGEMENT_ENTITY_TEMPLATE],
  ['cas-payroll', ENGAGEMENT_CAS_PAYROLL_TEMPLATE],
]);

const NO_BLOCKS: ReadonlyMap<string, string> = new Map();

/** Phrases that would turn an engagement letter into a bundled section 7216 consent. */
const CONSENT_SIGNATURE_MARKERS = [
  'Signature of taxpayer',
  'CONSENT TO DISCLOSE TAX RETURN INFORMATION',
  'CONSENT TO USE TAX RETURN INFORMATION',
  'Federal law requires this consent form be provided to you',
];

const ESTIMATED_SENTENCE = 'These amounts are **estimates calculated from token counts and published provider prices unless the provider reports the actual charge**.';
const PROVIDER_REPORTED_SENTENCE = 'These amounts are **reported by the provider**, but should still be reviewed against the provider statement.';

type Values = Map<string, TemplateValue>;

function put(values: Values, key: string, value: string | undefined): void {
  if (value !== undefined) values.set(key, value);
}

function flag(value: unknown): boolean {
  return value === true;
}

function commonValues(input: EngagementLetterInput): Values {
  const v: Values = new Map();
  const firm = validateFirm(input.firm);
  v.set('firmName', firm.firmName);
  v.set('hasFirmAddress', typeof firm.firmAddress === 'string' && firm.firmAddress.trim().length > 0);
  put(v, 'firmAddress', optionalText(firm.firmAddress, 'firm.firmAddress'));
  v.set('engagementDate', requireIsoDate(input.engagementDate, 'engagementDate'));
  v.set('signerName', requireText(input.signerName, 'signerName', MAX_NAME_LENGTH));
  v.set('signerTitle', requireText(input.signerTitle, 'signerTitle', MAX_NAME_LENGTH));
  v.set('taxYear', requireYear(input.taxYear, 'taxYear'));
  v.set('taxYearPlusOne', input.taxYear + 1);
  v.set('feeStructure', requireText(input.feeStructure, 'feeStructure'));
  v.set('paymentTerms', requireText(input.paymentTerms, 'paymentTerms'));
  v.set('retentionYears', requireBoundedInt(input.retentionYears, 'retentionYears', 1, 100));
  v.set('portalName', requireText(input.portalName, 'portalName', MAX_NAME_LENGTH));
  const retainer = optionalText(input.retainerAmount, 'retainerAmount');
  v.set('retainerAmount', retainer ?? false);
  put(v, 'retainerAmount', retainer);
  const addr = optionalText(input.client.clientAddress, 'client.clientAddress');
  v.set('hasClientAddress', addr !== undefined);
  put(v, 'clientAddress', addr);
  v.set('cloudAiEnabled', flag(input.cloudAiEnabled));
  addScopeFlags(v, input);
  addCostValues(v, input);
  return v;
}

function addScopeFlags(v: Values, input: EngagementLetterInput): void {
  const s = input.scope ?? {};
  v.set('includeFbar', flag(s.includeFbar));
  v.set('includeBoi', flag(s.includeBoi));
  v.set('includeEstimates', flag(s.includeEstimates));
  v.set('includeRepresentation', flag(s.includeRepresentation));
  const forms = new Set<string>(s.forms ?? []);
  v.set('scheduleC', forms.has('scheduleC'));
  v.set('form1120', forms.has('1120'));
  v.set('form1120S', forms.has('1120S'));
  v.set('form1065', forms.has('1065'));
}

function addCostValues(v: Values, input: EngagementLetterInput): void {
  const c = input.apiCostPassthrough;
  const enabled = c !== undefined && c.enabled;
  v.set('apiCostPassthrough', enabled);
  if (!enabled) return;
  if (c.basis !== 'estimated' && (c.basis as string) !== 'provider-reported') {
    fail('INVALID_INPUT', 'apiCostPassthrough.basis must be "estimated" or "provider-reported"');
  }
  v.set('apiCostEstimate', requireText(c.estimate, 'apiCostPassthrough.estimate', MAX_NAME_LENGTH));
  v.set('costBasisSentence', c.basis === 'estimated' ? ESTIMATED_SENTENCE : PROVIDER_REPORTED_SENTENCE);
}

function stateReturnsText(input: EngagementLetterInput): string {
  if (!Array.isArray(input.stateReturns)) fail('INVALID_INPUT', 'stateReturns must be an array');
  if (input.stateReturns.length === 0) return 'None';
  return input.stateReturns.map((s, i) => requireText(s, `stateReturns[${String(i)}]`, MAX_ID_LENGTH)).join('; ');
}

function individualValues(input: EngagementLetterInput, v: Values): void {
  v.set('clientName', requireText(input.client.clientName, 'client.clientName', MAX_NAME_LENGTH));
  const spouse = optionalText(input.client.spouseName, 'client.spouseName');
  v.set('spouseName', spouse ?? false);
  put(v, 'spouseName', spouse);
  const variant = optionalText(input.formVariant, 'formVariant');
  v.set('formVariant', variant ?? false);
  put(v, 'formVariant', variant);
  v.set('stateReturns', stateReturnsText(input));
  v.set('documentDueDate', requireIsoDate(input.documentDueDate, 'documentDueDate'));
}

function entityValues(input: EngagementLetterInput, v: Values): void {
  v.set('entityName', requireText(input.client.entityName, 'client.entityName', MAX_NAME_LENGTH));
  v.set('entityType', requireText(input.client.entityType, 'client.entityType', MAX_ID_LENGTH));
  v.set('authorizedSignerName', requireText(input.client.authorizedSignerName, 'client.authorizedSignerName', MAX_NAME_LENGTH));
  v.set('authorizedSignerTitle', requireText(input.client.authorizedSignerTitle, 'client.authorizedSignerTitle', MAX_ID_LENGTH));
  if (v.get('scheduleC') === true) v.set('clientName', requireText(input.client.clientName, 'client.clientName', MAX_NAME_LENGTH));
  const forms = input.scope?.forms ?? [];
  if (forms.length === 0) fail('INVALID_INPUT', 'business-entity engagement requires at least one form in scope.forms');
  v.set('stateReturns', stateReturnsText(input));
  v.set('documentDueDate', requireIsoDate(input.documentDueDate, 'documentDueDate'));
}

function casValues(input: EngagementLetterInput, v: Values): void {
  v.set('clientName', requireText(input.client.clientName, 'client.clientName', MAX_NAME_LENGTH));
  const bookkeeping = flag(input.scope?.bookkeeping);
  const payroll = flag(input.scope?.payroll);
  if (!bookkeeping && !payroll) fail('INVALID_INPUT', 'cas-payroll engagement requires scope.bookkeeping and/or scope.payroll');
  v.set('bookkeeping', bookkeeping);
  v.set('payroll', payroll);
  if (bookkeeping) v.set('bookkeepingScope', requireText(input.bookkeepingScope, 'bookkeepingScope'));
  if (payroll) v.set('payrollScope', requireText(input.payrollScope, 'payrollScope'));
  v.set('periodDescription', requireText(input.periodDescription, 'periodDescription', MAX_NAME_LENGTH));
  const third = optionalText(input.thirdPartyUse, 'thirdPartyUse');
  v.set('thirdPartyUse', third ?? false);
  put(v, 'thirdPartyUse', third);
}

function escapeFor(format: OutputFormat): (value: string) => string {
  if (format === 'html') return escapePlain;
  if (format === 'markdown') return escapeMarkdown;
  return escapePlain;
}

/** Verify the letter carries no section 7216 consent signature block (FM-C2). */
export function assertNoConsentSignatureLines(markdown: string): void {
  for (const marker of CONSENT_SIGNATURE_MARKERS) {
    if (markdown.includes(marker)) {
      fail('INVALID_INPUT', `Engagement letter must not contain section 7216 consent content: "${marker}"`);
    }
  }
}

/** Generate a CPA engagement letter in the requested format. */
export function generateEngagementLetter(input: EngagementLetterInput, format: OutputFormat = 'markdown'): GeneratedDocument {
  assertSafeComplianceInput(input);
  const fmt = assertFormat(format);
  const template = TEMPLATES.get(input.kind);
  if (template === undefined) fail('INVALID_INPUT', 'kind must be individual-1040, business-entity, or cas-payroll');
  if (typeof (input.client as unknown) !== 'object' || (input.client as unknown) === null) fail('INVALID_INPUT', 'client is required');
  requireText(input.client.clientId, 'client.clientId', MAX_ID_LENGTH);
  const v = commonValues(input);
  if (input.kind === 'individual-1040') individualValues(input, v);
  else if (input.kind === 'business-entity') entityValues(input, v);
  else casValues(input, v);
  const markdown = renderTemplate(template, { values: v, blocks: NO_BLOCKS, escape: escapeMarkdown });
  assertNoConsentSignatureLines(markdown);
  const rendered = fmt === 'markdown' ? markdown : renderTemplate(template, { values: v, blocks: NO_BLOCKS, escape: escapeFor(fmt) });
  const meta = {
    templateId: `engagement-${input.kind}`,
    templateVersion: ENGAGEMENT_TEMPLATE_VERSION,
    title: 'Engagement Letter',
    consent: false,
    electronic: false,
    signerLabels: [],
    warnings: ['Draft for review by the firm\'s counsel or malpractice carrier before adoption. Not legal advice.'],
  };
  const base = assembleDocument(rendered, fmt, meta);
  const md = assembleDocument(markdown, 'markdown', meta);
  return { ...base, canonicalText: md.canonicalText, canonicalTextSha256: md.canonicalTextSha256, documentId: md.documentId };
}
