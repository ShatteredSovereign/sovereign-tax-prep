/**
 * Hardened IRS & State MeF AcknowledgementList XML parser (Pub 4164 / efileAttachments.xsd).
 * Security:
 * - Zero external entity resolution; rejects <!DOCTYPE, <!ENTITY, SYSTEM, PUBLIC (XXE defense).
 * - Strict input byte limit (default 5 MiB, finite guard FM-029).
 * - Surfaces AcceptanceStatusTxt (Accepted | Rejected | Exception with doNotResubmitOrPaperFile),
 *   ReservedIPAddressCd === 'R' private-IP warning, up to 100 validation errors, state IRSSubmissionId,
 *   and local expected refund/balance-due tie-out warnings.
 */
import { fail } from '../core/errors.ts';
import { toWholeDollars, type Cents } from '../core/money.ts';

const DEFAULT_MAX_ACK_BYTES = 5 * 1024 * 1024;
const MAX_PARSED_ERRORS = 100;
const FORBIDDEN_XML_CONSTRUCT_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/i;

/** IRS / State acknowledgement acceptance status. */
export type MefAcceptanceStatus = 'Accepted' | 'Rejected' | 'Exception';

/** Single ValidationErrorGrp entry from an IRS/State acknowledgement. */
export interface MefAcknowledgementError {
  readonly errorId: string;
  readonly documentId?: string;
  readonly xpathContentTxt?: string;
  readonly errorCategoryCd?: string;
  readonly errorMessageTxt: string;
  readonly ruleNum?: string;
  readonly severityCd?: string;
  readonly fieldValueTxt?: string;
}

/** Parsed Acknowledgement record. */
export interface ParsedMefAcknowledgement {
  readonly submissionId: string;
  readonly efin: string;
  readonly taxYear: number;
  readonly governmentCd: string;
  readonly submissionType: string;
  readonly acceptanceStatus: MefAcceptanceStatus;
  readonly doNotResubmitOrPaperFile: boolean;
  readonly statusDate?: string;
  readonly tin?: string;
  readonly irsSubmissionId?: string;
  readonly reservedIpAddressCd?: string;
  readonly privateIpWarning: boolean;
  readonly expectedRefundDollars?: number;
  readonly balanceDueDollars?: number;
  readonly amountTieOutWarnings: readonly string[];
  readonly errors: readonly MefAcknowledgementError[];
  readonly errorsTruncated: boolean;
}

/** Optional local tie-out expectations when parsing an acknowledgement. */
export interface ParseAcknowledgementOptions {
  readonly maxBytes?: number;
  readonly expectedRefundCents?: Cents;
  readonly expectedBalanceDueCents?: Cents;
}

const UNESCAPE_TABLE: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

function unescapeXml(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => UNESCAPE_TABLE.get(name) ?? `&${name};`);
}

function extractTag(block: string, tag: string): string | undefined {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const start = block.indexOf(open);
  if (start === -1) return undefined;
  const end = block.indexOf(close, start + open.length);
  if (end === -1) return undefined;
  return unescapeXml(block.slice(start + open.length, end).trim());
}

function isTagDelimiter(ch: string | undefined): boolean {
  return ch === '>' || ch === ' ' || ch === '\n' || ch === '\t';
}

function extractBlocks(xml: string, tag: string): string[] {
  const results: string[] = [];
  const openPrefix = `<${tag}`;
  const closeTag = `</${tag}>`;
  let cursor = 0;
  while (cursor < xml.length) {
    const start = xml.indexOf(openPrefix, cursor);
    if (start === -1) break;
    if (!isTagDelimiter(xml[start + openPrefix.length])) {
      cursor = start + openPrefix.length;
      continue;
    }
    const end = xml.indexOf(closeTag, start);
    if (end === -1) fail('INVALID_INPUT', `Malformed XML: unclosed <${tag}> element.`);
    results.push(xml.slice(start, end + closeTag.length));
    cursor = end + closeTag.length;
  }
  return results;
}

function parseAcceptanceStatus(raw: string | undefined): MefAcceptanceStatus {
  if (raw === 'Accepted' || raw === 'Rejected' || raw === 'Exception') return raw;
  fail('INVALID_INPUT', `Unsupported or missing AcceptanceStatusTxt: "${raw ?? ''}".`);
}

function parseOptionalDollars(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.length === 0) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) fail('INVALID_INPUT', `Invalid dollar amount in acknowledgement: "${raw}".`);
  return num;
}

function pickOptionalString(block: string, pairs: readonly (readonly [string, string])[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [prop, tag] of pairs) {
    const val = extractTag(block, tag);
    if (val !== undefined) out[prop] = val;
  }
  return out;
}

const ERROR_OPTIONAL_FIELDS: readonly (readonly [string, string])[] = [
  ['documentId', 'DocumentId'],
  ['xpathContentTxt', 'XpathContentTxt'],
  ['errorCategoryCd', 'ErrorCategoryCd'],
  ['ruleNum', 'RuleNum'],
  ['severityCd', 'SeverityCd'],
  ['fieldValueTxt', 'FieldValueTxt'],
];

function parseSingleError(grp: string, idx: number): MefAcknowledgementError {
  const idMatch = /errorId="([^"]+)"/.exec(grp);
  const optional = pickOptionalString(grp, ERROR_OPTIONAL_FIELDS);
  return {
    errorId: idMatch?.[1] ?? String(idx + 1),
    errorMessageTxt: extractTag(grp, 'ErrorMessageTxt') ?? '',
    ...optional,
  };
}

