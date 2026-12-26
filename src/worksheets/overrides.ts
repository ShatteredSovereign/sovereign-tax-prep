/**
 * Governed Override validation, Partner Review workflow, DAG cycle detection,
 * and ProSystem-style Override Report / CSV generation.
 */
import { createHash } from 'node:crypto';
import { fail } from '../core/errors.ts';
import { assertCents, formatUsd, type Cents } from '../core/money.ts';
import { neutralizeSpreadsheetCell, sanitizeText } from '../core/sanitizer.ts';
import type { TaxDiagnostic } from '../federal/types.ts';
import type {
  CalculationWorksheet,
  GovernedOverride,
  OverrideInput,
  OverrideReport,
  OverrideReportEntry,
  OverrideReviewStatus,
  PreparerRole,
} from './types.ts';

const VALID_ROLES: ReadonlySet<string> = new Set(['staff', 'senior', 'manager', 'partner', 'owner']);

/** Return true if role has partner/owner authority to approve or revert overrides. */
export function isPartnerRole(role: PreparerRole): boolean {
  return role === 'partner' || role === 'owner';
}

/** Assert that a preparer role string is valid. */
export function assertPreparerRole(role: string): PreparerRole {
  if (!VALID_ROLES.has(role)) {
    fail('INVALID_INPUT', `Invalid preparer role "${role}". Expected staff, senior, manager, partner, or owner.`);
  }
  return role as PreparerRole;
}

function buildOverrideId(worksheetId: string, timestamp: string, valueCents: Cents, reason: string): string {
  const hash = createHash('sha256')
    .update(`${worksheetId}|${timestamp}|${valueCents}|${reason}`)
    .digest('hex')
    .slice(0, 12);
  return `ovr_${hash}`;
}

function resolveInitialReviewState(
  role: PreparerRole,
  preparer: string,
  timestamp: string,
  autoApproveIfPartner: boolean,
): { reviewStatus: OverrideReviewStatus; reviewedBy?: string; reviewedAt?: string } {
  if (isPartnerRole(role) && autoApproveIfPartner) {
    return { reviewStatus: 'approved', reviewedBy: preparer, reviewedAt: timestamp };
  }
  return { reviewStatus: 'pending_partner_review' };
}

/**
 * Create a governed override for a calculation worksheet.
 * Staff, senior, and manager preparers may freely enter overrides (reason REQUIRED)
 * and are automatically flagged pending_partner_review.
 */
export function createGovernedOverride(
  worksheet: Pick<CalculationWorksheet, 'worksheetId' | 'formName' | 'lineNumber' | 'lineLabel' | 'ircCitation' | 'computedTotalCents'>,
  input: OverrideInput,
): GovernedOverride {
  const role = assertPreparerRole(input.preparerRole);
  const valueCents = assertCents(input.valueCents, 'override.valueCents');
  const reason = sanitizeText(input.reason);
  if (reason.length === 0) {
    fail('INVALID_INPUT', `Override on ${worksheet.formName} Line ${worksheet.lineNumber} requires a non-empty reason/citation note.`);
  }
  const preparer = sanitizeText(input.preparer);
  if (preparer.length === 0) {
    fail('INVALID_INPUT', 'Override requires a non-empty preparer name.');
  }
  const timestamp = input.timestamp ? sanitizeText(input.timestamp) : new Date().toISOString();
  const workstation = sanitizeText(input.workstation ?? 'local-workstation') || 'local-workstation';
  const ircCitation = sanitizeText(input.ircCitation ?? worksheet.ircCitation) || worksheet.ircCitation;
  const review = resolveInitialReviewState(role, preparer, timestamp, input.autoApproveIfPartner !== false);
  return {
    overrideId: buildOverrideId(worksheet.worksheetId, timestamp, valueCents, reason),
    worksheetId: worksheet.worksheetId,
    formName: worksheet.formName,
    lineNumber: worksheet.lineNumber,
    lineLabel: worksheet.lineLabel,
    valueCents,
    computedAtOverrideCents: worksheet.computedTotalCents,
    deltaCents: valueCents - worksheet.computedTotalCents,
    reason,
    ircCitation,
    preparer,
    preparerRole: role,
    workstation,
    timestamp,
    ...review,
  };
}

