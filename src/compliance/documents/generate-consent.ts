/**
 * IRC section 7216 consent generator (Consent to Disclose / Consent to Use, incl. Cloud BYOK AI disclosure).
 * Mandatory Rev. Proc. 2013-14 section 5.04 language is injected from locked constants and re-verified
 * after rendering. Disclosure and use are never combined in one document (Treas. Reg. section 301.7216-3(c)(1)).
 */
import { fail } from '../../core/errors.ts';
import {
  assertFormat, assertSafeComplianceInput, formatLongDate, isIsoDate, optionalText, requireText, requireYear, validateFirm, MAX_ID_LENGTH, MAX_NAME_LENGTH, MAX_TIMESTAMP_LENGTH } from './input-guards.ts';
import { lockedBlocks, mandatoryPlan, mandatoryVariantFor, offshoreStatementFor, verifyMandatoryBlocks } from './mandatory-blocks.ts';
import { assembleDocument } from './output.ts';
import { escapeMarkdown, escapePlain, renderTemplate, type TemplateValue } from './render-template.ts';
import { CONSENT_DISCLOSE_TEMPLATE, CONSENT_TEMPLATE_VERSION, CONSENT_USE_TEMPLATE } from './templates-engagement.ts';
import { sha256Hex } from './verbatim.ts';
import type { Consent7216Input, GeneratedDocument, MandatoryVariant, OutputFormat } from './types.ts';

/** Default description of information disclosed for cloud AI assistance (masked identifiers by default). */
export const DEFAULT_CLOUD_AI_INFORMATION =
  'Portions of the tax return information you provided to us, or that we generated from it, for the tax year(s) listed above that are needed for the purpose below. Social Security numbers, taxpayer identification numbers, bank account numbers, and dates of birth are masked before disclosure unless you authorize otherwise below.';

/** Default purpose description for cloud BYOK AI assistance. */
export const DEFAULT_CLOUD_AI_PURPOSE =
  'To allow the recipient(s) to process that information through their artificial intelligence services, accessed with our own account credentials, so that we can receive draft summaries, classifications, checklists, or review notes that our preparer reviews before using them in preparing your return.';

const KINDS: ReadonlySet<string> = new Set(['disclose', 'use']);
const TAXPAYER_KINDS: ReadonlySet<string> = new Set(['form1040', 'entity', 'fiduciary', 'exempt']);
const ITEM_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const BLANK_FOR_COMPLETION = /_{3,}|\[(?:blank|insert|fill in)[^\]]*\]/i;

/** A generated consent plus the metadata needed to record it after signing. */
export interface GeneratedConsent extends GeneratedDocument {
  readonly consentId: string;
  readonly mandatoryVariant: MandatoryVariant;
  readonly recipientNames: readonly string[];
  readonly selectionItemIds: readonly string[];
  readonly offshoreStatementIncluded: boolean;
}

type Values = Map<string, TemplateValue>;

function validateEnums(input: Consent7216Input): void {
  const checks: ReadonlyArray<readonly [boolean, string]> = [
    [KINDS.has(input.kind), 'kind must be "disclose" or "use"'],
    [TAXPAYER_KINDS.has(input.taxpayerKind), 'taxpayerKind must be form1040, entity, fiduciary, or exempt'],
    [['paper', 'electronic'].includes(input.medium), 'medium must be paper or electronic'],
  ];
  for (const [ok, msg] of checks) if (!ok) fail('INVALID_INPUT', msg);
  if (input.kind === 'disclose' && input.disclosureContext !== undefined
    && !['other', 'preparation-or-auxiliary'].includes(input.disclosureContext)) {
    fail('INVALID_INPUT', 'disclosureContext must be "other" or "preparation-or-auxiliary"');
  }
  if (input.kind === 'use' && input.disclosureContext === 'preparation-or-auxiliary') {
    fail('INVALID_INPUT', 'A Consent to Use cannot use the preparation-or-auxiliary disclosure variant');
  }
}

function validateConditioning(input: Consent7216Input): void {
  if (input.conditionedOnPreparationServices !== true) return;
  const narrowException = input.kind === 'disclose' && input.disclosureContext === 'preparation-or-auxiliary';
  if (!narrowException) {
    fail('INVALID_INPUT', 'Refusing to generate a consent that conditions tax preparation services on consent (Treas. Reg. section 301.7216-3(a)(1)); only disclosure to another preparer for preparation or auxiliary services may be conditioned (section 301.7216-3(a)(2))');
  }
}

function recipientNames(input: Consent7216Input): string[] {
  if (!Array.isArray(input.recipients)) fail('INVALID_INPUT', 'recipients must be an array');
  const names = input.recipients.map((r, i) => requireText(r, `recipients[${String(i)}]`, MAX_NAME_LENGTH));
  if (input.kind === 'disclose' && names.length === 0) {
    fail('INVALID_INPUT', 'A Consent to Disclose must name the specific recipient or recipients');
  }
  return [...new Set(names)];
}

