/**
 * Record signed section 7216 consents, revocations, and engagement-letter acceptances in the local ledger.
 * Recording never signs anything: signer names, dates, and affirmative selections must come from the signer.
 */
import { fail } from '../../core/errors.ts';
import { generate7216Consent, type GeneratedConsent } from '../documents/generate-consent.ts';
import { assertSafeComplianceInput, isIsoDate, MAX_DATE_LENGTH, MAX_DISPLAYED_TEXT_LENGTH, MAX_ID_LENGTH, MAX_TIMESTAMP_LENGTH, requireText } from '../documents/input-guards.ts';
import type { Consent7216Input } from '../documents/types.ts';
import {
  computeExpiresOn, displayedTextHash,
  type Consent7216Record, type ConsentRevocation, type ConsentSigner, type EngagementAcceptance, type LedgerEntry,
} from './consent-record.ts';
import { appendLedgerEntry, loadLedger } from './consent-store.ts';

/** Input for recording a signed consent. */
export interface RecordSignedConsentInput {
  readonly consent: Consent7216Input;
  /** Exact text shown to and signed by the taxpayer; defaults to the regenerated canonical Markdown. */
  readonly displayedText?: string;
  readonly signers: readonly ConsentSigner[];
  readonly selectionsPrechecked?: boolean;
  readonly copyProvidedToTaxpayer: boolean;
  readonly unmaskedSsnAuthorized?: boolean;
  readonly recordedAt: string;
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function normalizeSigners(signers: unknown): ConsentSigner[] {
  if (!Array.isArray(signers)) fail('INVALID_INPUT', 'signers must be an array');
  return signers.map((raw: unknown, i) => {
    if (raw === null || typeof raw !== 'object') fail('INVALID_INPUT', `signers[${String(i)}] must be an object`);
    const s = raw as Record<string, unknown>;
    const rawSel = s['affirmativeSelections'];
    const selections = Array.isArray(rawSel) ? rawSel.filter((x): x is string => typeof x === 'string') : [];
    return {
      role: str(s['role'], 'taxpayer') as ConsentSigner['role'],
      name: str(s['name'], ''),
      signatureMethod: str(s['signatureMethod'], ''),
      prefilled: s['prefilled'] === true,
      signedDate: str(s['signedDate'], ''),
      capturedAt: str(s['capturedAt'], ''),
      affirmativeSelections: selections,
    };
  });
}

/** Only the paper-review workflow supplies a verified preview and a current ledger version. */
interface PaperReview { readonly scope: string; readonly head: string }

function shownTerms(input: RecordSignedConsentInput, review?: PaperReview) {
  const generated: GeneratedConsent = generate7216Consent(input.consent, review ? 'text' : 'markdown');
  const expected = String(generated.content);
  const displayedText = input.displayedText ?? expected;
  if (typeof displayedText !== 'string' || displayedText.length === 0) fail('INVALID_INPUT', 'displayedText must be non-empty text');
  if (displayedText.length > MAX_DISPLAYED_TEXT_LENGTH) fail('INVALID_INPUT', 'displayedText exceeds 1 MiB');
  return { generated, displayedText, expected };
}

/** Record a signed consent and return the ledger entry. */
export function recordSignedConsent(dataDir: string, input: RecordSignedConsentInput, review?: PaperReview): LedgerEntry {
  assertSafeComplianceInput(input);
  const { generated, displayedText, expected } = shownTerms(input, review);
  const signers = normalizeSigners(input.signers);
  const c = input.consent;
  const record: Consent7216Record = {
    schema: 'sovereign.consent-7216.v1',
    consentId: generated.consentId,
    firmId: c.firm.firmId,
    clientId: c.clientId,
    taxpayerKind: c.taxpayerKind,
    kind: c.kind,
    purposeCode: c.purposeCode,
    recipients: generated.recipientNames,
    taxYears: [...new Set(c.taxYears)].sort((a, b) => a - b),
    documentId: generated.documentId,
    templateVersion: generated.templateVersion,
    displayedTextSha256: displayedTextHash(displayedText),
    expectedTextSha256: displayedTextHash(expected),
    selectionItemIds: generated.selectionItemIds,
    reviewScope: review?.scope,
    mandatoryVariant: generated.mandatoryVariant,
    medium: c.medium,
    signers,
    jointReturn: typeof c.spouseName === 'string' && c.spouseName.trim().length > 0,
    selectionsPrechecked: input.selectionsPrechecked === true,
    conditionedOnPreparationServices: c.conditionedOnPreparationServices === true,
    ...(c.durationEndDate !== undefined && isIsoDate(c.durationEndDate) ? { durationEndDate: c.durationEndDate } : {}),
    expiresOn: computeExpiresOn(c.durationEndDate, signers),
    copyProvidedToTaxpayer: input.copyProvidedToTaxpayer,
    includesUnmaskedSsn: c.includesUnmaskedSsn,
    unmaskedSsnAuthorized: input.unmaskedSsnAuthorized === true,
    offshorePossible: c.offshorePossible,
    offshoreSafeguardAttested: c.offshoreSafeguardAttested === true,
    recordedAt: requireText(input.recordedAt, 'recordedAt', MAX_TIMESTAMP_LENGTH),
  };
  return appendLedgerEntry(dataDir, record, displayedText, review?.head);
}

/** Append a revocation for a recorded consent. */
export function revokeConsent(dataDir: string, input: { firmId: string; clientId: string; consentId: string; revokedAt: string; reason?: string }, head?: string): LedgerEntry {
  assertSafeComplianceInput(input);
  const revocation: ConsentRevocation = {
    schema: 'sovereign.consent-7216-revocation.v1',
    consentId: requireText(input.consentId, 'consentId', 100),
    firmId: requireText(input.firmId, 'firmId', MAX_ID_LENGTH),
    clientId: requireText(input.clientId, 'clientId', MAX_ID_LENGTH),
    revokedAt: requireText(input.revokedAt, 'revokedAt', MAX_TIMESTAMP_LENGTH),
    reason: typeof input.reason === 'string' ? input.reason.slice(0, 1000) : '',
  };
  const matches = loadLedger(dataDir).entries.map(e => e.payload).filter(p =>
    p.schema !== 'sovereign.engagement-acceptance.v1' && p.firmId === revocation.firmId &&
    p.clientId === revocation.clientId && p.consentId === revocation.consentId);
  if (!matches.some(p => p.schema === 'sovereign.consent-7216.v1')) fail('INVALID_INPUT', 'No recorded consent for this client and firm.');
  if (matches.some(p => p.schema === 'sovereign.consent-7216-revocation.v1')) fail('INVALID_INPUT', 'This consent was already revoked.');
  return appendLedgerEntry(dataDir, revocation, undefined, head);
}

/** Record an engagement-letter acceptance (tracking only; never a section 7216 consent). */
export function recordEngagementAcceptance(dataDir: string, input: { firmId: string; clientId: string; documentId: string; signedDate: string }): LedgerEntry {
  assertSafeComplianceInput(input);
  const acceptance: EngagementAcceptance = {
    schema: 'sovereign.engagement-acceptance.v1',
    firmId: requireText(input.firmId, 'firmId', MAX_ID_LENGTH),
    clientId: requireText(input.clientId, 'clientId', MAX_ID_LENGTH),
    documentId: requireText(input.documentId, 'documentId', MAX_ID_LENGTH),
    signedDate: requireText(input.signedDate, 'signedDate', MAX_DATE_LENGTH),
  };
  return appendLedgerEntry(dataDir, acceptance);
}
