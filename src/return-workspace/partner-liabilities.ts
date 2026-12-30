/** Keep tax allocations separate from Schedule L book liabilities and the review of any difference. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { formatUsd, sumCents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { computeScheduleLColumn } from '../federal/schedule-l.ts';
import { nonnegative } from '../federal/separate-items.ts';
import { balanceEvidence } from '../federal/balance-evidence.ts';
import type { BusinessReturnPapers, InternalCheck, ReturnWorkspace } from './types.ts';

/** Each balance has its own evidence. A closing review never confirms the next year's figures. */
export const PARTNER_DEBT_PERIODS = [
  {
    label: 'Beginning', id: 'partner-liabilities-beginning', column: 'scheduleLBeginning',
    amount: 'beginningAllocableDebtCents', input: 'debtStart', note: 'beginningDebtExplanation', delta: 'beginningDebtDifferenceCents',
    confirm: 'reviewBeginningDifferenceCents',
    shares: ['beginningRecourseLiabilitiesShareCents', 'beginningNonrecourseLiabilitiesShareCents', 'beginningQualifiedNonrecourseLiabilitiesShareCents'],
  },
  {
    label: 'Ending', id: 'partner-liabilities', column: 'scheduleLEnding',
    amount: 'endingAllocableDebtCents', input: 'debtEnd', note: 'endingDebtExplanation', delta: 'endingDebtDifferenceCents',
    confirm: 'reviewEndingDifferenceCents',
    shares: ['recourseLiabilitiesShareCents', 'nonrecourseLiabilitiesShareCents', 'qualifiedNonrecourseLiabilitiesShareCents'],
  },
] as const;

type Period = (typeof PARTNER_DEBT_PERIODS)[number];
export type DebtInput = Partial<Record<Period['input' | 'note' | 'confirm'], unknown>>;
type Owner = BusinessReturnPapers['owners'][number];

function unconfirmed(owner: Owner, value?: number) {
  return value == null || (value === 0 && !owner.explicitLiabilityZeros);
}

function missingShare(owner: Owner, period: Period) {
  const other = period === PARTNER_DEBT_PERIODS[0] ? PARTNER_DEBT_PERIODS[1] : PARTNER_DEBT_PERIODS[0];
  const categories = [0, 1, 2] as const;
  return categories.some(index => unconfirmed(owner, owner[period.shares[index]]) && (owner[other.shares[index]] ?? 0) > 0);
}

/** Read both sides of every active category, including a movement from or to zero. */
export function incompleteDebt(owner: Owner) {
  return PARTNER_DEBT_PERIODS.some(period => missingShare(owner, period));
}

function bookDebt(papers: BusinessReturnPapers, period: Period) {
  const column = papers[period.column];
  if (!column || !balanceEvidence(column, true).financing) return undefined;
  return computeScheduleLColumn(column, period.label).totalLiabilitiesCents;
}

function reviewedAmount(raw: unknown) {
  const value = typeof raw === 'string' ? raw.trim() : raw;
  if (value == null || value === '') return undefined;
  const label = 'Liabilities allocated to partners';
  if (value === '-' || value === '$') fail('INVALID_INPUT', 'Enter the amount allocated to partners, including 0 if confirmed.');
  return nonnegative(parseDollarAmountToCents(raw, label), label);
}

/** The browser posts every field on each save. Reposting an old explanation conveys no new review. */
function reviewDifference(papers: BusinessReturnPapers, period: Period, body: DebtInput, delta?: number) {
  const previous = papers[period.note] ?? '';
  const note = body[period.note];
  const explanation = typeof note === 'string' ? sanitizeText(note) : previous;
  const reviewed = explanation !== previous || body[period.confirm] === delta || papers[period.delta] === delta;
  return { [period.note]: explanation, [period.delta]: explanation && reviewed ? delta : undefined };
}

