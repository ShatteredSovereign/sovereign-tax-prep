/** Offline actions for the compliance panel. No model, transmission or signing capability lives here. */
import { fail } from '../../core/errors.ts';
import { generate7216Consent } from '../documents/generate-consent.ts';
import { assertSafeComplianceInput } from '../documents/input-guards.ts';
import { sha256Hex } from '../documents/verbatim.ts';
import { evaluateConsent7216Gate, type GateDecision } from './consent-gate.ts';
import { appendGateAudit, consentHistory } from './consent-status.ts';
import { loadLedger, reviewedHead } from './consent-store.ts';
import { recordSignedConsent, revokeConsent } from './record-consent.ts';
import { disclosureRequest, evidence, paperConsent, reviewIdentity, type ReviewBody } from './review-scope.ts';

const DECISIONS = new Map<GateDecision['reason'], string>([
  ['local-only', 'On-computer processing only. No external disclosure was checked.'],
  ['valid-consent', 'Consent covers the proposed disclosure.'],
  ['no-consent', 'No matching signed disclosure is on file.'],
  ['consent-revoked', 'The disclosure consent was revoked.'],
  ['consent-expired', 'The consent has expired.'],
  ['missing-signature', 'A required signature is missing.'],
  ['future-signature', 'A signature date is in the future.'],
  ['not-affirmative', 'A required selection was not affirmatively made.'],
  ['copy-not-provided', 'The record does not confirm delivery of a copy.'],
  ['wrong-tax-year', 'This consent does not cover the selected tax year.'],
  ['wrong-taxpayer-kind', 'The taxpayer type does not match.'],
  ['wrong-client', 'No matching consent is on file for this client.'],
  ['recipient-not-covered', 'The selected recipient or downstream recipient is outside the consent.'],
  ['purpose-not-covered', 'The purpose ID is outside the consent.'],
  ['scope-not-covered', 'Check the exact purpose and information against the recorded terms. Earlier records without a verified scope require review.'],
  ['use-consent-not-sufficient', 'A use consent alone cannot authorize disclosure.'],
  ['record-integrity-failure', 'The saved consent history could not be verified.'],
  ['altered-consent-text', 'The recorded terms do not match the original document.'],
]);

function check(dataDir: string, body: ReviewBody, today: string) {
  const request = disclosureRequest(body, today);
  const decision = evaluateConsent7216Gate(request, dataDir);
  appendGateAudit(dataDir, request, decision);
  const explanation = DECISIONS.get(decision.reason) ?? decision.reason.replaceAll('-', ' ');
  const result = decision.allowed ? explanation : 'Blocked. ' + explanation;
  const consent = decision.allowed && decision.consentId ? ' · ' + decision.consentId : '';
  const reference = [request.clientId, request.taxYear, request.provider, request.purposeCode].join(' · ');
  return { decision, message: result + ' No information was sent.\n' + reference + consent + ' · ' + today };
}

function history(dataDir: string, body: ReviewBody, today: string) {
  const id = reviewIdentity(body);
  const ledger = loadLedger(dataDir);
  const head = reviewedHead(ledger);
  const client = consentHistory(ledger.entries, id.firmId, id.clientId, today);
  const records = client.filter(({ record }) => record.taxpayerKind === id.taxpayerKind && record.taxYears.includes(id.taxYear));
  // Older document IDs omit taxpayer kind. A revocation can affect every occurrence of the same ID on this client.
  const ids = client.map(({ record }) => record.consentId);
  return { records, head, ids };
}

type Saved = ReturnType<typeof history>;

function list(saved: Saved) {
  const rows = saved.records.map(({ record, sequence, status }) => ({
    id: record.consentId, sequence, title: record.kind === 'disclose' ? 'Disclosure' : 'Use',
    purposeCode: record.purposeCode, recipients: record.recipients, signedDate: record.signers[0]?.signedDate,
    expiresOn: record.expiresOn, status: status === 'Valid' ? 'Recorded' : status, revoked: status === 'Revoked',
  }));
  const message = rows.length ? 'Saved records. Check the proposed disclosure separately.' : 'No records for this client, taxpayer type and year.';
  return { rows, message };
}

