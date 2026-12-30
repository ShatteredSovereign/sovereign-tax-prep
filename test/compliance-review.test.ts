/** Isolated on-computer consent actions. Every person, firm, purpose and document is synthetic. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { reviewConsent } from '../src/compliance/consent/consent-review.ts';
import { ledgerPath, loadLedger } from '../src/compliance/consent/consent-store.ts';
import { revokeConsent } from '../src/compliance/consent/record-consent.ts';

const dirs: string[] = [];
const now = new Date(2026, 3, 20, 23, 59);
const sample = {
  firm: 'sample-1', client: 'client-01', year: '2025', category: 'form1040', provider: 'openai',
  firmName: 'Sample Office', email: 'sample@example.invalid', taxpayer: 'River Sample', joint: false,
};
const evidence = { signer: sample.taxpayer, signedDate: '2026-04-19', affirmed: true, copyProvided: true };
const custom = { purposeCode: 'review', purpose: 'Prepare an income summary', information: 'Masked wage amounts' };
type Values = Record<string, unknown>;

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'stax-local-review-'));
  dirs.push(dir);
  const act = (action: string, changes: Values = {}, when = now) => reviewConsent(dir, { ...sample, ...changes, action }, when);
  const preview = (kind: 'disclose' | 'use', changes: Values = {}) => {
    const result = act(kind, changes);
    assert.ok('document' in result && 'reviewId' in result.document);
    return result.document;
  };
  const paper = (kind: 'disclose' | 'use', changes: Values = {}) => {
    const doc = preview(kind, changes);
    return { ...evidence, ...changes, kind, reviewId: doc.reviewId };
  };
  const check = (changes: Values = {}, when = now) => {
    const result = act('check', changes, when);
    assert.ok('decision' in result);
    return result.decision.reason;
  };
  const records = (changes: Values = {}) => {
    const result = act('records', changes);
    assert.ok('rows' in result);
    return result.rows;
  };
  return { dir, act, preview, paper, check, records };
}

after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

describe('Reviewing a paper consent without a disclosure or automatic signature', () => {
  it('separates local work, use, disclosure, revocation, and the exact paper terms', () => {
    const { act, preview, paper, check, records, dir } = setup();
    assert.equal(check({ provider: 'deterministic' }), 'local-only');
    assert.equal(check({ provider: 'ollama-local' }), 'local-only');
    assert.equal(check({ containsTaxpayerReturnInfo: false, deterministicOnly: true }), 'no-consent');
    const use = preview('use', custom);
    assert.match(use.text, /CONSENT TO USE TAX RETURN INFORMATION/);
    assert.doesNotMatch(use.text, /OpenAI|CONSENT TO DISCLOSE/);
    act('record', paper('use', custom));
    assert.equal(check(), 'use-consent-not-sufficient');
    const doc = preview('disclose');
    assert.match(doc.text, /CONSENT TO DISCLOSE TAX RETURN INFORMATION/);
    assert.match(doc.text, /OpenAI, L\.L\.C\./);
    assert.doesNotMatch(doc.text, /CONSENT TO USE/);
    assert.equal(records().length, 1);
    const entry = paper('disclose');
    act('record', entry);
    assert.equal(check(), 'valid-consent');
    assert.throws(() => act('record', entry), /ledger changed/);
    assert.throws(() => act('record', paper('disclose')), /already recorded/);
    assert.throws(() => act('record', paper('disclose', { category: 'entity', title: 'Director', taxpayer: 'Sample LLC' })), /already recorded/);
    const recorded = records()[1];
    assert.ok(recorded);
    const copy = act('copy', recorded);
    assert.ok('document' in copy);
    assert.equal(copy.document.text, doc.text);
    assert.equal(loadLedger(dir).entries[1]?.displayedText, doc.text);
    assert.throws(() => act('revoke', recorded), /Verify the request/);
    act('revoke', { ...recorded, confirmRevoke: true });
    assert.equal(check(), 'consent-revoked');
    assert.equal(records()[1]?.status, 'Revoked');
    assert.throws(() => act('revoke', { ...recorded, confirmRevoke: true }), /already revoked/);
    assert.throws(() => act('record', paper('disclose')), /already recorded/);
    assert.equal(loadLedger(dir).entries.length, 3);
    const audit = readFileSync(join(dir, 'compliance', 'gate-audit.jsonl'), 'utf8');
    assert.match(audit, /consent-revoked/);
    assert.doesNotMatch(audit, /River Sample|example\.invalid|Signer|paper terms|wage amounts/);
  });

  it('checks firm, client, year, taxpayer type, recipient, purpose ID and the precise information', () => {
    const { act, paper, check, records, dir } = setup();
    act('record', paper('disclose', custom));
    assert.equal(check(custom), 'valid-consent');
    const row = records()[0];
    assert.ok(row);
    for (const scope of [{ firm: 'other' }, { client: 'other' }, { year: '2026' }, { category: 'fiduciary' }]) {
      assert.deepEqual(records(scope), []);
      assert.throws(() => act('copy', { ...row, ...scope }), /Select a saved consent/);
      assert.throws(() => act('revoke', { ...row, ...scope, confirmRevoke: true }), /Select a saved consent/);
    }
    assert.throws(() => revokeConsent(dir, { clientId: 'other', firmId: sample.firm, consentId: row.id, revokedAt: '2026-04-20' }), /No recorded consent/);
    assert.equal(check({ ...custom, client: 'other' }), 'wrong-client');
    assert.equal(check({ ...custom, year: '2026' }), 'wrong-tax-year');
    assert.equal(check({ ...custom, category: 'entity' }), 'wrong-taxpayer-kind');
    assert.equal(check({ ...custom, provider: 'anthropic' }), 'recipient-not-covered');
    assert.equal(check({ ...custom, purposeCode: 'new-id' }), 'purpose-not-covered');
    assert.equal(check({ ...custom, purpose: 'Unrelated use' }), 'scope-not-covered');
    assert.equal(check({ ...custom, information: 'Masked interest' }), 'scope-not-covered');
    assert.equal(check({ ...custom, now: '2026-04-20' }, new Date(2027, 3, 20)), 'consent-expired');
    assert.equal(check(custom, new Date(2026, 3, 18)), 'future-signature');
    assert.equal(check(custom, new Date(2027, 3, 19)), 'valid-consent');
  });

  it('requires exact paper, verified joint signatures and a copy and never partially records an error', () => {
    const { act, paper, check, records } = setup();
    const joint = { joint: true, spouse: 'Lake Sample', secondSigner: 'Lake Sample', secondDate: '2026-04-20', secondAffirmed: true };
    const submission = paper('disclose', joint);
    for (const change of [
      { signer: 'Another' }, { secondSigner: 'River Sample' }, { secondDate: '2026-02-30' },
      { affirmed: 1 }, { secondAffirmed: false }, { signedDate: '2026-04-21' }, { copyProvided: 'true' },
      { reviewId: '' }, { taxpayer: 'other' }, { provider: 'anthropic' }, { firmName: 'Different firm' },
    ]) assert.throws(() => act('record', { ...submission, ...change }));
    assert.throws(() => act('record', paper('disclose', { expires: '2026-04-18' })), /follows the consent end date/);
    assert.equal(records().length, 0);
    act('record', submission);
    assert.equal(check(), 'valid-consent');
    assert.equal(records().length, 1);
  });

  it('separates non-AI recipient evidence, including authorized entity signers, from services', () => {
    const { act, paper, check, preview } = setup();
    const recipient = { ...custom, provider: 'named-recipient', category: 'entity', title: 'President', taxpayer: 'Sample Co',
      recipient: 'Sample Processor', location: 'domestic' };
    assert.throws(() => preview('disclose', { ...recipient, location: '' }), /where/);
    assert.throws(() => preview('disclose', { ...recipient, title: '' }), /title/);
    const doc = preview('disclose', recipient);
    assert.match(doc.text, /Sample Processor/);
    assert.match(doc.text, /Title: President/);
    assert.doesNotMatch(doc.text, /Cloud AI/);
    act('record', paper('disclose', recipient));
    assert.equal(check(recipient), 'valid-consent');
    assert.equal(check({ ...recipient, provider: 'gemini' }), 'recipient-not-covered');
    assert.equal(check({ ...recipient, recipient: 'Different Processor' }), 'recipient-not-covered');
    assert.equal(check({ ...recipient, location: 'possible' }), 'scope-not-covered');
  });

  it('keeps routing explicit and rejects malformed inputs', () => {
    const { act, paper, check, records } = setup();
    const routed = { provider: 'openrouter', downstream: 'Sample Processor' };
    assert.throws(() => check({ provider: 'openrouter' }), /Downstream/);
    assert.throws(() => check({ ...routed, downstream: 'OpenRouter, Inc.' }), /separate/);
    for (const invalid of [
      { client: 'x\u200by' }, { firm: '__pro\u202Eto__' }, { year: '2026.5' }, { year: '2023' }, { category: [] },
      { provider: 'constructor' }, { purposeCode: 'x'.repeat(205) }, { provider: 'named-recipient' },
      { includesUnmaskedSsn: true }, { entireReturn: true }, { purposeCode: 'custom' },
    ]) assert.throws(() => check(invalid));
    assert.throws(() => act('record', JSON.parse('{"__proto__":{"test":true}}') as Values), /forbidden/);
    assert.equal(records().length, 0);
    act('record', paper('disclose', routed));
    assert.equal(check(routed), 'valid-consent');
    assert.equal(check({ ...routed, downstream: 'Other' }), 'recipient-not-covered');
  });

  it('preserves prior bytes, rejects record damage and stops an outdated review', () => {
    const { act, paper, check, dir, records } = setup();
    const old = paper('disclose');
    act('record', paper('use', custom));
    assert.throws(() => act('record', old), /ledger changed/);
    const file = ledgerPath(dir);
    const before = readFileSync(file, 'utf8');
    act('record', paper('disclose'));
    const after = readFileSync(file, 'utf8');
    assert.ok(after.startsWith(before));
    writeFileSync(file, after.replace('draft summaries', 'changed summaries'));
    assert.equal(check(), 'altered-consent-text');
    assert.equal(records()[1]?.status, 'Review required');
    writeFileSync(file, after.replace('Sample Office', 'Some Office') + 'bad line\n');
    assert.equal(check(), 'record-integrity-failure');
    assert.throws(() => records(), /integrity failure/);
    assert.throws(() => act('record', old), /integrity failure/);
  });
});