function parseValidationErrors(ackBlock: string): { errors: MefAcknowledgementError[]; truncated: boolean } {
  const groups = extractBlocks(ackBlock, 'ValidationErrorGrp');
  const truncated = groups.length > MAX_PARSED_ERRORS;
  const errors = groups.slice(0, MAX_PARSED_ERRORS).map((grp, idx) => parseSingleError(grp, idx));
  return { errors, truncated };
}

function computeTieOutWarnings(
  refund: number | undefined,
  owed: number | undefined,
  options: ParseAcknowledgementOptions,
): string[] {
  const warnings: string[] = [];
  if (options.expectedRefundCents !== undefined && refund !== undefined) {
    const expected = toWholeDollars(options.expectedRefundCents);
    if (refund !== expected) {
      warnings.push(`ExpectedRefundAmt mismatch: IRS/state returned ${refund}, local computed ${expected}.`);
    }
  }
  if (options.expectedBalanceDueCents !== undefined && owed !== undefined) {
    const expected = toWholeDollars(options.expectedBalanceDueCents);
    if (owed !== expected) {
      warnings.push(`BalanceDueAmt mismatch: IRS/state returned ${owed}, local computed ${expected}.`);
    }
  }
  return warnings;
}

const ACK_OPTIONAL_STRINGS: readonly (readonly [string, string])[] = [
  ['statusDate', 'StatusDt'],
  ['tin', 'TIN'],
  ['irsSubmissionId', 'IRSSubmissionId'],
  ['reservedIpAddressCd', 'ReservedIPAddressCd'],
];

function parseRequiredAckIds(block: string): { submissionId: string; efin: string; taxYear: number } {
  const submissionId = extractTag(block, 'SubmissionId');
  const efin = extractTag(block, 'EFIN');
  const taxYrRaw = extractTag(block, 'TaxYr');
  if (!submissionId || !efin || !taxYrRaw) {
    fail('INVALID_INPUT', 'Acknowledgement missing required SubmissionId, EFIN, or TaxYr.');
  }
  const taxYear = Number(taxYrRaw);
  if (!Number.isInteger(taxYear)) fail('INVALID_INPUT', `Invalid TaxYr in acknowledgement: "${taxYrRaw}".`);
  return { submissionId, efin, taxYear };
}

function parseSingleAcknowledgement(block: string, options: ParseAcknowledgementOptions): ParsedMefAcknowledgement {
  const { submissionId, efin, taxYear } = parseRequiredAckIds(block);
  const acceptanceStatus = parseAcceptanceStatus(extractTag(block, 'AcceptanceStatusTxt'));
  const expectedRefundDollars = parseOptionalDollars(extractTag(block, 'ExpectedRefundAmt'));
  const balanceDueDollars = parseOptionalDollars(extractTag(block, 'BalanceDueAmt'));
  const { errors, truncated } = parseValidationErrors(block);
  const opt = pickOptionalString(block, ACK_OPTIONAL_STRINGS);

  return {
    submissionId,
    efin,
    taxYear,
    governmentCd: extractTag(block, 'ExtndGovernmentCd') ?? extractTag(block, 'GovernmentCd') ?? 'IRS',
    submissionType: extractTag(block, 'SubmissionTyp') ?? '1040',
    acceptanceStatus,
    doNotResubmitOrPaperFile: acceptanceStatus === 'Exception',
    ...opt,
    privateIpWarning: opt.reservedIpAddressCd === 'R',
    ...(expectedRefundDollars !== undefined ? { expectedRefundDollars } : {}),
    ...(balanceDueDollars !== undefined ? { balanceDueDollars } : {}),
    amountTieOutWarnings: computeTieOutWarnings(expectedRefundDollars, balanceDueDollars, options),
    errors,
    errorsTruncated: truncated,
  };
}

function assertSafeAckInput(xml: string, maxBytes: number): void {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    fail('INVALID_INPUT', 'maxBytes must be a positive finite number.');
  }
  const byteLength = Buffer.byteLength(xml, 'utf8');
  if (byteLength === 0 || byteLength > maxBytes) {
    fail('INVALID_INPUT', `Acknowledgement XML size (${byteLength} bytes) is empty or exceeds limit (${maxBytes}).`);
  }
  if (FORBIDDEN_XML_CONSTRUCT_RE.test(xml)) {
    fail('INVALID_INPUT', 'Rejected Acknowledgement XML containing forbidden DTD/ENTITY declaration (XXE defense).');
  }
  if (!xml.includes('<AcknowledgementList') || !xml.includes('</AcknowledgementList>')) {
    fail('INVALID_INPUT', 'Invalid AcknowledgementList XML: missing root <AcknowledgementList> wrapper.');
  }
}

/** Parse a federal or state MeF AcknowledgementList XML payload safely (rejects DTD/XXE and oversized files). */
export function parseMefAcknowledgementXml(
  xml: string,
  options: ParseAcknowledgementOptions = {},
): readonly ParsedMefAcknowledgement[] {
  assertSafeAckInput(xml, options.maxBytes ?? DEFAULT_MAX_ACK_BYTES);
  const blocks = extractBlocks(xml, 'Acknowledgement');
  if (blocks.length === 0) {
    fail('INVALID_INPUT', 'AcknowledgementList contains zero <Acknowledgement> entries.');
  }
  return blocks.map((b) => parseSingleAcknowledgement(b, options));
}