function taxYearsText(input: Consent7216Input): string {
  if (!Array.isArray(input.taxYears) || input.taxYears.length === 0) fail('INVALID_INPUT', 'taxYears must list at least one year');
  return [...new Set(input.taxYears.map((y) => requireYear(y, 'taxYears[]')))].sort((a, b) => a - b).join(', ');
}

function selectionLines(input: Consent7216Input): { lines: string | undefined; ids: string[] } {
  if (input.selections === undefined) return { lines: undefined, ids: ['primary'] };
  if (!Array.isArray(input.selections) || input.selections.length === 0) fail('INVALID_INPUT', 'selections must be a non-empty array when provided');
  const ids: string[] = [];
  const lines = input.selections.map((raw: unknown, i) => {
    const s = (typeof raw === 'object' && raw !== null ? raw : {}) as { itemId?: unknown; label?: unknown };
    const id = requireText(s.itemId, `selections[${String(i)}].itemId`, MAX_TIMESTAMP_LENGTH);
    if (!ITEM_ID.test(id)) fail('INVALID_INPUT', `selections[${String(i)}].itemId has invalid characters`);
    if (ids.includes(id)) fail('INVALID_INPUT', `Duplicate selection itemId "${id}"`);
    ids.push(id);
    return `[ ] ${requireText(s.label, `selections[${String(i)}].label`, 1000)}`;
  });
  return { lines: lines.join('\n'), ids };
}

function assertNoBlanks(text: string, label: string): void {
  if (BLANK_FOR_COMPLETION.test(text)) {
    fail('INVALID_INPUT', `${label} contains blank spaces meant to be completed later (Rev. Proc. 2013-14 section 5.04(4))`);
  }
}

interface OffshoreDecision { readonly statement: string | undefined; readonly offerUnmasked: boolean }

function decideOffshore(input: Consent7216Input): OffshoreDecision {
  const unmasked = input.includesUnmaskedSsn;
  const attested = input.offshoreSafeguardAttested === true;
  if (input.kind === 'use') return { statement: undefined, offerUnmasked: false };
  if (!input.offshorePossible) return { statement: undefined, offerUnmasked: true };
  if (unmasked && !attested) {
    fail('INVALID_INPUT', 'Refusing: a 1040-series consent cannot authorize disclosure of an unmasked SSN to a preparer outside the United States without the section 301.7216-3(b)(4)(ii) adequate safeguard attestation; mask the SSN or record the attestation');
  }
  return { statement: offshoreStatementFor(unmasked && attested), offerUnmasked: false };
}

function durationSentence(input: Consent7216Input): string {
  if (input.durationEndDate === undefined) {
    return 'No duration is specified on this consent, so your consent is valid for one year from the date of signature.';
  }
  if (!isIsoDate(input.durationEndDate)) fail('INVALID_INPUT', 'durationEndDate must be a valid date in YYYY-MM-DD form');
  return `This consent is valid until ${formatLongDate(input.durationEndDate)}.`;
}

function descriptions(input: Consent7216Input): { info: string; purpose: string } {
  const info = optionalText(input.informationDescription, 'informationDescription')
    ?? (input.cloudAi === true ? DEFAULT_CLOUD_AI_INFORMATION : undefined);
  const purpose = optionalText(input.purposeDescription, 'purposeDescription')
    ?? (input.cloudAi === true ? DEFAULT_CLOUD_AI_PURPOSE : undefined);
  if (info === undefined) fail('INVALID_INPUT', 'informationDescription is required');
  if (purpose === undefined) fail('INVALID_INPUT', 'purposeDescription is required');
  assertNoBlanks(info, 'informationDescription');
  assertNoBlanks(purpose, 'purposeDescription');
  return { info, purpose };
}

function escapeFor(format: OutputFormat): (value: string) => string {
  if (format === 'html') return escapePlain;
  if (format === 'markdown') return escapeMarkdown;
  return escapePlain;
}

function identityValues(input: Consent7216Input, v: Values): void {
  const firm = validateFirm(input.firm);
  v.set('firmName', firm.firmName);
  v.set('taxpayerName', requireText(input.taxpayerName, 'taxpayerName', MAX_NAME_LENGTH));
  const spouse = optionalText(input.spouseName, 'spouseName');
  v.set('spouseName', spouse ?? false);
  if (spouse !== undefined) v.set('spouseName', spouse);
  const nonIndividual = input.taxpayerKind !== 'form1040';
  v.set('nonIndividualSigner', nonIndividual);
  v.set('signerLabel', nonIndividual ? 'authorized signer' : 'taxpayer');
  if (nonIndividual) v.set('authorizedSignerTitle', requireText(input.authorizedSignerTitle, 'authorizedSignerTitle', MAX_ID_LENGTH));
  requireText(input.clientId, 'clientId', MAX_ID_LENGTH);
  requireText(input.purposeCode, 'purposeCode', 100);
  v.set('taxYears', taxYearsText(input));
  v.set('electronic', input.medium === 'electronic');
  v.set('cloudAi', input.cloudAi === true);
}

