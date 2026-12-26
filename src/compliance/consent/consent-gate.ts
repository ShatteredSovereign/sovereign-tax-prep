/**
 * Consent7216Gate: deterministic, fail-closed runtime guard for disclosures of taxpayer return
 * information to cloud / BYOK AI providers (IRC section 7216; Treas. Reg. section 301.7216-3;
 * Rev. Proc. 2013-14). Local-only processing (deterministic rules, or a local model on a loopback
 * endpoint) passes without consent. There is no bypass flag.
 */
import { isIsoDate } from '../documents/input-guards.ts';
import type { TaxpayerKind } from '../documents/types.ts';
import { mandatoryPlan, offshoreStatementFor, verifyMandatoryBlocks } from '../documents/mandatory-blocks.ts';
import {
  ELECTRONIC_SIGNATURE_METHODS, displayedTextHash,
  type Consent7216Record, type ConsentSigner, type LedgerEntry,
} from './consent-record.ts';
import { loadLedger } from './consent-store.ts';
import { calendarDateOf } from './dates.ts';
import { isLoopbackHost, lookupProvider, normalizeRecipient, type ProviderDescriptor } from './providers.ts';

/** Gate request. `containsTaxpayerReturnInfo` defaults to true (fail closed) when omitted. */
export interface GateRequest {
  readonly firmId: string;
  readonly clientId: string;
  readonly taxpayerKind: TaxpayerKind;
  readonly taxYear: number;
  readonly provider: string;
  readonly purposeCode: string;
  readonly containsTaxpayerReturnInfo?: boolean;
  readonly includesUnmaskedSsn?: boolean;
  readonly endpointHost: string;
  readonly downstreamRecipients?: readonly string[];
  /** True when no model is called at all (deterministic rules only). */
  readonly deterministicOnly?: boolean;
  readonly now: string;
}

/** Denial reasons. */
export type GateDenyReason =
  | 'no-consent' | 'consent-expired' | 'consent-revoked' | 'missing-signature' | 'missing-date'
  | 'invalid-signature-method' | 'wrong-tax-year' | 'wrong-client' | 'recipient-not-covered'
  | 'purpose-not-covered' | 'use-consent-not-sufficient' | 'altered-consent-text'
  | 'mandatory-language-mismatch' | 'not-affirmative' | 'copy-not-provided' | 'ssn-offshore-blocked'
  | 'record-integrity-failure' | 'unknown-provider' | 'invalid-request';

/** Gate decision. */
export type GateDecision =
  | { readonly allowed: true; readonly reason: 'local-only' | 'no-taxpayer-return-info' | 'valid-consent'; readonly consentId?: string }
  | { readonly allowed: false; readonly reason: GateDenyReason };

interface Candidate { readonly record: Consent7216Record; readonly text: string | undefined }

const deny = (reason: GateDenyReason): GateDecision => ({ allowed: false, reason });

function isConsent(e: LedgerEntry): boolean {
  return e.payload.schema === 'sovereign.consent-7216.v1';
}

function isNoModelProvider(provider: unknown): boolean {
  return provider === undefined || provider === 'none' || provider === 'deterministic';
}

function localDecision(req: GateRequest): GateDecision | undefined {
  // deterministicOnly is honored only when no model provider is named, so the flag cannot
  // wave a cloud provider through (fail closed).
  if (req.deterministicOnly === true) return isNoModelProvider(req.provider) ? { allowed: true, reason: 'local-only' } : undefined;
  const p = lookupProvider(req.provider);
  if (p?.locality === 'local' && isLoopbackHost(req.endpointHost)) return { allowed: true, reason: 'local-only' };
  return undefined;
}

function validRequest(req: GateRequest): boolean {
  const strings = [req.firmId, req.clientId, req.purposeCode, req.provider];
  if (!strings.every((s) => typeof s === 'string' && s.trim().length > 0)) return false;
  if (!Number.isInteger(req.taxYear)) return false;
  return calendarDateOf(req.now) !== undefined;
}

