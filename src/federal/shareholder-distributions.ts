/** Form 7203 line 6 and the nondividend distribution instructions for Form 8949.
 * https://www.irs.gov/instructions/i7203 and https://www.irs.gov/instructions/i8949
 */
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import type { ScheduleK1Input, ShareholderDistribution } from './investment-types.ts';

/** Only the payer and taxable amount belong in columns (a), (d) and (h). */
export interface ShareholderRow {
  readonly source: 'form-7203';
  readonly description: string;
  readonly term: 'short' | 'long';
  readonly proceedsCents: Cents;
  readonly gainOrLossCents: Cents;
  readonly dateAcquired?: never;
  readonly dateSold?: never;
  readonly costBasisCents?: never;
  readonly code?: never;
  readonly adjustmentCents?: never;
  readonly washSaleDisallowedCents?: never;
  readonly marketDiscountCents?: never;
  readonly marketDiscountOrdinaryIncomeCents?: never;
  readonly basisReportedToIrs?: never;
}

/** A provisional stock-basis comparison must stay out of taxable gain until supported. */
export interface ShareholderReview {
  readonly payer: string;
  readonly excessCents?: Cents;
  readonly issue?: string;
  readonly row?: ShareholderRow;
}

function validateAmounts(d: ShareholderDistribution) {
  const amounts = [d.stockBasisCents, d.distributionCents, d.nondeductibleCents, d.notePrincipalCents];
  for (const cents of amounts) {
    if (cents !== undefined && assertCents(cents, 'Shareholder amount') < 0) {
      fail('INVALID_INPUT', 'Enter nonnegative shareholder amounts.');
    }
  }
}

function unsupported(d: ShareholderDistribution, gain: Cents) {
  if (d.holdingPeriod === 'mixed') return 'Review the separate stock blocks. This workpaper cannot allocate across them.';
  if (gain && d.holdingPeriod !== 'long' && d.holdingPeriod !== 'short') return 'Confirm the holding period of the distributed stock interest.';
  if (!d.evidence?.trim()) return 'Identify the supporting distribution and stock basis records.';
  if (!d.reviewed) return 'Confirm the distribution classification and stock basis on the received K-1 workpaper.';
}

/** Shareholder debt and box 16C are evidence only. Neither reduces the line 6 excess. */
export function reviewShareholder(k1: ScheduleK1Input): ShareholderReview | undefined {
  const d = k1.shareholderDistribution;
  if (k1.entityType !== '1120-S') {
    if (d) fail('INVALID_INPUT', 'Form 7203 requires a received S corporation K-1.');
    return;
  }
  const payer = k1.entityName;
  if (d) validateAmounts(d);
  if (d?.distributionCents === undefined) return { payer, issue: 'Confirm box 16D. Enter zero if there were no distributions.' };
  if (d.distributionCents === 0) return { payer, excessCents: 0 };
  if (d.stockBasisCents === undefined) return { payer, issue: 'Confirm Form 7203 line 5 stock basis before distributions.' };
  const excessCents = Math.max(0, d.distributionCents - d.stockBasisCents);
  return supportedRow(payer, d, excessCents);
}

function supportedRow(payer: string, d: ShareholderDistribution, excessCents: Cents): ShareholderReview {
  const issue = unsupported(d, excessCents);
  if (issue) return { payer, excessCents, issue };
  if (!excessCents || !d.holdingPeriod || d.holdingPeriod === 'mixed') return { payer, excessCents };
  if (!payer.trim()) fail('INVALID_INPUT', 'Enter the S corporation payer name for Form 8949.');
  const row: ShareholderRow = {
    source: 'form-7203', description: payer, term: d.holdingPeriod,
    proceedsCents: excessCents, gainOrLossCents: excessCents,
  };
  return { payer, excessCents, row };
}

function rememberIssuer(issuers: Map<string, string>, k1: ScheduleK1Input) {
  const name = k1.entityName.trim().toUpperCase().replace(/\s+/g, ' ');
  const ein = k1.entityEin.replaceAll('-', '');
  if ((ein && issuers.has('ein:' + ein)) || (issuers.has(name) && (!ein || !issuers.get(name)))) {
    fail('INVALID_INPUT', 'Review box 16D. Enter the annual distribution only once for this shareholder and issuer.');
  }
  if (ein) issuers.set('ein:' + ein, name);
  issuers.set(name, ein);
}

/** Reject duplicate owner transfers even if an issuer supplied several activity statements. */
export function shareholderReviews(entries: readonly ScheduleK1Input[] = []) {
  const issuers = new Map<string, string>();
  const reviews: ShareholderReview[] = [];
  for (const k1 of entries) {
    const review = reviewShareholder(k1);
    if (!review) continue;
    if (k1.shareholderDistribution?.distributionCents) rememberIssuer(issuers, k1);
    reviews.push(review);
  }
  const rows = reviews.flatMap(review => review.row ? [review.row] : []);
  return { reviews, rows };
}
