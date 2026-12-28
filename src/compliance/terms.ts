/**
 * Decoupled Terms of Use Clickwrap & Tamper-Evident Local Acceptance Record.
 * Locked Legal Boundary: Phase 1 is strictly IRS Software Developer only
 * (zero taxpayer PII ever transmitted to Infinite Systems LLC servers).
 */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import { ensureSafeDir, readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';

/** Constant `TERMS_VERSION`. */
export const TERMS_VERSION = '2026-12-28.1';
/** Constant `TERMS_ENTITY`. */
export const TERMS_ENTITY = 'Infinite Systems LLC';

/** Constant `BUNDLED_TERMS_TEXT`. */
export const BUNDLED_TERMS_TEXT = [
  'SOVEREIGN TAX PREP — TERMS OF USE & DISCLAIMER (INFINITE SYSTEMS LLC)',
  `Terms Version: ${TERMS_VERSION}`,
  '',
  '1. PHASE 1 IRS SOFTWARE DEVELOPER BOUNDARY (ZERO TELEMETRY / ZERO PII HOSTING):',
  'Sovereign Tax Prep operates 100% locally. Infinite Systems LLC acts strictly as a Phase 1',
  'IRS Software Developer and never collects, hosts, transmits, or possesses taxpayer PII.',
  'Electronic filing transmission occurs solely through your CPA firm EFIN/transmitter or a',
  'licensed third-party MeF transmitter gateway that you configure.',
  '',
  '2. INFINITE SYSTEMS SOURCE-AVAILABLE LICENSE 1.0 & ZERO LIABILITY CAP ($0):',
  'This software is licensed under the Infinite Systems Source-Available License 1.0.',
  'You may view, download, clone, and audit the source for security review, verification of tax math,',
  'and personal non-commercial evaluation. Production, commercial, business, or client-facing use',
  'requires a Commercial License from Infinite Systems LLC (https://infinitesystems.org).',
  'This software is provided by Infinite Systems LLC strictly "AS IS", without warranty of any kind,',
  'express or implied. To the maximum extent permitted by law, Infinite Systems LLC total aggregate',
  'liability for any claim arising out of or relating to this software is capped at $0 USD.',
  '',
  '3. NOT TAX, ACCOUNTING, OR LEGAL ADVICE:',
  'Sovereign Tax Prep is a deterministic local calculation and formatting tool. It does not provide',
  'tax, accounting, or legal advice. You (and, where applicable, your CPA or licensed preparer) are',
  'solely responsible for reviewing every line, election, schedule, and XML element before filing.',
  '',
  '4. B2B & CPA FIRM INDEMNIFICATION:',
  'If you use this software on behalf of a business, accounting practice, or CPA firm, that entity agrees',
  'to defend, indemnify, and hold harmless Infinite Systems LLC and its principals from third-party claims,',
  'penalties, or damages arising from client engagements, filings, or configuration choices.',
  '',
  '5. UPDATES & DECOUPLED TERMS VERSIONING:',
  'Your acceptance covers this software and subsequent code updates unless these Terms themselves change.',
  'Any change to these Terms changes the SHA-256 hash and requires fresh click-to-accept before unlocking.',
].join('\n');

/** Type `TermsAcceptanceRecord`. */
export interface TermsAcceptanceRecord {
  readonly schemaVersion: '1.0.0';
  readonly entity: typeof TERMS_ENTITY;
  readonly termsVersion: string;
  readonly termsHash: string;
  readonly acceptedBy: string;
  readonly firmOrOrganization: string;
  readonly acceptedAt: string;
  readonly recordHash: string;
}

/** Type `TermsStatus`. */
export interface TermsStatus {
  readonly accepted: boolean;
  readonly currentTermsVersion: string;
  readonly currentTermsHash: string;
  readonly record: TermsAcceptanceRecord | null;
  readonly reason: 'accepted' | 'not_accepted' | 'terms_changed' | 'tampered';
}

/** Operation `computeTermsHash`. */
export function computeTermsHash(text: string = BUNDLED_TERMS_TEXT): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function hashRecord(record: Omit<TermsAcceptanceRecord, 'recordHash'>): string {
  const payload = JSON.stringify(record);
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

function acceptancePath(dataDir: string): string {
  return join(ensureSafeDir(dataDir), 'terms-acceptance.json');
}

/** Operation `recordTermsAcceptance`. */
export function recordTermsAcceptance(
  dataDir: string,
  input: { readonly acceptedBy: string; readonly firmOrOrganization?: string; readonly accepted: boolean },
): TermsAcceptanceRecord {
  if (!input.accepted) {
    fail('TERMS_NOT_ACCEPTED', 'Explicit click-to-accept confirmation is required to unlock Sovereign Tax Prep.');
  }
  const acceptedBy = input.acceptedBy.trim();
  if (acceptedBy.length === 0) {
    fail('INVALID_INPUT', 'acceptedBy name is required to record Terms acceptance.');
  }
  const base: Omit<TermsAcceptanceRecord, 'recordHash'> = {
    schemaVersion: '1.0.0',
    entity: TERMS_ENTITY,
    termsVersion: TERMS_VERSION,
    termsHash: computeTermsHash(),
    acceptedBy,
    firmOrOrganization: (input.firmOrOrganization ?? '').trim(),
    acceptedAt: new Date().toISOString(),
  };
  const record: TermsAcceptanceRecord = { ...base, recordHash: hashRecord(base) };
  writeJsonAtomic(acceptancePath(dataDir), record);
  return record;
}

/** Operation `checkTermsStatus`. */
export function checkTermsStatus(dataDir: string): TermsStatus {
  const currentTermsHash = computeTermsHash();
  const record = readJsonFileOrNull(acceptancePath(dataDir)) as TermsAcceptanceRecord | null;
  if (!record) {
    return { accepted: false, currentTermsVersion: TERMS_VERSION, currentTermsHash, record: null, reason: 'not_accepted' };
  }
  const { recordHash, ...rest } = record;
  if (hashRecord(rest) !== recordHash) {
    return { accepted: false, currentTermsVersion: TERMS_VERSION, currentTermsHash, record, reason: 'tampered' };
  }
  if (record.termsHash !== currentTermsHash || record.termsVersion !== TERMS_VERSION) {
    return { accepted: false, currentTermsVersion: TERMS_VERSION, currentTermsHash, record, reason: 'terms_changed' };
  }
  return { accepted: true, currentTermsVersion: TERMS_VERSION, currentTermsHash, record, reason: 'accepted' };
}

/** Operation `assertTermsAccepted`. */
export function assertTermsAccepted(dataDir: string): TermsAcceptanceRecord {
  const status = checkTermsStatus(dataDir);
  if (!status.accepted || !status.record) {
    fail('TERMS_NOT_ACCEPTED', `Terms of Use must be accepted (${status.reason}).`);
  }
  return status.record;
}