function methodProblem(record: Consent7216Record, s: ConsentSigner): boolean {
  if (s.prefilled === true && record.medium === 'electronic') return true;
  if (record.medium === 'paper') return s.signatureMethod !== 'handwritten';
  if (!ELECTRONIC_SIGNATURE_METHODS.has(s.signatureMethod)) return true;
  const needsLength = s.signatureMethod === 'typed-pin' || s.signatureMethod === 'typed-shared-secret';
  return needsLength && s.name.trim().length < 5;
}

function signerProblem(record: Consent7216Record, s: ConsentSigner): GateDenyReason | undefined {
  if (typeof s.name !== 'string' || s.name.trim().length === 0) return 'missing-signature';
  if (!isIsoDate(s.signedDate)) return 'missing-date';
  return methodProblem(record, s) ? 'invalid-signature-method' : undefined;
}

function signatureProblem(record: Consent7216Record): GateDenyReason | undefined {
  const signers: readonly ConsentSigner[] = Array.isArray(record.signers) ? record.signers : [];
  const primary = signers.find((s) => s.role === 'taxpayer' || s.role === 'authorized-signer');
  const spouse = signers.find((s) => s.role === 'spouse');
  if (primary === undefined) return 'missing-signature';
  if (record.jointReturn && spouse === undefined) return 'missing-signature';
  const required = record.jointReturn && spouse !== undefined ? [primary, spouse] : [primary];
  const problems = required.map((s) => signerProblem(record, s));
  return problems.find((p) => p !== undefined);
}

function affirmativeProblem(record: Consent7216Record): GateDenyReason | undefined {
  if (record.selectionsPrechecked === true) return 'not-affirmative';
  const narrowException = record.kind === 'disclose' && record.mandatoryVariant === '5.04(1)(b)';
  if (record.conditionedOnPreparationServices === true && !narrowException) return 'not-affirmative';
  const anyAffirmed = record.signers.some((s) => Array.isArray(s.affirmativeSelections) && s.affirmativeSelections.length > 0);
  return anyAffirmed ? undefined : 'not-affirmative';
}

function offshoreStatementIn(r: Consent7216Record): string | undefined {
  if (!r.offshorePossible || r.kind !== 'disclose') return undefined;
  return offshoreStatementFor(r.includesUnmaskedSsn && r.offshoreSafeguardAttested);
}

function textProblem(c: Candidate): GateDenyReason | undefined {
  if (typeof c.text !== 'string') return 'altered-consent-text';
  if (displayedTextHash(c.text) !== c.record.displayedTextSha256) return 'altered-consent-text';
  if (c.record.taxpayerKind !== 'form1040') return undefined;
  const plan = mandatoryPlan(c.record.mandatoryVariant, offshoreStatementIn(c.record));
  return verifyMandatoryBlocks(c.text, plan) ? undefined : 'mandatory-language-mismatch';
}

function recipientProblem(record: Consent7216Record, provider: ProviderDescriptor, req: GateRequest): GateDenyReason | undefined {
  const named = new Set(record.recipients.map((r) => normalizeRecipient(r)));
  const needed = [...provider.recipientNames];
  if (provider.id === 'openrouter') {
    const downstream = req.downstreamRecipients ?? [];
    // OpenRouter forwards to a downstream model provider; an omitted or empty list cannot prove
    // that recipient was named on the consent (FM-C5), so deny.
    if (!Array.isArray(downstream) || downstream.length === 0) return 'recipient-not-covered';
    needed.push(...downstream.map(String));
  }
  return needed.every((n) => named.has(normalizeRecipient(n))) ? undefined : 'recipient-not-covered';
}

function revokedIds(entries: readonly LedgerEntry[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const e of entries) {
    if (e.payload.schema === 'sovereign.consent-7216-revocation.v1') ids.add((e.payload).consentId);
  }
  return ids;
}

