import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { evaluateConsent7216Gate, type GateRequest } from '../src/compliance/consent/consent-gate.ts';
import { canonicalJson, computeEntryHash, type Consent7216Record, type LedgerEntry } from '../src/compliance/consent/consent-record.ts';
import { loadLedger } from '../src/compliance/consent/consent-store.ts';
import { listConsentStatus } from '../src/compliance/consent/consent-status.ts';
import { addOneYear, calendarDateOf } from '../src/compliance/consent/dates.ts';
import { isLoopbackHost, listProviders, lookupProvider } from '../src/compliance/consent/providers.ts';
import { recordEngagementAcceptance, recordSignedConsent, revokeConsent, type RecordSignedConsentInput } from '../src/compliance/consent/record-consent.ts';
import { generate7216Consent } from '../src/compliance/documents/generate-consent.ts';
import type { Consent7216Input, FirmProfile } from '../src/compliance/documents/types.ts';

const firm: FirmProfile = { firmId: 'f1', firmName: 'Castille & Co CPAs', firmEmail: 'office@example.com', sharesBeyondExceptions: false };
const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'stax-consent-'));
  dirs.push(d);
  return d;
}
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

function consentInput(overrides: Partial<Consent7216Input> = {}): Consent7216Input {
  return {
    kind: 'disclose', disclosureContext: 'other', taxpayerKind: 'form1040', firm, clientId: 'c1', taxpayerName: 'Jane Doe',
    taxYears: [2026], recipients: ['OpenAI, L.L.C.'], purposeCode: 'cloud-ai-assist', entireReturn: false,
    includesUnmaskedSsn: false, offshorePossible: true, medium: 'electronic', cloudAi: true, ...overrides,
  };
}

function signed(overrides: Partial<RecordSignedConsentInput> = {}, consent: Partial<Consent7216Input> = {}): RecordSignedConsentInput {
  return {
    consent: consentInput(consent),
    signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'typed-name', signedDate: '2026-01-10', capturedAt: '2026-01-10T12:00:00-06:00', affirmativeSelections: ['primary'] }],
    copyProvidedToTaxpayer: true,
    recordedAt: '2026-01-10T12:05:00-06:00',
    ...overrides,
  };
}

function request(overrides: Partial<GateRequest> = {}): GateRequest {
  return {
    firmId: 'f1', clientId: 'c1', taxpayerKind: 'form1040', taxYear: 2026, provider: 'openai', purposeCode: 'cloud-ai-assist',
    endpointHost: 'api.openai.com', now: '2026-06-01T09:00:00-06:00', ...overrides,
  };
}

function ledgerFile(dir: string): string {
  return join(dir, 'compliance', 'consent-ledger.jsonl');
}

function rewriteLedger(dir: string, fn: (entries: LedgerEntry[]) => LedgerEntry[]): void {
  const entries = readFileSync(ledgerFile(dir), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as LedgerEntry);
  writeFileSync(ledgerFile(dir), fn(entries).map((e) => canonicalJson(e)).join('\n') + '\n');
}

function reason(dir: string, req: Partial<GateRequest> = {}): string {
  return evaluateConsent7216Gate(request(req), dir).reason;
}

