import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canonicalizeText, hasHiddenCharacters } from '../src/compliance/documents/canonical.ts';
import { generate7216Consent } from '../src/compliance/documents/generate-consent.ts';
import { generateEngagementLetter } from '../src/compliance/documents/generate-engagement.ts';
import { FULL_NOTICE_REQUIRED, generateGlbaPrivacyNotice } from '../src/compliance/documents/generate-glba.ts';
import { mandatoryPlan, verifyMandatoryBlocks } from '../src/compliance/documents/mandatory-blocks.ts';
import { renderTemplate, escapeHtml, escapeMarkdown, escapePlain } from '../src/compliance/documents/render-template.ts';
import {
  DISCLOSE_OTHER_P1, MANDATORY_STATEMENTS, MANDATORY_STATEMENT_SHA256, OFFSHORE_UNMASKED_SSN, TIGTA_STATEMENT,
  USE_P1, sha256Hex, verifyMandatoryStatementPins,
} from '../src/compliance/documents/verbatim.ts';
import type { Consent7216Input, EngagementLetterInput, FirmProfile } from '../src/compliance/documents/types.ts';

export const firm: FirmProfile = {
  firmId: 'f1', firmName: 'Castille & Co CPAs', firmAddress: '100 Ryan St, Lake Charles, LA', firmEmail: 'office@example.com',
  firmPhone: '337-555-0100', sharesBeyondExceptions: false,
};

export function engagement(overrides: Partial<EngagementLetterInput> = {}): EngagementLetterInput {
  return {
    kind: 'individual-1040', firm, client: { clientId: 'c1', clientName: 'Jane Doe', spouseName: 'John Doe', clientAddress: '5 Oak St' },
    signerName: 'A. CPA', signerTitle: 'CPA', engagementDate: '2026-12-25', taxYear: 2026, stateReturns: ['Louisiana Form IT-540'],
    feeStructure: 'our standard hourly rates', paymentTerms: 'Payment is due on receipt.', documentDueDate: '2027-03-01',
    retentionYears: 7, portalName: 'the secure portal', cloudAiEnabled: true, ...overrides,
  };
}

export function consent(overrides: Partial<Consent7216Input> = {}): Consent7216Input {
  return {
    kind: 'disclose', disclosureContext: 'other', taxpayerKind: 'form1040', firm, clientId: 'c1', taxpayerName: 'Jane Doe',
    taxYears: [2026], recipients: ['OpenAI, L.L.C.'], purposeCode: 'cloud-ai-assist', entireReturn: false,
    includesUnmaskedSsn: false, offshorePossible: true, medium: 'paper', cloudAi: true, ...overrides,
  };
}

function pdfText(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('latin1');
}

describe('verbatim mandatory statements', () => {
  it('pins match SHA-256 of locked statements', () => {
    assert.equal(verifyMandatoryStatementPins(), true);
    for (const [name, text] of MANDATORY_STATEMENTS) assert.equal(sha256Hex(text), MANDATORY_STATEMENT_SHA256.get(name));
    assert.equal(MANDATORY_STATEMENTS.size, 9);
    assert.ok(OFFSHORE_UNMASKED_SSN.includes('\u201cSSN\u201d'));
  });

  it('canonicalization normalizes whitespace but preserves punctuation and quotes', () => {
    assert.equal(canonicalizeText('a  b\t c  \r\nd  '), 'a b c\nd');
    assert.equal(canonicalizeText('\u201cSSN\u201d'), '\u201cSSN\u201d');
    assert.equal(hasHiddenCharacters('abc'), false);
    assert.equal(hasHiddenCharacters('a\u200bb'), true);
    assert.equal(hasHiddenCharacters('a\u202eb'), true);
    assert.equal(hasHiddenCharacters('a\u0001b'), true);
    assert.equal(hasHiddenCharacters('a\tb\nc\rd'), false);
  });
});