function editPeriod(papers: BusinessReturnPapers, period: Period, body: DebtInput) {
  if (!Object.hasOwn(body, period.input)) return {};
  const amount = reviewedAmount(body[period.input]);
  const book = bookDebt(papers, period);
  const delta = amount === undefined || book === undefined ? undefined : sumCents([amount, -book]);
  return { [period.amount]: amount, ...reviewDifference(papers, period, body, delta) };
}

/** An unrelated save cannot silently clear a reviewed amount. */
export function partnerDebtEdits(ws: ReturnWorkspace, body: DebtInput) {
  if (ws.form !== '1065') return {};
  const [start, end] = PARTNER_DEBT_PERIODS;
  return { ...editPeriod(ws.business, start, body), ...editPeriod(ws.business, end, body) };
}

function review(checkId: string, label: string, detail: string): InternalCheck {
  return { checkId, label, detail, applies: true, passed: false, leftCents: null, rightCents: null, differenceCents: null };
}

function compareBooks(papers: BusinessReturnPapers, period: Period, amount: number, book: number): InternalCheck[] {
  const difference = sumCents([amount, -book]);
  if (!difference) return [];
  const note = papers[period.note];
  const explained = Boolean(note) && papers[period.delta] === difference;
  const explanation = explained ? 'Reviewed difference. ' + String(note) :
    'Check exclusions and tax adjustments. Update or confirm the explanation for this difference and save Business amounts again.';
  const detail = 'Allocated ' + formatUsd(amount) + ' less Schedule L liabilities ' + formatUsd(book) +
    ' equals ' + formatUsd(difference) + '. ' + explanation;
  const row = review(period.id + '-books', period.label + ' liabilities and Schedule L', detail);
  return [{ ...row, leftCents: amount, rightCents: book, differenceCents: difference, passed: explained }];
}

function unreviewed(period: Period, shares: number, book?: number): InternalCheck[] {
  if (!shares && !book) return [];
  const note = 'Enter the amount allocated to partners on Business amounts, including 0 if confirmed.';
  const summary = 'Owner shares ' + formatUsd(shares) + '. ';
  const base = review(period.id, period.label + ' partner liabilities', summary + note);
  if (book === undefined || shares <= book) return [base];
  const detail = summary + 'Shares exceed Schedule L liabilities of ' + formatUsd(book) + '. ' + note;
  return [{ ...base, detail, leftCents: shares, rightCents: book, differenceCents: sumCents([shares, -book]) }];
}

function checkPeriod(papers: BusinessReturnPapers, period: Period): InternalCheck[] {
  if (papers.owners.some(owner => missingShare(owner, period))) {
    return [review(period.id, period.label + ' partner liabilities', 'Complete the missing shares in Owners and basis before comparing totals.')];
  }
  const shares = sumCents(papers.owners.flatMap(owner => period.shares.map(key => owner[key] ?? 0)));
  const amount = papers[period.amount];
  const book = bookDebt(papers, period);
  if (amount === undefined) return unreviewed(period, shares, book);
  const differenceCents = sumCents([shares, -amount]);
  const detail = 'Owner shares ' + formatUsd(shares) + ' less the amount allocated ' + formatUsd(amount) +
    ' equals ' + formatUsd(differenceCents) + '.';
  const check = review(period.id, period.label + ' partner liabilities', detail);
  const books = book === undefined ? [] : compareBooks(papers, period, amount, book);
  return [{ ...check, leftCents: shares, rightCents: amount, differenceCents, passed: differenceCents === 0 }, ...books];
}

/** A missing share cannot turn into a deemed distribution, even if the remaining shares add up. */
export function partnerDebtChecks(papers: BusinessReturnPapers): InternalCheck[] {
  const checks = PARTNER_DEBT_PERIODS.flatMap(period => checkPeriod(papers, period));
  if (papers.owners.some(incompleteDebt)) checks.unshift(review('partner-shares', 'Incomplete partner liability shares',
    'In Owners and basis, enter both shares for each active debt category. Check any zero from an older return before saving. Enter 0 for a confirmed zero. Outside basis and deemed distributions are pending.'));
  return checks;
}