describe('Consent7216Gate adversarial cases A1-A26', () => {
  it('A1 cloud call with no consent on file is denied', () => {
    assert.equal(reason(tmp()), 'no-consent');
  });
  it('A2 consent signed 2026-01-10, no duration, call on 2027-01-11 is expired', () => {
    const d = tmp();
    recordSignedConsent(d, signed());
    assert.equal(reason(d, { now: '2027-01-11T00:00:00-06:00' }), 'consent-expired');
  });
  it('A3 same consent on 2027-01-10 is still valid (inclusive one-year boundary)', () => {
    const d = tmp();
    const e = recordSignedConsent(d, signed());
    assert.equal((e.payload as Consent7216Record).expiresOn, '2027-01-10');
    assert.equal(reason(d, { now: '2027-01-10T23:59:00-06:00' }), 'valid-consent');
  });
  it('A4 explicit duration end 2026-04-15 denies on 2026-04-16', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { durationEndDate: '2026-04-15' }));
    assert.equal(reason(d, { now: '2026-04-15T10:00:00-06:00' }), 'valid-consent');
    assert.equal(reason(d, { now: '2026-04-16T10:00:00-06:00' }), 'consent-expired');
  });
  it('A5 missing signature is denied', () => {
    const d = tmp();
    recordSignedConsent(d, signed({ signers: [{ role: 'taxpayer', name: '', signatureMethod: 'typed-name', signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: ['primary'] }] }));
    assert.equal(reason(d), 'missing-signature');
    const d2 = tmp();
    recordSignedConsent(d2, signed({ signers: [] }));
    assert.equal(reason(d2), 'missing-signature');
  });
  it('A6 missing date is denied', () => {
    const d = tmp();
    recordSignedConsent(d, signed({ signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'typed-name', signedDate: '', capturedAt: '', affirmativeSelections: ['primary'] }] }));
    assert.equal(reason(d), 'missing-date');
  });
  it('A7 electronic consent signed by clicking a prefilled name is denied', () => {
    const d = tmp();
    recordSignedConsent(d, signed({ signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'typed-name', prefilled: true, signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: ['primary'] }] }));
    assert.equal(reason(d), 'invalid-signature-method');
    const d2 = tmp();
    recordSignedConsent(d2, signed({ signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'click', signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: ['primary'] }] }));
    assert.equal(reason(d2), 'invalid-signature-method');
    const d3 = tmp();
    recordSignedConsent(d3, signed({ signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'handwritten', signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: ['primary'] }] }));
    assert.equal(reason(d3), 'invalid-signature-method');
    const d4 = tmp();
    recordSignedConsent(d4, signed({ signers: [{ role: 'taxpayer', name: '123', signatureMethod: 'typed-pin', signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: ['primary'] }] }));
    assert.equal(reason(d4), 'invalid-signature-method');
  });
  it('paper consent requires handwritten signature', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { medium: 'paper' }));
    assert.equal(reason(d), 'invalid-signature-method');
    const d2 = tmp();
    recordSignedConsent(d2, signed({ signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'handwritten', signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: ['primary'] }] }, { medium: 'paper' }));
    assert.equal(reason(d2), 'valid-consent');
  });
  it('joint return requires the spouse signature too', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { spouseName: 'John Doe' }));
    assert.equal(reason(d), 'missing-signature');
    const d2 = tmp();
    recordSignedConsent(d2, signed({ signers: [
      { role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'typed-name', signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: ['primary'] },
      { role: 'spouse', name: 'John Doe', signatureMethod: 'typed-name', signedDate: '2026-01-11', capturedAt: '', affirmativeSelections: ['primary'] },
    ] }, { spouseName: 'John Doe' }));
    assert.equal(reason(d2), 'valid-consent');
  });
  it('A8 consent for tax year 2025 does not cover a 2026 call', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { taxYears: [2025] }));
    assert.equal(reason(d), 'wrong-tax-year');
  });
  it('A9 consent for client A does not cover client B', () => {
    const d = tmp();
    recordSignedConsent(d, signed());
    assert.equal(reason(d, { clientId: 'c2' }), 'wrong-client');
  });
  it('A10 consent naming OpenAI does not cover Anthropic', () => {
    const d = tmp();
    recordSignedConsent(d, signed());
    assert.equal(reason(d, { provider: 'anthropic', endpointHost: 'api.anthropic.com' }), 'recipient-not-covered');
  });
  it('A11 OpenRouter routed to an unnamed downstream provider is denied', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { recipients: ['OpenRouter, Inc.', 'Meta Platforms, Inc.'] }));
    const router = { provider: 'openrouter', endpointHost: 'openrouter.ai' };
    assert.equal(reason(d, { ...router, downstreamRecipients: ['Meta Platforms, Inc.'] }), 'valid-consent');
    assert.equal(reason(d, { ...router, downstreamRecipients: ['Mistral AI'] }), 'recipient-not-covered');
    assert.equal(reason(d, { ...router, downstreamRecipients: 'x' as unknown as string[] }), 'recipient-not-covered');
    assert.equal(reason(d, { provider: 'openrouter', downstreamRecipients: ['Meta Platforms, Inc.'] }), 'recipient-not-covered');
  });
  it('A12 stored consent text edited after signing is denied as altered', () => {
    const d = tmp();
    recordSignedConsent(d, signed());
    rewriteLedger(d, (entries) => entries.map((e) => ({ ...e, displayedText: (e.displayedText ?? '').replace('draft summaries', 'draft summaries.') })));
    assert.equal(reason(d), 'altered-consent-text');
    const d2 = tmp();
    recordSignedConsent(d2, signed());
    rewriteLedger(d2, (entries) => entries.map((e) => { const copy: Record<string, unknown> = { ...e }; delete copy['displayedText']; return copy as unknown as LedgerEntry; }));
    assert.equal(reason(d2), 'altered-consent-text');
  });
  it('A13 mandatory paragraph missing required sentence is denied', () => {
    const d = tmp();
    const text = generate7216Consent(consentInput(), 'markdown').canonicalText.replace('Federal law requires this consent form be provided to you. ', '');
    recordSignedConsent(d, signed({ displayedText: text }));
    assert.equal(reason(d), 'mandatory-language-mismatch');
  });
  it('A14 mandatory text with punctuation or quote changes is denied', () => {
    const d = tmp();
    const text = generate7216Consent(consentInput(), 'markdown').canonicalText.replace('without your consent.', 'without your consent');
    recordSignedConsent(d, signed({ displayedText: text }));
    assert.equal(reason(d), 'mandatory-language-mismatch');
    const d2 = tmp();
    const text2 = generate7216Consent(consentInput({ includesUnmaskedSsn: true, offshoreSafeguardAttested: true }), 'markdown').canonicalText.replace('\u201cSSN\u201d', '"SSN"');
    recordSignedConsent(d2, signed({ displayedText: text2 }, { includesUnmaskedSsn: true, offshoreSafeguardAttested: true }));
    assert.equal(reason(d2), 'mandatory-language-mismatch');
  });
  it('A15 pre-checked or unaffirmed selection is denied', () => {
    const d = tmp();
    recordSignedConsent(d, signed({ selectionsPrechecked: true }));
    assert.equal(reason(d), 'not-affirmative');
    const d2 = tmp();
    recordSignedConsent(d2, signed({ signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'typed-name', signedDate: '2026-01-10', capturedAt: '', affirmativeSelections: [] }] }));
    assert.equal(reason(d2), 'not-affirmative');
  });
  it('coerced consent (conditioned on preparation services) is denied', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { conditionedOnPreparationServices: true, disclosureContext: 'preparation-or-auxiliary' }));
    assert.equal(reason(d), 'valid-consent');
    rewriteLedger(d, (entries) => entries.map((e) => {
      const payload = { ...(e.payload as Consent7216Record), mandatoryVariant: '5.04(1)(a)' as const };
      const base = { seq: e.seq, payload, displayedText: e.displayedText, prevRecordSha256: e.prevRecordSha256 };
      return { ...base, recordSha256: computeEntryHash(base) };
    }));
    assert.equal(reason(d), 'not-affirmative');
  });
  it('A16 only a Consent to Use on file is not sufficient', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { kind: 'use', recipients: [], cloudAi: false, informationDescription: 'income', purposeDescription: 'marketing', offshorePossible: false }));
    assert.equal(reason(d), 'use-consent-not-sufficient');
  });
  it('A17 revoked consent is denied', () => {
    const d = tmp();
    const e = recordSignedConsent(d, signed());
    revokeConsent(d, { firmId: 'f1', clientId: 'c1', consentId: (e.payload as Consent7216Record).consentId, revokedAt: '2026-03-01T00:00:00-06:00', reason: 'taxpayer request' });
    assert.equal(reason(d), 'consent-revoked');
    assert.throws(() => revokeConsent(d, { firmId: 'f1', clientId: 'c1', consentId: 'C7216-NOPE', revokedAt: 'x' }), /No recorded consent/);
  });
  it('A18 broken hash chain is denied', () => {
    const d = tmp();
    recordSignedConsent(d, signed());
    recordSignedConsent(d, signed({}, { clientId: 'c9', taxpayerName: 'Other' }));
    rewriteLedger(d, (entries) => entries.map((e, i) => (i === 1 ? { ...e, payload: { ...(e.payload as Consent7216Record), purposeCode: 'marketing' } } : e)));
    assert.equal(reason(d), 'record-integrity-failure');
    assert.throws(() => recordSignedConsent(d, signed()), /integrity failure/);
    const d2 = tmp();
    recordSignedConsent(d2, signed());
    writeFileSync(ledgerFile(d2), '{not json\n');
    assert.equal(reason(d2), 'record-integrity-failure');
    const d3 = tmp();
    recordSignedConsent(d3, signed());
    writeFileSync(ledgerFile(d3), '[1]\n');
    assert.equal(reason(d3), 'record-integrity-failure');
    const d4 = tmp();
    recordSignedConsent(d4, signed());
    rewriteLedger(d4, (entries) => entries.map((e) => ({ ...e, seq: 7 })));
    assert.equal(loadLedger(d4).integrityError, 'sequence gap at entry 1');
    const d5 = tmp();
    recordSignedConsent(d5, signed());
    rewriteLedger(d5, (entries) => entries.map((e) => ({ ...e, prevRecordSha256: 'f'.repeat(64) })));
    assert.equal(loadLedger(d5).integrityError, 'broken chain link at entry 1');
  });
  it('A19 local Ollama on loopback needs no consent', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]', '127.0.0.2']) {
      assert.equal(reason(tmp(), { provider: 'ollama-local', endpointHost: host }), 'local-only');
    }
  });
  it('A20 provider labeled ollama-local with a remote endpoint is treated as cloud', () => {
    for (const host of ['ollama.example.com', '127.0.0.1.evil.com', 'localhost.evil', '127.999.0.1', '']) {
      assert.equal(reason(tmp(), { provider: 'ollama-local', endpointHost: host }), 'no-consent', host);
    }
  });
  it('A21 deterministic rules only are local-only', () => {
    assert.equal(reason(tmp(), { deterministicOnly: true, provider: 'none' }), 'local-only');
  });
  it('A22 unmasked SSN to offshore-possible provider is blocked unless safeguarded and authorized', () => {
    const d = tmp();
    recordSignedConsent(d, signed());
    assert.equal(reason(d, { includesUnmaskedSsn: true }), 'ssn-offshore-blocked');
    const d2 = tmp();
    recordSignedConsent(d2, signed({ unmaskedSsnAuthorized: true }));
    assert.equal(reason(d2, { includesUnmaskedSsn: true }), 'ssn-offshore-blocked');
    const d3 = tmp();
    recordSignedConsent(d3, signed({ unmaskedSsnAuthorized: true }, { includesUnmaskedSsn: true, offshoreSafeguardAttested: true }));
    assert.equal(reason(d3, { includesUnmaskedSsn: true }), 'valid-consent');
  });
  it('A23 consent for cloud-ai-assist does not cover marketing', () => {
    const d = tmp();
    recordSignedConsent(d, signed());
    assert.equal(reason(d, { purposeCode: 'marketing' }), 'purpose-not-covered');
  });
  it('A24 signed engagement letter is never section 7216 consent', () => {
    const d = tmp();
    recordEngagementAcceptance(d, { firmId: 'f1', clientId: 'c1', documentId: 'engagement-individual-1040-abc', signedDate: '2026-01-05' });
    assert.equal(reason(d), 'no-consent');
  });
  it('A25 unknown provider is denied', () => {
    assert.equal(reason(tmp(), { provider: 'evil-provider' }), 'unknown-provider');
    assert.equal(reason(tmp(), { provider: '__proto__' }), 'unknown-provider');
    assert.equal(reason(tmp(), { provider: 'constructor' }), 'unknown-provider');
  });
  it('A26 copy not provided to taxpayer is denied by default', () => {
    const d = tmp();
    recordSignedConsent(d, signed({ copyProvidedToTaxpayer: false }));
    assert.equal(reason(d), 'copy-not-provided');
  });
});