describe('template renderer', () => {
  const blocks = new Map([['B', 'BLOCK']]);
  it('renders placeholders, conditionals, else, unless, and blocks', () => {
    const ctx = { values: new Map<string, string | boolean>([['x', 'X'], ['on', true], ['off', false]]), blocks, escape: escapePlain };
    assert.equal(renderTemplate('{{x}}|{{#if on}}Y{{else}}N{{/if}}|{{#if off}}Y{{else}}N{{/if}}|{{#unless off}}U{{/unless}}|{{>B}}', ctx), 'X|Y|N|U|BLOCK');
  });
  it('fails on missing, blank, unknown blocks and malformed tags', () => {
    const ctx = { values: new Map<string, string | boolean>([['blank', ' '], ['b', true]]), blocks, escape: escapePlain };
    assert.throws(() => renderTemplate('{{missing}}', ctx), /Missing required/);
    assert.throws(() => renderTemplate('{{blank}}', ctx), /blank/);
    assert.throws(() => renderTemplate('{{#if missing}}x{{/if}}', ctx), /Missing template flag/);
    assert.throws(() => renderTemplate('{{>NOPE}}', ctx), /Unknown mandatory block/);
    assert.throws(() => renderTemplate('{{>bad-name}}', ctx), /Invalid block token/);
    assert.throws(() => renderTemplate('{{bad-name}}', ctx), /Invalid placeholder/);
    assert.throws(() => renderTemplate('{{#if b}}x', ctx), /Unclosed/);
    assert.throws(() => renderTemplate('x{{/if}}', ctx), /Unexpected/);
    assert.throws(() => renderTemplate('{{#if b}}{{else}}{{/unless}}', ctx), /Missing/);
    assert.throws(() => renderTemplate('{{#unless b}}{{else}}x{{/unless}}', ctx), /else/);
    assert.throws(() => renderTemplate('{{#if }}x{{/if}}', ctx), /Invalid placeholder/);
    assert.throws(() => renderTemplate('a {{ b', ctx), /unbalanced/);
    assert.throws(() => renderTemplate('{{#if b}}'.repeat(10) + '{{/if}}'.repeat(10), ctx), /nesting too deep/);
    const flagCtx = { values: new Map<string, string | boolean>([['b', true]]), blocks, escape: escapePlain };
    assert.throws(() => renderTemplate('{{b}}', flagCtx), /flag, not a value/);
  });
  it('escapes values per format and rejects hidden characters', () => {
    assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
    assert.equal(escapeMarkdown('*bold* [x] <b>\nnext'), '\\*bold\\* \\[x\\] \\<b\\> next');
    assert.equal(escapePlain('a\n b'), 'a b');
    const ctx = { values: new Map<string, string | boolean>([['x', 'a\u200bb']]), blocks, escape: escapePlain };
    assert.throws(() => renderTemplate('{{x}}', ctx), /invisible/);
  });
});