/** Approve a pending override. Restricted to partner/owner roles. */
export function approveOverride(
  override: GovernedOverride,
  reviewerName: string,
  reviewerRole: PreparerRole,
  timestamp = new Date().toISOString(),
): GovernedOverride {
  const role = assertPreparerRole(reviewerRole);
  if (!isPartnerRole(role)) {
    fail('INVALID_INPUT', `Role "${role}" cannot approve overrides; partner or owner role is required.`);
  }
  const reviewer = sanitizeText(reviewerName);
  if (reviewer.length === 0) {
    fail('INVALID_INPUT', 'Partner approval requires a non-empty reviewer name.');
  }
  return {
    ...override,
    reviewStatus: 'approved',
    reviewedBy: reviewer,
    reviewedAt: sanitizeText(timestamp),
  };
}

/** Revert an override back to the deterministic computed total. Restricted to partner/owner roles. */
export function revertOverride(
  override: GovernedOverride,
  reviewerName: string,
  reviewerRole: PreparerRole,
  timestamp = new Date().toISOString(),
): GovernedOverride {
  const role = assertPreparerRole(reviewerRole);
  if (!isPartnerRole(role)) {
    fail('INVALID_INPUT', `Role "${role}" cannot revert overrides; partner or owner role is required.`);
  }
  const reviewer = sanitizeText(reviewerName);
  if (reviewer.length === 0) {
    fail('INVALID_INPUT', 'Reverting an override requires a non-empty reviewer name.');
  }
  return {
    ...override,
    reviewStatus: 'reverted',
    reviewedBy: reviewer,
    reviewedAt: sanitizeText(timestamp),
  };
}

interface DfsState {
  readonly depMap: ReadonlyMap<string, readonly string[]>;
  readonly visiting: Set<string>;
  readonly visited: Set<string>;
  readonly trail: string[];
}

function visitDependencyNode(id: string, state: DfsState): void {
  if (state.visited.has(id)) return;
  if (state.visiting.has(id)) {
    const cycleStart = state.trail.indexOf(id);
    const cycle = [...state.trail.slice(Math.max(0, cycleStart)), id].join(' -> ');
    fail('INVALID_INPUT', `Circular worksheet dependency detected: ${cycle}`);
  }
  state.visiting.add(id);
  state.trail.push(id);
  for (const dep of state.depMap.get(id) ?? []) {
    visitDependencyNode(dep, state);
  }
  state.trail.pop();
  state.visiting.delete(id);
  state.visited.add(id);
}

/** Fail closed if any circular dependency exists in the worksheet DAG. */
export function detectCircularDependencies(
  nodes: readonly { readonly worksheetId: string; readonly dependsOn: readonly string[] }[],
): void {
  const depMap = new Map<string, readonly string[]>();
  for (const node of nodes) {
    depMap.set(node.worksheetId, node.dependsOn);
  }
  const state: DfsState = { depMap, visiting: new Set<string>(), visited: new Set<string>(), trail: [] };
  for (const node of nodes) {
    visitDependencyNode(node.worksheetId, state);
  }
}

/** Index active (non-reverted) overrides by worksheetId, keeping the latest per worksheet. */
export function indexActiveOverrides(overrides: readonly GovernedOverride[]): ReadonlyMap<string, GovernedOverride> {
  const active = new Map<string, GovernedOverride>();
  for (const ovr of overrides) {
    if (ovr.reviewStatus === 'reverted') {
      active.delete(ovr.worksheetId);
    } else {
      active.set(ovr.worksheetId, ovr);
    }
  }
  return active;
}