describe('Consent7216Gate edge cases, prototype pollution, and status', () => {
  it('allows calls without taxpayer return information and denies malformed requests', () => {
    assert.equal(reason(tmp(), { containsTaxpayerReturnInfo: false }), 'no-taxpayer-return-info');
    assert.equal(reason(tmp(), { now: 'yesterday' }), 'invalid-request');
    assert.equal(reason(tmp(), { firmId: '' }), 'invalid-request');
    assert.equal(reason(tmp(), { taxYear: 2026.5 }), 'invalid-request');
    assert.equal(evaluateConsent7216Gate(null as unknown as GateRequest, tmp()).reason, 'invalid-request');
  });
  it('rejects prototype-pollution payloads (FM-014)', () => {
    const d = tmp();
    const polluted = JSON.parse('{"consent": {}, "signers": [], "copyProvidedToTaxpayer": true, "recordedAt": "x", "__proto__": {"polluted": true}}') as RecordSignedConsentInput;
    assert.throws(() => recordSignedConsent(d, polluted), /forbidden key/);
    const hostile = JSON.parse('{"constructor": {"prototype": {}}}') as Partial<Consent7216Input>;
    assert.throws(() => recordSignedConsent(d, signed({}, hostile)), /forbidden key|kind must be/);
    assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
    const d2 = tmp();
    recordSignedConsent(d2, signed());
    const lines = readFileSync(ledgerFile(d2), 'utf8').trim().split('\n');
    writeFileSync(ledgerFile(d2), '{"__proto__": {"polluted": true}, ' + lines[0]!.slice(1) + '\n');
    assert.equal(reason(d2), 'record-integrity-failure');
  });
  it('deterministicOnly cannot wave a named cloud provider through', () => {
    assert.equal(reason(tmp(), { deterministicOnly: true, provider: 'openai', endpointHost: 'api.openai.com' }), 'no-consent');
    assert.equal(reason(tmp(), { deterministicOnly: true, provider: 'deterministic' }), 'local-only');
  });
  it('OpenRouter call that omits its downstream provider is denied (FM-C5)', () => {
    const d = tmp();
    recordSignedConsent(d, signed({}, { recipients: ['OpenRouter, Inc.', 'Meta Platforms, Inc.'] }));
    assert.equal(reason(d, { provider: 'openrouter', endpointHost: 'openrouter.ai' }), 'recipient-not-covered');
    assert.equal(reason(d, { provider: 'openrouter', endpointHost: 'openrouter.ai', downstreamRecipients: [] }), 'recipient-not-covered');
  });
  it('checks actual choices for both spouses and rejects substituted terms even when mandatory paragraphs remain', () => {
    const source = signed().signers[0]!;
    const joint = tmp();
    recordSignedConsent(joint, signed({ signers: [
      source, { ...source, role: 'spouse', name: 'Taylor Doe', affirmativeSelections: [] },
    ] }, { spouseName: 'Taylor Doe' }));
    assert.equal(reason(joint), 'not-affirmative');
    const alternate = tmp();
    recordSignedConsent(alternate, signed({}, { selections: [{ itemId: 'review', label: 'Review wage totals' }] }));
    assert.equal(reason(alternate), 'not-affirmative');
    const substituted = tmp();
    const displayedText = generate7216Consent(consentInput({ recipients: ['Other Processor'] })).canonicalText;
    recordSignedConsent(substituted, signed({ displayedText }));
    assert.equal(reason(substituted), 'altered-consent-text');
    const genuine = tmp();
    recordSignedConsent(genuine, signed());
    assert.equal(reason(genuine, { endpointHost: 'other.example.invalid' }), 'recipient-not-covered');
    assert.equal(reason(genuine, { now: '2026-02-30' }), 'invalid-request');
    assert.equal(reason(genuine, { now: '2026-01-09' }), 'future-signature');
    assert.equal(reason(genuine, { taxpayerKind: 'entity' }), 'wrong-taxpayer-kind');
  });
  it('picks a valid consent when an earlier one is expired', () => {
    const d = tmp();
    recordSignedConsent(d, signed({ signers: [{ role: 'taxpayer', name: 'Jane Doe', signatureMethod: 'typed-name', signedDate: '2024-01-01', capturedAt: '', affirmativeSelections: ['primary'] }] }));
    recordSignedConsent(d, signed());
    assert.equal(reason(d), 'valid-consent');
  });
  it('reports consent status badges', () => {
    const d = tmp();
    const e = recordSignedConsent(d, signed());
    recordSignedConsent(d, signed({}, { clientId: 'c2', taxpayerName: 'Bob', durationEndDate: '2026-06-20' }));
    recordSignedConsent(d, signed({ signers: [{ role: 'taxpayer', name: 'Al', signatureMethod: 'typed-name', signedDate: '2024-01-01', capturedAt: '', affirmativeSelections: ['primary'] }] }, { clientId: 'c3' }));
    revokeConsent(d, { firmId: 'f1', clientId: 'c1', consentId: (e.payload as Consent7216Record).consentId, revokedAt: '2026-05-01' });
    const s = listConsentStatus(d, 'f1', undefined, '2026-06-01');
    assert.deepEqual(s.rows.map((r) => r.status), ['Revoked', 'Expiring within 30 days', 'Expired']);
    assert.equal(listConsentStatus(d, 'f1', 'c2', '2026-01-01').rows[0]?.status, 'Review required');
    assert.equal(listConsentStatus(d, 'f1', 'c2', '2026-01-10').rows[0]?.status, 'Valid');
    assert.equal(listConsentStatus(d, 'f1', 'c2', '2026-06-21').rows[0]?.status, 'Expired');
    assert.equal(listConsentStatus(d, 'other-firm', undefined, '2026-06-01').rows.length, 0);
    writeFileSync(ledgerFile(d), 'garbage\n');
    assert.equal(listConsentStatus(d, 'f1', undefined, '2026-06-01').integrityOk, false);
  });
  it('date helpers and provider registry behave deterministically', () => {
    assert.equal(addOneYear('2024-02-29'), '2025-02-28');
    assert.equal(addOneYear('2023-02-28'), '2024-02-28');
    assert.equal(addOneYear('2000-02-29'), '2001-02-28');
    assert.equal(calendarDateOf('2026-12-25'), '2026-12-25');
    assert.equal(calendarDateOf('2026-12-25T10:00Z'), '2026-12-25');
    assert.equal(calendarDateOf(5), undefined);
    assert.equal(isLoopbackHost(3), false);
    assert.equal(lookupProvider(3), undefined);
    assert.equal(listProviders().length, 6);
  });
  it('stress: 10,000 consent records evaluate quickly and deterministically', () => {
    const d = tmp();
    for (let i = 0; i < 10000; i += 1) {
      recordSignedConsent(d, signed({}, { clientId: 'c' + String(i), taxpayerName: 'T' + String(i) }));
    }
    const start = performance.now();
    const a = evaluateConsent7216Gate(request({ clientId: 'c9999' }), d);
    const b = evaluateConsent7216Gate(request({ clientId: 'c9999' }), d);
    const elapsed = performance.now() - start;
    assert.deepEqual(a, b);
    assert.equal(a.reason, 'valid-consent');
    assert.ok(elapsed < 20000, 'elapsed ' + String(elapsed));
    console.log('gate over 10,000 records: ' + elapsed.toFixed(1) + ' ms for two evaluations');
  });
});