describe('engagement letters', () => {
  it('individual 1040 letter includes SSTS 1.3/1.4, Circular 230, 8879, and no consent signature lines', () => {
    const doc = generateEngagementLetter(engagement(), 'markdown');
    const t = doc.canonicalText;
    for (const s of ['SSTS section 1.4', 'SSTS 1.3, Data Protection', 'Circular 230', 'Form 8879', 'Jane Doe and John Doe', 'separate consent form']) assert.ok(t.includes(s), s);
    assert.ok(!t.includes('Signature of taxpayer'));
    assert.ok(!t.includes(DISCLOSE_OTHER_P1));
    assert.ok(t.includes('Consent to Disclose Tax Return Information (Cloud AI), provided separately'));
    assert.equal(doc.templateId, 'engagement-individual-1040');
  });
  it('optional scope defaults to excluded and appears when elected', () => {
    const off = generateEngagementLetter(engagement(), 'text').content as string;
    assert.ok(off.includes('Beneficial ownership information (BOI) reporting.'));
    const on = generateEngagementLetter(engagement({ scope: { includeBoi: true, includeFbar: true, includeEstimates: true, includeRepresentation: true }, formVariant: '1040-SR', retainerAmount: '$500' }), 'text').content as string;
    assert.ok(on.includes('which you have asked us to include'));
    assert.ok(on.includes('2027 estimated tax vouchers'));
    assert.ok(on.includes('1040 or 1040-SR'));
    assert.ok(on.includes('retainer of $500'));
    const local = generateEngagementLetter(engagement({ cloudAiEnabled: false }), 'text').content as string;
    assert.ok(local.includes('run locally'));
  });
  it('business entity letter covers selected forms', () => {
    const doc = generateEngagementLetter(engagement({
      kind: 'business-entity',
      client: { clientId: 'e1', clientName: 'Owner Name', entityName: 'Pelican LLC', entityType: 'LLC', authorizedSignerName: 'Pat Owner', authorizedSignerTitle: 'Member' },
      scope: { forms: ['1065', '1120S', '1120', 'scheduleC'] },
    }), 'markdown');
    for (const s of ['Form 1065', 'Form 1120-S', 'Form 1120)', 'Schedule C', '8879-CORP', 'Accepted for Pelican LLC']) assert.ok(doc.canonicalText.includes(s), s);
    assert.throws(() => generateEngagementLetter(engagement({ kind: 'business-entity', client: { clientId: 'e', clientName: 'x', entityName: 'E', entityType: 'LLC', authorizedSignerName: 'A', authorizedSignerTitle: 'M' } }), 'text'), /at least one form/);
  });
  it('CAS + payroll letter discloses estimated pass-through costs as estimates (FM-C7)', () => {
    const doc = generateEngagementLetter(engagement({
      kind: 'cas-payroll', client: { clientId: 'c2', clientName: 'Pelican LLC' }, periodDescription: '2026', bookkeepingScope: 'monthly books',
      payrollScope: 'payroll', scope: { bookkeeping: true, payroll: true }, thirdPartyUse: 'lender review',
      apiCostPassthrough: { enabled: true, estimate: '$40/month', basis: 'estimated' },
    }), 'text');
    const t = doc.content as string;
    assert.ok(t.includes('Bookkeeping / client accounting services and payroll services for 2026'));
    assert.ok(t.includes('estimates calculated from token counts'));
    assert.ok(t.includes('not verified provider invoices'));
    assert.ok(t.includes('lender review'));
    const reported = generateEngagementLetter(engagement({ apiCostPassthrough: { enabled: true, estimate: '$12', basis: 'provider-reported' } }), 'text').content as string;
    assert.ok(reported.includes('reported by the provider'));
    assert.throws(() => generateEngagementLetter(engagement({ kind: 'cas-payroll', client: { clientId: 'c2', clientName: 'P' }, periodDescription: 'x', scope: {} }), 'text'), (e: Error) => e.message.includes('scope.payroll'));
    assert.throws(() => generateEngagementLetter(engagement({ apiCostPassthrough: { enabled: true, estimate: '$1', basis: 'guess' as 'estimated' } }), 'text'), /basis/);
  });
  it('is deterministic across formats and escapes hostile client names', () => {
    const a = generateEngagementLetter(engagement(), 'pdf').content as Uint8Array;
    const b = generateEngagementLetter(engagement(), 'pdf').content as Uint8Array;
    assert.deepEqual(Buffer.from(a), Buffer.from(b));
    const html = generateEngagementLetter(engagement({ client: { clientId: 'c', clientName: '<script>alert(1)</script>' } }), 'html').content as string;
    assert.ok(!html.includes('<script>alert'));
    assert.ok(html.includes('&lt;script&gt;'));
    const md = generateEngagementLetter(engagement({ client: { clientId: 'c', clientName: '**x**' } }), 'markdown').content as string;
    assert.ok(md.includes('\\*x'));
    const h1 = generateEngagementLetter(engagement(), 'markdown');
    assert.equal(h1.canonicalTextSha256, generateEngagementLetter(engagement(), 'html').canonicalTextSha256);
  });
  it('rejects invalid inputs', () => {
    assert.throws(() => generateEngagementLetter(engagement({ kind: 'other' as 'individual-1040' }), 'text'), /kind must be/);
    assert.throws(() => generateEngagementLetter(engagement(), 'docx' as 'text'), /format must be/);
    assert.throws(() => generateEngagementLetter(engagement({ engagementDate: '2026-02-30' }), 'text'), /valid date/);
    assert.throws(() => generateEngagementLetter(engagement({ retentionYears: Number.NaN }), 'text'), /retentionYears/);
    assert.throws(() => generateEngagementLetter(engagement({ taxYear: 1800 }), 'text'), /taxYear/);
    assert.throws(() => generateEngagementLetter(engagement({ firm: { ...firm, sharesBeyondExceptions: 'no' as unknown as boolean } }), 'text'), /sharesBeyondExceptions/);
    assert.throws(() => generateEngagementLetter(engagement({ stateReturns: 'LA' as unknown as string[] }), 'text'), /stateReturns/);
    assert.throws(() => generateEngagementLetter(JSON.parse('{"__proto__": {"x": 1}}') as EngagementLetterInput, 'text'), /forbidden key|must be/);
    assert.throws(() => generateEngagementLetter([] as unknown as EngagementLetterInput, 'text'), /JSON object/);
    assert.throws(() => generateEngagementLetter(engagement({ client: { clientId: 'c', clientName: 'a\u202eb' } }), 'text'), /invisible/);
  });
});

