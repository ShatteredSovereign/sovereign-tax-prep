/**
 * IRC §1091 substantially-identical security matching.
 *
 * Prefer explicit ticker, CUSIP, or ISIN identifiers when both lots carry the
 * same identifier type. Description matching is conservative: trim, collapse
 * whitespace, lowercase, and strip only known trailing lot annotations.
 */

/** Minimal identity fields used to decide whether two lots are substantially identical. */
export interface SecurityIdentity {
  readonly description: string;
  readonly ticker?: string;
  readonly cusip?: string;
  readonly isin?: string;
}

const LOT_ANNOTATIONS = new Set([
  'replacement shares',
  'replacement',
  'wash replacement',
  'reinvested',
  'drip',
  'new',
  'repurchase',
]);

const LOT_NUMBER_ANNOTATION = /^lot \d+$/;
const TRAILING_ANNOTATION = /^(.*\S)\s*[([]([^)\]]+)[)\]]\s*$/;

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function normalizeIdentifier(value: string | undefined): string | null {
  if (value === undefined) return null;
  const normalized = collapseWhitespace(value).toUpperCase();
  return normalized.length === 0 ? null : normalized;
}

function isLotAnnotation(inner: string): boolean {
  const normalized = collapseWhitespace(inner).toLowerCase();
  return LOT_ANNOTATIONS.has(normalized) || LOT_NUMBER_ANNOTATION.test(normalized);
}

function stripOneTrailingAnnotation(description: string): string | null {
  const match = TRAILING_ANNOTATION.exec(description);
  if (match === null) return null;
  const head = match[1];
  const inner = match[2];
  if (head === undefined || inner === undefined || !isLotAnnotation(inner)) return null;
  return head;
}

/**
 * Normalize a security description for §1091 matching.
 * Strips only trailing parenthetical or bracketed lot annotations such as
 * `(replacement shares)`, `(DRIP)`, or `(lot 2)`. Class, series, coupon, and
 * issuer distinctions remain intact.
 */
export function normalizeSecurityDescription(description: string): string {
  let current = collapseWhitespace(description).toLowerCase();
  for (;;) {
    const stripped = stripOneTrailingAnnotation(current);
    if (stripped === null) return current;
    current = collapseWhitespace(stripped);
  }
}

function identifiersConflict(left: string | null, right: string | null): boolean {
  return left !== null && right !== null && left !== right;
}

function identifiersAgree(left: string | null, right: string | null): boolean {
  return left !== null && right !== null && left === right;
}

/**
 * True when two lots represent substantially identical securities under IRC §1091.
 * Different explicit tickers, CUSIPs, or ISINs never cross-match. When both lots
 * share a matching identifier of the same type, that identifier decides.
 * Otherwise descriptions are compared after conservative normalization.
 */
export function securitiesAreSubstantiallyIdentical(a: SecurityIdentity, b: SecurityIdentity): boolean {
  const tickerA = normalizeIdentifier(a.ticker);
  const tickerB = normalizeIdentifier(b.ticker);
  const cusipA = normalizeIdentifier(a.cusip);
  const cusipB = normalizeIdentifier(b.cusip);
  const isinA = normalizeIdentifier(a.isin);
  const isinB = normalizeIdentifier(b.isin);

  if (identifiersConflict(tickerA, tickerB) || identifiersConflict(cusipA, cusipB) || identifiersConflict(isinA, isinB)) {
    return false;
  }
  if (identifiersAgree(tickerA, tickerB) || identifiersAgree(cusipA, cusipB) || identifiersAgree(isinA, isinB)) {
    return true;
  }
  return normalizeSecurityDescription(a.description) === normalizeSecurityDescription(b.description);
}