function selected(saved: Saved, body: ReviewBody) {
  const entry = saved.records.find(({ sequence, record }) => sequence === body['sequence'] && record.consentId === body['id']);
  if (!entry) fail('INVALID_INPUT', 'Select a saved consent for this firm, client and year.');
  return entry;
}

function copy(saved: Saved, body: ReviewBody) {
  const entry = selected(saved, body);
  if (!entry.text || entry.problem) fail('INVALID_INPUT', 'The recorded document needs review. Check the signed original.');
  const note = 'Recorded terms only. Refer to the signed original for signatures.';
  const status = entry.status === 'Valid' ? 'Recorded' : entry.status;
  return { ...list(saved), message: entry.record.consentId + ' · ' + status, document: { text: entry.text, note } };
}

function revoke(dataDir: string, body: ReviewBody, today: string, saved: Saved) {
  const { record } = selected(saved, body);
  if (body['confirmRevoke'] !== true) fail('INVALID_INPUT', 'Verify the request to revoke this record.');
  if (saved.ids.filter(id => id === record.consentId).length !== 1) {
    fail('INVALID_INPUT', 'This older consent ID covers several entries. Review the original records before revocation.');
  }
  revokeConsent(dataDir, {
    firmId: record.firmId, clientId: record.clientId, consentId: record.consentId, revokedAt: today,
  }, saved.head);
  return { ...list(history(dataDir, body, today)), message: 'Consent revoked. ' + record.consentId };
}

function preview(body: ReviewBody, saved: Saved) {
  const kind = body['action'] === 'record' ? body['kind'] : body['action'];
  if (kind !== 'use' && kind !== 'disclose') fail('INVALID_INPUT', 'Choose a separate use or disclosure consent.');
  const { consent, reviewScope } = paperConsent(body, kind);
  const generated = generate7216Consent(consent, 'text');
  const text = String(generated.content);
  const id = generated.consentId;
  const reviewId = sha256Hex(JSON.stringify([saved.head, consent, reviewScope, text]));
  const document = { reviewId, kind, text, joint: Boolean(consent.spouseName), note: generated.warnings.join(' ') };
  return { document, id, consent, reviewScope };
}

function recordPaper(dataDir: string, body: ReviewBody, today: string, saved: Saved) {
  const { document, id, consent, reviewScope } = preview(body, saved);
  if (document.reviewId !== body['reviewId']) fail('INVALID_INPUT', 'The consent or ledger changed. Preview the current terms again.');
  if (saved.ids.includes(id)) {
    fail('INVALID_INPUT', 'This consent ID was already recorded. Review the saved terms. A renewal needs a distinct document.');
  }
  const input = evidence(body, consent, today);
  recordSignedConsent(dataDir, input, { scope: reviewScope, head: saved.head });
  return { ...list(history(dataDir, body, today)), message: 'Recorded evidence of signed paper consent. ' + id + ' · No information was sent.' };
}

/** The workstation supplies its own local day. A caller cannot backdate a review. */
export function reviewDate(now: Date = new Date()) {
  if (!Number.isFinite(now.getTime())) fail('INVALID_INPUT', 'Check the workstation date.');
  return [String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

function assertReviewable(body: ReviewBody) {
  assertSafeComplianceInput(body);
  if (body['includesUnmaskedSsn'] || body['unmaskedSsnAuthorized'] || body['entireReturn']) {
    fail('INVALID_INPUT', 'Only a limited, masked disclosure can be checked here.');
  }
}

/** Review the exact selected disclosure or a separately prepared paper record. */
export function reviewConsent(dataDir: string, body: ReviewBody, now: Date = new Date()) {
  assertReviewable(body);
  const today = reviewDate(now);
  if (body['action'] === 'check') return check(dataDir, body, today);
  const saved = history(dataDir, body, today);
  switch (body['action']) {
    case 'records': return list(saved);
    case 'copy': return copy(saved, body);
    case 'revoke': return revoke(dataDir, body, today, saved);
    case 'record': return recordPaper(dataDir, body, today, saved);
    default: {
      const { document, id } = preview(body, saved);
      return { document, message: 'Paper draft · ' + id + ' · Review the full copy below.' };
    }
  }
}