describe('section 7216 consents', () => {
  it('cloud AI disclosure consent carries 5.04(1)(a), offshore masked statement, and TIGTA in order', () => {
    const doc = generate7216Consent(consent(), 'markdown');
    assert.equal(doc.mandatoryVariant, '5.04(1)(a)');
    assert.equal(verifyMandatoryBlocks(doc.canonicalText, mandatoryPlan('5.04(1)(a)', 'This consent to disclose may result in your tax return information being disclosed to a tax return preparer located outside the United States.')), true);
    assert.ok(doc.canonicalText.includes(TIGTA_STATEMENT));
    assert.ok(doc.canonicalText.includes('[ ] I, Jane Doe, authorize'));
    assert.ok(doc.canonicalText.includes('one year from the date of signature'));
    assert.equal(doc.mandatoryBlocksSha256?.length, 4);
    assert.ok(doc.consentId.startsWith('C7216-'));
  });
  it('supports preparation context (b), use (c), duration, selections, entire return, electronic, spouse, entity signer', () => {
    const b = generate7216Consent(consent({ disclosureContext: 'preparation-or-auxiliary', cloudAi: false, informationDescription: 'W-2 data', purposeDescription: 'offshore processing', offshorePossible: false }), 'text');
    assert.equal(b.mandatoryVariant, '5.04(1)(b)');
    assert.ok((b.content as string).includes('Because our ability to disclose'));
    const use = generate7216Consent(consent({ kind: 'use', recipients: [], offshorePossible: false, cloudAi: false, informationDescription: 'income data', purposeDescription: 'offering firm services', durationEndDate: '2027-04-15' }), 'text');
    assert.equal(use.mandatoryVariant, '5.04(1)(c)');
    assert.ok((use.content as string).includes(USE_P1));
    assert.ok((use.content as string).includes('April 15, 2027'));
    assert.ok((use.content as string).includes('Particular use authorized'));
    const multi = generate7216Consent(consent({ selections: [{ itemId: 'a', label: 'Disclose to OpenAI' }, { itemId: 'b', label: 'Disclose to Anthropic' }], entireReturn: true, spouseName: 'John Doe', medium: 'electronic' }), 'html');
    const h = multi.content as string;
    assert.ok(h.includes('Disclose to Anthropic'));
    assert.ok((generate7216Consent(consent({ entireReturn: true }), 'text').content as string).includes('more limited disclosure'));
    assert.ok(h.includes('type="checkbox"'));
    assert.ok(!/checked/.test(h));
    assert.ok(h.includes('value=""'));
    assert.ok(h.includes('Spouse'));
    const entity = generate7216Consent(consent({ taxpayerKind: 'entity', taxpayerName: 'Pelican LLC', authorizedSignerTitle: 'Member' }), 'text').content as string;
    assert.ok(entity.includes('authorized signer'));
    assert.ok(entity.includes('Title: Member'));
  });
  it('offers optional unmasked SSN only when not offshore, and refuses unmasked offshore SSN without safeguard attestation', () => {
    const onshore = generate7216Consent(consent({ offshorePossible: false }), 'text').content as string;
    assert.ok(onshore.includes('(Optional) I authorize'));
    assert.throws(() => generate7216Consent(consent({ includesUnmaskedSsn: true }), 'text'), /unmasked SSN/);
    const attested = generate7216Consent(consent({ includesUnmaskedSsn: true, offshoreSafeguardAttested: true }), 'text').content as string;
    assert.ok(attested.includes(OFFSHORE_UNMASKED_SSN));
  });
  it('refuses conditioning, mixed variants, missing recipients, blanks, and bad enums', () => {
    assert.throws(() => generate7216Consent(consent({ conditionedOnPreparationServices: true }), 'text'), /conditions tax preparation/);
    assert.ok(generate7216Consent(consent({ conditionedOnPreparationServices: true, disclosureContext: 'preparation-or-auxiliary' }), 'text').consentId);
    assert.throws(() => generate7216Consent(consent({ kind: 'use', disclosureContext: 'preparation-or-auxiliary' }), 'text'), /Consent to Use/);
    assert.throws(() => generate7216Consent(consent({ recipients: [] }), 'text'), /specific recipient/);
    assert.throws(() => generate7216Consent(consent({ recipients: 'x' as unknown as string[] }), 'text'), /recipients must be/);
    assert.throws(() => generate7216Consent(consent({ informationDescription: 'data ______ here' }), 'text'), /blank spaces/);
    assert.throws(() => generate7216Consent(consent({ kind: 'both' as 'use' }), 'text'), /kind must be/);
    assert.throws(() => generate7216Consent(consent({ taxpayerKind: 'x' as 'entity' }), 'text'), /taxpayerKind/);
    assert.throws(() => generate7216Consent(consent({ medium: 'fax' as 'paper' }), 'text'), /medium/);
    assert.throws(() => generate7216Consent(consent({ disclosureContext: 'x' as 'other' }), 'text'), /disclosureContext/);
    assert.throws(() => generate7216Consent(consent({ taxYears: [] }), 'text'), /taxYears/);
    assert.throws(() => generate7216Consent(consent({ durationEndDate: 'soon' }), 'text'), /durationEndDate/);
    assert.throws(() => generate7216Consent(consent({ selections: [] }), 'text'), /selections/);
    assert.throws(() => generate7216Consent(consent({ selections: [{ itemId: 'bad id', label: 'x' }] }), 'text'), /invalid characters/);
    assert.throws(() => generate7216Consent(consent({ selections: [{ itemId: 'a', label: 'x' }, { itemId: 'a', label: 'y' }] }), 'text'), /Duplicate/);
    assert.throws(() => generate7216Consent(consent({ cloudAi: false }), 'text'), /informationDescription is required/);
    assert.throws(() => generate7216Consent(consent({ cloudAi: false, informationDescription: 'x' }), 'text'), /purposeDescription is required/);
  });
  it('detects mandatory drift, hidden characters, duplicates, and foreign variant statements', () => {
    const doc = generate7216Consent(consent({ offshorePossible: false }), 'markdown');
    const plan = mandatoryPlan('5.04(1)(a)', undefined);
    assert.equal(verifyMandatoryBlocks(doc.canonicalText, plan), true);
    assert.equal(verifyMandatoryBlocks(doc.canonicalText.replace('Federal law requires this consent form be provided to you.', 'Federal law requires this consent form be given to you.'), plan), false);
    assert.equal(verifyMandatoryBlocks(doc.canonicalText.replace('your consent.', 'your consent'), plan), false);
    assert.equal(verifyMandatoryBlocks(doc.canonicalText + '\n' + TIGTA_STATEMENT, plan), false);
    assert.equal(verifyMandatoryBlocks(doc.canonicalText.replace('Federal', 'Federal\u200b'), plan), false);
    assert.equal(verifyMandatoryBlocks(TIGTA_STATEMENT + '\n' + doc.canonicalText, plan), false);
    assert.equal(verifyMandatoryBlocks(doc.canonicalText + '\n' + USE_P1, plan), false);
    assert.equal(verifyMandatoryBlocks(doc.canonicalText, mandatoryPlan('5.04(1)(c)', undefined)), false);
  });
});