function toReportEntry(
  ovr: GovernedOverride,
  wsMap: ReadonlyMap<string, CalculationWorksheet>,
  activeIds: ReadonlySet<string>,
): OverrideReportEntry {
  const ws = wsMap.get(ovr.worksheetId);
  const computedTotalCents = ws ? ws.computedTotalCents : ovr.computedAtOverrideCents;
  const isActive = activeIds.has(ovr.overrideId) && ovr.reviewStatus !== 'reverted';
  return {
    overrideId: ovr.overrideId,
    worksheetId: ovr.worksheetId,
    formName: ovr.formName,
    lineNumber: ovr.lineNumber,
    lineLabel: ovr.lineLabel,
    computedTotalCents,
    overrideValueCents: ovr.valueCents,
    deltaCents: ovr.valueCents - computedTotalCents,
    reason: ovr.reason,
    ircCitation: ovr.ircCitation,
    preparer: ovr.preparer,
    preparerRole: ovr.preparerRole,
    workstation: ovr.workstation,
    timestamp: ovr.timestamp,
    reviewStatus: ovr.reviewStatus,
    ...(ovr.reviewedBy ? { reviewedBy: ovr.reviewedBy } : {}),
    ...(ovr.reviewedAt ? { reviewedAt: ovr.reviewedAt } : {}),
    active: isActive,
  };
}

function buildPreFileDiagnostics(entries: readonly OverrideReportEntry[]): readonly TaxDiagnostic[] {
  const diags: TaxDiagnostic[] = [];
  for (const entry of entries) {
    if (entry.active && entry.reviewStatus === 'pending_partner_review') {
      diags.push({
        severity: 'error',
        code: 'OVERRIDE_PENDING_PARTNER_REVIEW',
        message: `Pre-file block: ${entry.formName} Line ${entry.lineNumber} (${entry.lineLabel}) has an unapproved ${entry.preparerRole} override (${formatUsd(entry.overrideValueCents)} vs computed ${formatUsd(entry.computedTotalCents)}) by ${entry.preparer}. Partner approval or revert required before finalization/e-file.`,
      });
    }
  }
  return diags;
}

/** Build the ProSystem-style Partner Override Audit Report and Pre-File Diagnostics. */
export function buildOverrideReport(
  worksheets: readonly CalculationWorksheet[],
  history: readonly GovernedOverride[],
  generatedAt = new Date().toISOString(),
): OverrideReport {
  const wsMap = new Map<string, CalculationWorksheet>();
  const activeIds = new Set<string>();
  for (const ws of worksheets) {
    wsMap.set(ws.worksheetId, ws);
    if (ws.override && ws.override.reviewStatus !== 'reverted') {
      activeIds.add(ws.override.overrideId);
    }
  }
  const entries = history.map((ovr) => toReportEntry(ovr, wsMap, activeIds));
  const activeEntries = entries.filter((e) => e.active);
  return {
    generatedAt,
    totalOverrides: entries.length,
    activeOverrides: activeEntries.length,
    pendingPartnerReviewCount: activeEntries.filter((e) => e.reviewStatus === 'pending_partner_review').length,
    approvedCount: activeEntries.filter((e) => e.reviewStatus === 'approved').length,
    revertedCount: entries.filter((e) => e.reviewStatus === 'reverted').length,
    entries,
    preFileDiagnostics: buildPreFileDiagnostics(entries),
  };
}

function csvCell(value: string): string {
  const safe = neutralizeSpreadsheetCell(value);
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

const OVERRIDE_CSV_HEADERS = [
  'Form', 'Line', 'Description', 'Computed Total', 'Override Value', 'Delta',
  'Reason / IRC Citation', 'Preparer', 'Role', 'Workstation', 'Timestamp',
  'Partner Review Status', 'Reviewed By', 'Reviewed At', 'Active',
];

/** Export the ProSystem-style Override Report as FM-016 neutralized CSV. */
export function formatOverrideReportCsv(report: OverrideReport): string {
  const lines = [OVERRIDE_CSV_HEADERS.map(csvCell).join(',')];
  for (const e of report.entries) {
    const reasonWithCite = e.ircCitation ? `${e.reason} [${e.ircCitation}]` : e.reason;
    const row = [
      e.formName,
      e.lineNumber,
      e.lineLabel,
      formatUsd(e.computedTotalCents),
      formatUsd(e.overrideValueCents),
      formatUsd(e.deltaCents),
      reasonWithCite,
      e.preparer,
      e.preparerRole,
      e.workstation,
      e.timestamp,
      e.reviewStatus,
      e.reviewedBy ?? '',
      e.reviewedAt ?? '',
      e.active ? 'YES' : 'NO',
    ];
    lines.push(row.map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}
