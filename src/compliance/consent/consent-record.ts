/**
 * Signed IRC section 7216 consent records: creation, canonical hashing, and the append-only hash chain.
 * The exact displayed consent text is stored beside the record (not inside the chain hash) so that a later
 * edit of the stored text is detected as altered-consent-text, while edits to record fields break the
 * record hash / chain and are detected as record-integrity-failure.
 */
import { canonicalizeText } from '../documents/canonical.ts';
import { isIsoDate } from '../documents/input-guards.ts';
import type { ConsentKind, MandatoryVariant, TaxpayerKind } from '../documents/types.ts';
import { sha256Hex } from '../documents/verbatim.ts';
import { addOneYear } from './dates.ts';

/** Signature methods (paper handwritten; electronic per Rev. Proc. 2013-14 section 6.02). */
export type SignatureMethod = 'handwritten' | 'typed-name' | 'typed-pin' | 'typed-shared-secret';

/** Electronic signature methods permitted by Rev. Proc. 2013-14 section 6.02. */
export const ELECTRONIC_SIGNATURE_METHODS: ReadonlySet<string> = new Set(['typed-name', 'typed-pin', 'typed-shared-secret']);

/** Signer entry on a consent record. */
export interface ConsentSigner {
  readonly role: 'taxpayer' | 'spouse' | 'authorized-signer';
  readonly name: string;
  readonly signatureMethod: string;
  /** True when the signature field was prefilled by software or a click accepted a prefilled value (invalid electronically). */
  readonly prefilled?: boolean;
  readonly signedDate: string;
  readonly capturedAt: string;
  /** Item ids affirmatively checked by this signer; never pre-checked. */
  readonly affirmativeSelections: readonly string[];
}

/** Stored signed consent record. */
export interface Consent7216Record {
  readonly schema: 'sovereign.consent-7216.v1';
  readonly consentId: string;
  readonly firmId: string;
  readonly clientId: string;
  readonly taxpayerKind: TaxpayerKind;
  readonly kind: ConsentKind;
  readonly purposeCode: string;
  readonly recipients: readonly string[];
  readonly taxYears: readonly number[];
  readonly documentId: string;
  readonly templateVersion: string;
  readonly displayedTextSha256: string;
  /** Independently regenerated document, separate from the presented copy. */
  readonly expectedTextSha256?: string;
  /** Each required signer must affirm the actual selections offered on the document. */
  readonly selectionItemIds?: readonly string[];
  /** For reviewed paper records, bind declared information and purpose to the proposed recipient. */
  readonly reviewScope?: string;
  readonly mandatoryVariant: MandatoryVariant;
  readonly medium: 'paper' | 'electronic';
  readonly signers: readonly ConsentSigner[];
  readonly jointReturn: boolean;
  /** True when the selection was presented pre-checked or opt-out style (invalid). */
  readonly selectionsPrechecked?: boolean;
  /** True when the taxpayer was told preparation services depend on signing (invalid unless the narrow preparer exception applies). */
  readonly conditionedOnPreparationServices?: boolean;
  readonly durationEndDate?: string;
  readonly expiresOn: string;
  readonly copyProvidedToTaxpayer: boolean;
  readonly includesUnmaskedSsn: boolean;
  readonly unmaskedSsnAuthorized: boolean;
  readonly offshorePossible: boolean;
  readonly offshoreSafeguardAttested: boolean;
  readonly recordedAt: string;
}

/** Revocation entry appended to the ledger. */
export interface ConsentRevocation {
  readonly schema: 'sovereign.consent-7216-revocation.v1';
  readonly consentId: string;
  readonly firmId: string;
  readonly clientId: string;
  readonly revokedAt: string;
  readonly reason: string;
}

/** Engagement-letter acceptance entry: recorded for engagement tracking only, never treated as consent (FM-C2). */
export interface EngagementAcceptance {
  readonly schema: 'sovereign.engagement-acceptance.v1';
  readonly firmId: string;
  readonly clientId: string;
  readonly documentId: string;
  readonly signedDate: string;
}

/** Ledger entry wrapper with hash chain links. */
export interface LedgerEntry {
  readonly seq: number;
  readonly payload: Consent7216Record | ConsentRevocation | EngagementAcceptance;
  readonly displayedText?: string;
  readonly prevRecordSha256: string;
  readonly recordSha256: string;
}

/** Genesis hash for the first ledger entry. */
export const LEDGER_GENESIS = '0'.repeat(64);

/** Deterministic canonical JSON (sorted keys, undefined omitted). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).filter((k) => rec[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(rec[k])).join(',') + '}';
}

/** Compute the chain hash of an entry (payload + displayed text + previous link + seq). */
export function computeEntryHash(entry: Omit<LedgerEntry, 'recordSha256'>): string {
  // displayedText is intentionally excluded: it is bound by payload.displayedTextSha256, so an edit to
  // the stored text is reported as altered-consent-text, while edits to record fields break the chain.
  return sha256Hex(canonicalJson({
    seq: entry.seq,
    payload: entry.payload,
    prevRecordSha256: entry.prevRecordSha256,
  }));
}

/** Hash of the canonical displayed consent text. */
export function displayedTextHash(text: string): string {
  return sha256Hex(canonicalizeText(text).trim() + '\n');
}

/** Compute expiresOn: explicit duration end date, else the latest signer date plus one year. */
export function computeExpiresOn(durationEndDate: string | undefined, signers: readonly ConsentSigner[]): string {
  if (durationEndDate !== undefined && isIsoDate(durationEndDate)) return durationEndDate;
  const dates = signers.map((s) => s.signedDate).filter((d) => isIsoDate(d)).sort();
  const last = dates[dates.length - 1];
  return last === undefined ? '' : addOneYear(last);
}