describe('PDF and HTML layout', () => {
  it('PDF is US Letter, 12-pt Courier, within 12 cpi', () => {
    const pdf = pdfText(generate7216Consent(consent({ spouseName: 'John Doe' }), 'pdf').content as Uint8Array);
    assert.ok(pdf.startsWith('%PDF-1.4'));
    assert.ok(pdf.includes('/MediaBox [0 0 612 792]'));
    assert.ok(pdf.includes('/BaseFont /Courier '));
    assert.ok(pdf.includes('/F1 12 Tf'));
    assert.ok(!/\/F\d \d+ Tf/.test(pdf.replace(/\/F\d 12 Tf/g, '')));
    for (const m of pdf.matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)) assert.ok((m[1] ?? '').length <= 70, m[1]);
    assert.ok(!pdf.includes('\\223SSN\\224'));
    const ssn = pdfText(generate7216Consent(consent({ includesUnmaskedSsn: true, offshoreSafeguardAttested: true }), 'pdf').content as Uint8Array);
    assert.ok(ssn.includes('\\223SSN\\224'));
    assert.ok(pdf.trimEnd().endsWith('%%EOF'));
  });
  it('PDF rejects characters outside the WinAnsi font and escapes parentheses', () => {
    assert.throws(() => generate7216Consent(consent({ taxpayerName: 'Jane \u4e2d' }), 'pdf'), /cannot be printed/);
    const pdf = pdfText(generateEngagementLetter(engagement({ client: { clientId: 'c', clientName: 'Jane (JD) Doe \\ Jr' } }), 'pdf').content as Uint8Array);
    assert.ok(pdf.includes('\\(JD\\)'));
  });
  it('wraps very long words and multi-page documents', () => {
    const pdf = pdfText(generateEngagementLetter(engagement({ feeStructure: 'x'.repeat(200) }), 'pdf').content as Uint8Array);
    for (const m of pdf.matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)) assert.ok((m[1] ?? '').length <= 70);
    assert.ok((pdf.match(/\/Type \/Page /g) ?? []).length >= 3);
  });
  it('HTML consent uses body-size-or-larger text, high contrast, print CSS, and unsigned controls', () => {
    const html = generate7216Consent(consent({ medium: 'electronic' }), 'html').content as string;
    assert.ok(html.includes('font-size: max(12pt, var(--body-font-size))'));
    assert.ok(html.includes('color: #000000; background: #ffffff'));
    assert.ok(html.includes('@page { size: letter; margin: 0.75in; }'));
    assert.ok(html.includes('@media print'));
    assert.ok(html.includes('Save a copy'));
    assert.ok(!html.includes('checked'));
    const paper = generate7216Consent(consent({ medium: 'paper' }), 'html').content as string;
    assert.ok(paper.includes('Sign by hand'));
    const letter = generateEngagementLetter(engagement(), 'html').content as string;
    assert.ok(!letter.includes('sign-controls'));
  });
});

