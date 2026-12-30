/**
 * Consent status listing for the UI panel and CLI, plus the local gate audit log.
 * The audit log stores request metadata and the decision only, never return content.
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertContainedPath, assertNotSymlink, ensureSafeDir } from '../../storage/fs-atomic.ts';
import { isIsoDate } from '../documents/input-guards.ts';
import type { Consent7216Record, LedgerEntry } from './consent-record.ts';
import { canonicalJson } from './consent-record.ts';
import { loadLedger } from './consent-store.ts';
import { addDays, calendarDateOf } from './dates.ts';
import { evidenceProblem, type GateDecision, type GateRequest } from './consent-gate.ts';

/** Status badge for a consent. */
export type ConsentStatusBadge = 'Valid' | 'Expiring within 30 days' | 'Expired' | 'Revoked' | 'Review required';

/** One row of the per-client consents table. */
export interface ConsentStatusRow {
  readonly consentId: string;
  readonly kind: string;
  readonly purposeCode: string;
  readonly taxYears: readonly number[];
  readonly recipients: readonly string[];
  readonly signedDate: string;
  readonly expiresOn: string;
  readonly status: ConsentStatusBadge;
}

function badge(record: Consent7216Record, revoked: boolean, today: string, issue?: string): ConsentStatusBadge {
  if (revoked) return 'Revoked';
  if (issue) return 'Review required';
  if (!isIsoDate(record.expiresOn) || today > record.expiresOn) return 'Expired';
  return today >= addDays(record.expiresOn, -30) && today !== record.expiresOn ? 'Expiring within 30 days' : 'Valid';
}

function revokedSet(entries: readonly LedgerEntry[], firmId: string): Set<string> {
  const s = new Set<string>();
  for (const e of entries) {
    const p = e.payload;
    if (p.schema === 'sovereign.consent-7216-revocation.v1' && p.firmId === firmId) s.add(JSON.stringify([p.clientId, p.consentId]));
  }
  return s;
}

/** Scoped record details for the panel. The caller projects only metadata unless a copy was requested. */
export function consentHistory(entries: readonly LedgerEntry[], firmId: string, clientId: string | undefined, today: string) {
  const revoked = revokedSet(entries, firmId);
  return entries.flatMap(e => {
    const record = e.payload;
    if (record.schema !== 'sovereign.consent-7216.v1' || record.firmId !== firmId) return [];
    if (clientId !== undefined && record.clientId !== clientId) return [];
    const withdrawn = revoked.has(JSON.stringify([record.clientId, record.consentId]));
    const text = e.displayedText;
    const problem = evidenceProblem({ record, text }, today);
    const status = badge(record, withdrawn, today, problem);
    return [{ record, sequence: e.seq, text, status, problem }];
  });
}

/** List consent status rows for a firm (optionally one client) as of `now`. */
export function listConsentStatus(dataDir: string, firmId: string, clientId: string | undefined, now: string): { integrityOk: boolean; rows: ConsentStatusRow[] } {
  const ledger = loadLedger(dataDir);
  if (!ledger.integrityOk) return { integrityOk: false, rows: [] };
  const today = calendarDateOf(now) ?? '';
  const rows: ConsentStatusRow[] = [];
  for (const { record: r, status } of consentHistory(ledger.entries, firmId, clientId, today)) {
    rows.push({
      consentId: r.consentId,
      kind: r.kind,
      purposeCode: r.purposeCode,
      taxYears: r.taxYears,
      recipients: r.recipients,
      signedDate: r.signers[0]?.signedDate ?? '',
      expiresOn: r.expiresOn,
      status,
    });
  }
  return { integrityOk: true, rows };
}

/** Append a gate decision to the local audit log (request metadata only, no return content). */
export function appendGateAudit(dataDir: string, req: GateRequest, decision: GateDecision): void {
  const dir = ensureSafeDir(join(dataDir, 'compliance'));
  const path = assertContainedPath(dir, join(dir, 'gate-audit.jsonl'));
  assertNotSymlink(path);
  const line = canonicalJson({
    firmId: req.firmId, clientId: req.clientId, taxYear: req.taxYear, provider: req.provider,
    purposeCode: req.purposeCode, endpointHost: req.endpointHost, now: req.now,
    allowed: decision.allowed, reason: decision.reason,
    consentId: decision.allowed ? decision.consentId ?? null : null,
  });
  appendFileSync(path, line + '\n', { encoding: 'utf8', mode: 0o600 });
}
