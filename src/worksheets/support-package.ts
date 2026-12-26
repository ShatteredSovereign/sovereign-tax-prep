/**
 * Opt-in, zero-PII "Send Override to Support" / "Copy Override Support Package" generator.
 * Zero automatic telemetry, zero outbound network calls, strict PII redaction.
 */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_NAME, PACKAGE_VERSION } from '../cli/update-notice.ts';
import { formatUsd } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { resolveBuildSha } from '../support/build-sha.ts';
import { findPackageFacts } from '../support/package-facts.ts';
import type {
  CalculationWorksheet,
  OverrideSupportPackage,
  ScrubbedOverrideDiagnostic,
  WorksheetBundle,
  ZeroPiiSupportHeader,
} from './types.ts';

const SUPPORT_EMAIL = 'support@infinitesystems.org';
const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Same short build SHA that `stax support-info` reports: an explicit valid SHA, else the
 * checkout HEAD, else `"unknown"`. Never the old hardcoded `local` placeholder.
 */
function supportPackageBuildSha(explicit: string | undefined): string {
  return resolveBuildSha(explicit, findPackageFacts(MODULE_DIR).root);
}
const MAX_MAILTO_BODY_CHARS = 1800;

const SSN_DASH_RE = /\b\d{3}[-\s]\d{2}[-\s]\d{4}\b/g;
const SSN_LABELED_RE = /\b(?:ssn|tin|social(?:\s+security)?)\s*[:#=-]?\s*\d{9}\b/gi;
const EIN_RE = /\b\d{2}-\d{7}\b/g;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE = /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}\b/g;
const UNIX_PATH_RE = /(?:~\/|\/(?:Users|home|workspace|tmp|var|etc|opt|mnt|Volumes)\/)[^\s,;'"()]+/g;
const WIN_PATH_RE = /\b[A-Za-z]:\\[^\s,;'"()]+/g;

function escapeRegex(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Deterministically scrub PII from preparer notes before creating a support package.
 * Strips SSNs, EINs, emails, phone numbers, Unix/Windows paths, and any caller-supplied
 * client/taxpayer/entity/preparer/workstation names.
 */
export function redactPiiForSupport(
  text: string,
  extraSensitiveTokens: readonly string[] = [],
): string {
  let clean = sanitizeText(text)
    .replace(SSN_DASH_RE, '[REDACTED_SSN]')
    .replace(SSN_LABELED_RE, '[REDACTED_SSN]')
    .replace(EIN_RE, '[REDACTED_EIN]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(PHONE_RE, '[REDACTED_PHONE]')
    .replace(UNIX_PATH_RE, '[REDACTED_PATH]')
    .replace(WIN_PATH_RE, '[REDACTED_PATH]');

  for (const rawToken of extraSensitiveTokens) {
    const token = sanitizeText(rawToken);
    if (token.length < 2) continue;
    clean = clean.replace(new RegExp(escapeRegex(token), 'gi'), '[REDACTED]');
  }
  return clean;
}

/** Options for building an opt-in zero-PII Override Support Package. */
export interface BuildSupportPackageOptions {
  readonly bundle: WorksheetBundle;
  readonly worksheetId?: string;
  readonly buildSha?: string;
  readonly extraSensitiveTokens?: readonly string[];
}

function scrubWorksheetOverride(
  ws: CalculationWorksheet,
  extraSensitiveTokens: readonly string[],
): ScrubbedOverrideDiagnostic | null {
  if (!ws.override || ws.override.reviewStatus === 'reverted') return null;
  const ovr = ws.override;
  const tokens = [
    ...extraSensitiveTokens,
    ovr.preparer,
    ovr.workstation,
  ];
  const formula = ws.totalExcelFormula
    ? `=${ws.totalExcelFormula}`
    : ws.rows.map((r) => r.formula).join(' + ');
  return {
    worksheetId: ws.worksheetId,
    formName: ws.formName,
    lineNumber: ws.lineNumber,
    lineLabel: ws.lineLabel,
    ircCitation: ws.ircCitation,
    formula,
    computedTotalUsd: formatUsd(ws.computedTotalCents),
    overrideValueUsd: formatUsd(ovr.valueCents),
    deltaUsd: formatUsd(ovr.valueCents - ws.computedTotalCents),
    redactedReason: redactPiiForSupport(ovr.reason, tokens),
    reviewStatus: ovr.reviewStatus,
  };
}

function formatSupportText(
  header: ZeroPiiSupportHeader,
  diagnostics: readonly ScrubbedOverrideDiagnostic[],
): string {
  const lines = [
    '=== Sovereign Tax Prep — Zero-PII Override Support Package ===',
    `App: ${header.app} v${header.version} (build: ${header.buildSha})`,
    `Tax Pack: ${header.taxPackVersion}`,
    `Platform: ${header.osPlatform} / Node ${header.nodeVersion}`,
    `Overrides Included: ${diagnostics.length}`,
    '',
  ];
  for (const d of diagnostics) {
    lines.push(
      `[${d.worksheetId}] ${d.formName} Line ${d.lineNumber} — ${d.lineLabel}`,
      `  IRC Citation: ${d.ircCitation}`,
      `  Formula: ${d.formula}`,
      `  Computed: ${d.computedTotalUsd} | Override: ${d.overrideValueUsd} | Delta: ${d.deltaUsd}`,
      `  Review Status: ${d.reviewStatus}`,
      `  Reason (PII-scrubbed): ${d.redactedReason}`,
      '',
    );
  }
  return lines.join('\n').trim();
}

function buildSupportMailtoUrl(text: string, count: number, worksheetId?: string): string {
  const subject = worksheetId
    ? `[Sovereign Tax Prep] Override Diagnostic — ${worksheetId}`
    : `[Sovereign Tax Prep] Override Diagnostic Report (${count} overrides)`;
  const body = text.length > MAX_MAILTO_BODY_CHARS
    ? `${text.slice(0, MAX_MAILTO_BODY_CHARS)}\n...[truncated for mailto; paste full package from Copy button]`
    : text;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Build an opt-in, zero-PII Override Support Package with copyable text and a
 * pre-filled mailto:support@infinitesystems.org link.
 */
export function buildOverrideSupportPackage(
  options: BuildSupportPackageOptions,
): OverrideSupportPackage {
  const header: ZeroPiiSupportHeader = {
    app: PACKAGE_NAME,
    version: PACKAGE_VERSION,
    buildSha: supportPackageBuildSha(options.buildSha),
    taxPackVersion: options.bundle.taxPackVersion,
    osPlatform: process.platform,
    nodeVersion: process.version,
  };
  const extraTokens = options.extraSensitiveTokens ?? [];
  const targets = options.worksheetId
    ? options.bundle.worksheets.filter((w) => w.worksheetId === options.worksheetId)
    : options.bundle.worksheets;
  const diagnostics: ScrubbedOverrideDiagnostic[] = [];
  for (const ws of targets) {
    const scrubbed = scrubWorksheetOverride(ws, extraTokens);
    if (scrubbed) diagnostics.push(scrubbed);
  }
  const text = formatSupportText(header, diagnostics);
  return {
    header,
    overrides: diagnostics,
    text,
    mailtoUrl: buildSupportMailtoUrl(text, diagnostics.length, options.worksheetId),
  };
}