describe('GLBA privacy notice', () => {
  it('generates simplified annual and initial notices', () => {
    const annual = generateGlbaPrivacyNotice({ firm, noticeYear: 2026, annual: true, cloudAiUsed: true }, 'markdown').canonicalText;
    assert.ok(annual.includes('2026 Annual Notice'));
    assert.ok(annual.includes('except as permitted by law'));
    assert.ok(annual.includes('named third-party cloud artificial intelligence provider'));
    assert.ok(annual.includes('or 337-555-0100'));
    const initial = generateGlbaPrivacyNotice({ firm: { ...firm, firmPhone: undefined }, noticeYear: 2026, annual: false, cloudAiUsed: false }, 'text').content as string;
    assert.ok(initial.includes('2026 Initial Notice'));
    assert.ok(!initial.includes('cloud artificial intelligence'));
  });
  it('refuses the simplified notice when the firm shares beyond exceptions', () => {
    assert.throws(() => generateGlbaPrivacyNotice({ firm: { ...firm, sharesBeyondExceptions: true }, noticeYear: 2026, annual: true, cloudAiUsed: false }, 'text'), (e: Error) => e.message === FULL_NOTICE_REQUIRED);
    assert.throws(() => generateGlbaPrivacyNotice({ firm, noticeYear: 2026, annual: 'yes' as unknown as boolean, cloudAiUsed: false }, 'text'), /annual must be/);
  });
});