/** Compute the deterministic consent id from firm, client, purpose, and content inputs. */
function computeConsentId(input: Consent7216Input, recipients: readonly string[]): string {
  const seed = JSON.stringify([input.firm.firmId, input.clientId, input.kind, input.purposeCode, input.taxYears, recipients, input.durationEndDate ?? null]);
  return `C7216-${sha256Hex(seed).slice(0, 12).toUpperCase()}`;
}

interface Prepared { readonly values: Values; readonly variant: MandatoryVariant; readonly offshore: string | undefined; readonly recipients: string[]; readonly ids: string[] }

function prepare(input: Consent7216Input): Prepared {
  validateEnums(input);
  validateConditioning(input);
  const recipients = recipientNames(input);
  const v: Values = new Map();
  identityValues(input, v);
  const consentId = computeConsentId(input, recipients);
  v.set('consentId', consentId);
  v.set('consentTitle', input.kind === 'use' ? 'CONSENT TO USE TAX RETURN INFORMATION' : 'CONSENT TO DISCLOSE TAX RETURN INFORMATION');
  const d = descriptions(input);
  v.set('informationDescription', d.info);
  v.set('purposeDescription', d.purpose);
  v.set('recipientList', recipients.join('; '));
  const sel = selectionLines(input);
  v.set('selections', sel.lines !== undefined);
  if (sel.lines !== undefined) v.set('selectionLines', sel.lines);
  const off = decideOffshore(input);
  v.set('offerUnmaskedSsn', off.offerUnmasked && input.cloudAi === true);
  v.set('entireReturn', input.entireReturn && input.kind === 'disclose');
  v.set('offshoreStatement', off.statement !== undefined);
  v.set('durationSentence', durationSentence(input));
  const variant = mandatoryVariantFor(input.kind, input.disclosureContext);
  return { values: v, variant, offshore: off.statement, recipients, ids: sel.ids };
}

function renderConsent(p: Prepared, kind: Consent7216Input['kind'], escape: (s: string) => string): string {
  const plan = mandatoryPlan(p.variant, p.offshore);
  const template = kind === 'use' ? CONSENT_USE_TEMPLATE : CONSENT_DISCLOSE_TEMPLATE;
  return renderTemplate(template, { values: p.values, blocks: lockedBlocks(plan, p.offshore), escape });
}

/** Generate an IRC section 7216 consent document in the requested format. */
export function generate7216Consent(input: Consent7216Input, format: OutputFormat = 'markdown'): GeneratedConsent {
  assertSafeComplianceInput(input);
  const fmt = assertFormat(format);
  const p = prepare(input);
  const plan = mandatoryPlan(p.variant, p.offshore);
  const markdown = renderConsent(p, input.kind, escapeMarkdown);
  if (!verifyMandatoryBlocks(markdown, plan)) {
    fail('INVALID_INPUT', 'Generated consent failed mandatory Rev. Proc. 2013-14 language verification');
  }
  const rendered = fmt === 'markdown' ? markdown : renderConsent(p, input.kind, escapeFor(fmt));
  const signerLabels = signerLabelsFor(input);
  const base = assembleDocument(rendered, fmt, {
    templateId: input.cloudAi === true ? 'consent-7216-cloud-ai' : `consent-7216-${input.kind}`,
    templateVersion: CONSENT_TEMPLATE_VERSION,
    title: input.kind === 'use' ? 'Consent to Use Tax Return Information' : 'Consent to Disclose Tax Return Information',
    consent: true,
    electronic: input.medium === 'electronic',
    signerLabels,
    mandatoryBlocks: plan.blocks,
    mandatoryVariant: p.variant,
    warnings: consentWarnings(input),
  });
  const canonicalMd = assembleDocument(markdown, 'markdown', {
    templateId: base.templateId, templateVersion: base.templateVersion, title: '', consent: true,
    electronic: false, signerLabels: [], warnings: [],
  });
  return {
    ...base,
    mandatoryVariant: p.variant,
    canonicalText: canonicalMd.canonicalText,
    canonicalTextSha256: canonicalMd.canonicalTextSha256,
    documentId: canonicalMd.documentId,
    consentId: String(p.values.get('consentId') ?? ''),
    recipientNames: p.recipients,
    selectionItemIds: p.ids,
    offshoreStatementIncluded: p.offshore !== undefined,
  };
}

function signerLabelsFor(input: Consent7216Input): string[] {
  if (input.spouseName) return ['Taxpayer', 'Spouse'];
  return [input.taxpayerKind === 'form1040' ? 'Taxpayer' : 'Authorized signer'];
}

function consentWarnings(input: Consent7216Input): string[] {
  const w = ['Draft for CPA/counsel review. Not legal advice.'];
  if (input.spouseName) w.push('Joint return: obtain both spouses\' signatures (conservative practice; CPA REVIEW ITEM).');
  if (input.durationEndDate === undefined) w.push('No duration specified: consent is valid for one year from the date of signature.');
  return w;
}