function ssnProblem(c: Candidate, provider: ProviderDescriptor, req: GateRequest): GateDenyReason | undefined {
  if (req.includesUnmaskedSsn !== true) return undefined;
  const r = c.record;
  if (!r.includesUnmaskedSsn && !r.unmaskedSsnAuthorized) return 'ssn-offshore-blocked';
  if (r.taxpayerKind === 'form1040' && provider.offshorePossible && !r.offshoreSafeguardAttested) return 'ssn-offshore-blocked';
  return undefined;
}

interface EvalContext {
  readonly provider: ProviderDescriptor;
  readonly req: GateRequest;
  readonly revoked: ReadonlySet<string>;
  readonly today: string;
}

function evaluateCandidate(c: Candidate, ctx: EvalContext): GateDecision {
  const r = c.record;
  const checks: ReadonlyArray<GateDenyReason | undefined> = [
    signatureProblem(r),
    affirmativeProblem(r),
    textProblem(c),
    r.copyProvidedToTaxpayer ? undefined : 'copy-not-provided',
    recipientProblem(r, ctx.provider, ctx.req),
    r.purposeCode === ctx.req.purposeCode ? undefined : 'purpose-not-covered',
    ctx.revoked.has(r.consentId) ? 'consent-revoked' : undefined,
    isIsoDate(r.expiresOn) && ctx.today <= r.expiresOn ? undefined : 'consent-expired',
    ssnProblem(c, ctx.provider, ctx.req),
  ];
  const problem = checks.find((x) => x !== undefined);
  return problem === undefined ? { allowed: true, reason: 'valid-consent', consentId: r.consentId } : deny(problem);
}

function noCandidateReason(all: readonly Candidate[], req: GateRequest): GateDenyReason {
  const sameFirm = all.filter((c) => c.record.firmId === req.firmId);
  const sameClient = sameFirm.filter((c) => c.record.clientId === req.clientId);
  if (sameClient.length > 0) return sameClient.some((c) => c.record.kind === 'disclose') ? 'wrong-tax-year' : 'use-consent-not-sufficient';
  return sameFirm.length > 0 ? 'wrong-client' : 'no-consent';
}

function coversYear(record: Consent7216Record, taxYear: number): boolean {
  return record.kind === 'disclose' && Array.isArray(record.taxYears) && record.taxYears.includes(taxYear);
}

function evaluateCloud(req: GateRequest, dataDir: string, provider: ProviderDescriptor): GateDecision {
  const ledger = loadLedger(dataDir);
  if (!ledger.integrityOk) return deny('record-integrity-failure');
  const all: Candidate[] = ledger.entries.filter(isConsent).map((e) => ({ record: e.payload as Consent7216Record, text: e.displayedText }));
  const mine = all.filter((c) => c.record.firmId === req.firmId && c.record.clientId === req.clientId);
  const disclosures = mine.filter((c) => coversYear(c.record, req.taxYear));
  if (disclosures.length === 0) {
    if (mine.some((c) => c.record.kind === 'disclose')) return deny('wrong-tax-year');
    return deny(noCandidateReason(all, req));
  }
  const ctx: EvalContext = { provider, req, revoked: revokedIds(ledger.entries), today: calendarDateOf(req.now) ?? '' };
  const decisions = disclosures.map((c) => evaluateCandidate(c, ctx));
  return decisions.find((d) => d.allowed) ?? decisions.at(-1) ?? deny('no-consent');
}

/**
 * Evaluate whether a model call may proceed. Fail closed: any malformed request, unknown provider,
 * missing/invalid/expired/revoked consent, or ledger integrity failure denies the disclosure.
 */
export function evaluateConsent7216Gate(req: GateRequest, dataDir: string): GateDecision {
  if (typeof (req as unknown) !== 'object' || (req as unknown) === null) return deny('invalid-request');
  const local = localDecision(req);
  if (local !== undefined) return local;
  const provider = lookupProvider(req.provider);
  if (provider === undefined) return deny('unknown-provider');
  if (!validRequest(req)) return deny('invalid-request');
  if (req.containsTaxpayerReturnInfo === false) return { allowed: true, reason: 'no-taxpayer-return-info' };
  return evaluateCloud(req, dataDir, provider);
}
