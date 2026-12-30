/** Reviewed Schedule 1 lines 16 and 17. The source worksheets, not raw premiums or contributions, establish eligibility.
 * https://www.irs.gov/publications/p560 and https://www.irs.gov/instructions/i7206
 */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import { computeScheduleC } from '../federal/schedules-income.ts';
import type { FixedAssetDepreciationInput } from '../federal/types.ts';
import { reviewWageEvidence } from './wage-edits.ts';
import type { ReturnWorkspace } from './types.ts';
import type { IncomeSource as Source, SelfEmployedPaper } from './self-employed-types.ts';

function source(id: string, label: string, earned?: Cents, wages?: Cents): Source {
  // If the supporting amounts change, the old selection can no longer authorize a deduction.
  const key = JSON.stringify([id, label, earned, wages]);
  return { key, label, earned, shareholder: wages !== undefined, wages };
}

function sources(ws: ReturnWorkspace, fixedAssets: readonly FixedAssetDepreciationInput[]) {
  const { scheduleC, scheduleK1s, w2s, taxpayer, filingMode, filingStatus } = ws.individual;
  const rows: Source[] = [];
  const business = scheduleC[0];
  if (business && scheduleC.length === 1) {
    const profit = computeScheduleC({ scheduleC, fixedAssets, taxpayer, filingMode, filingStatus, taxYear: ws.taxYear });
    rows.push(source('C', 'Schedule C · ' + business.businessName, profit.netProfitCents));
  }
  for (const k of scheduleK1s ?? []) {
    if (k.entityType === '1065') rows.push(source(k.entryId, 'Partnership · ' + k.entityName, k.selfEmploymentEarningsCents));
  }
  w2s.map(reviewWageEvidence).forEach((w, index) => {
    const label = 'Shareholder W-2 ' + String(index + 1) + ' · ' + w.employerName;
    rows.push(source('W2-' + String(index), label, w.medicareWagesFromBox1 ? undefined : w.medicareWagesCents, w.wagesCents));
  });
  return rows;
}

function planIssue(p: SelfEmployedPaper, s?: Source) {
  if (p.retirement === undefined) return p.planSource || p.planLimit !== undefined || p.planReviewed ? 'Enter the allowable deduction.' : '';
  if (!p.planReviewed) return 'Confirm the completed plan calculation.';
  if (!p.retirement) return '';
  return planLimitIssue(p.retirement, p.planLimit, s);
}

function planLimitIssue(amountCents: Cents, limit?: Cents, s?: Source) {
  if (!s || s.shareholder) return 'Select the current business or partnership income source.';
  if (limit === undefined || s.earned === undefined) return 'Confirm the plan maximum and earned income.';
  if (amountCents > limit || limit > s.earned) return 'Review the plan maximum and earned income. The deduction is excluded.';
  return '';
}

function earnedIssue(p: SelfEmployedPaper, s: Source, planPending: boolean, earnedLimit: Cents) {
  if (s.shareholder) return shareholderIssue(p, s);
  if (s.earned === undefined) return 'Confirm earned income for this business.';
  if (p.planSource === s.key && planPending) return 'Resolve line 16 for this same business first.';
  const plan = p.planSource === s.key ? p.retirement ?? 0 : 0;
  if (earnedLimit > s.earned - plan) return 'Form 7206 line 13 exceeds the source earnings after the same business plan deduction.';
  return '';
}

function shareholderIssue(p: SelfEmployedPaper, s: Source) {
  if (!p.wagesReviewed) return 'Verify ownership, S corporation reimbursement and W-2 wage reporting.';
  if (s.earned === undefined) return 'Enter the actual Box 5 on the shareholder W-2.';
  if ((p.earnedLimit ?? 0) > s.earned) return 'Form 7206 line 13 exceeds the shareholder’s W-2 Box 5.';
  if ((p.health ?? 0) > (s.wages ?? 0)) return 'Review the shareholder premium and W-2 Box 1.';
  return '';
}

function healthIssue(p: SelfEmployedPaper, s: Source | undefined, planPending: boolean) {
  if (p.health === undefined) return healthPending(p);
  if (!p.healthReviewed) return 'Confirm eligibility, covered months and the separate Schedule A review.';
  if (!p.health) return zeroHealthIssue(p);
  if (!s) return 'Select the current income source for Form 7206.';
  if (p.eligiblePremiums === undefined || p.earnedLimit === undefined) return 'Enter Form 7206 lines 3 and 13.';
  if (p.health !== Math.min(p.eligiblePremiums, p.earnedLimit)) return 'Form 7206 line 14 must equal the smaller of lines 3 and 13.';
  return earnedIssue(p, s, planPending, p.earnedLimit);
}

function zeroHealthIssue(p: SelfEmployedPaper) {
  if (p.eligiblePremiums === undefined && p.earnedLimit === undefined) return '';
  if (p.eligiblePremiums === 0 || p.earnedLimit === 0) return '';
  return 'Review the zero deduction against Form 7206 lines 3 and 13.';
}

function healthPending(p: SelfEmployedPaper) {
  const started = p.healthSource || p.healthReviewed || p.earnedLimit !== undefined || p.eligiblePremiums !== undefined;
  return started ? 'Enter the reviewed Form 7206 line 14 amount.' : '';
}

/** Recheck the selected business after every edit and reopening. Unknown amounts stay out of AGI. */
export function reviewSelfEmployed(ws: ReturnWorkspace, assets: readonly FixedAssetDepreciationInput[]) {
  const available = sources(ws, assets);
  const paper = ws.individual.selfEmployed;
  if (!paper) return { available, issues: [] as string[], adjustments: {} };
  if (paper.year !== ws.taxYear) fail('INVALID_INPUT', 'The Schedule 1 workpaper belongs to a different tax year.');
  validatePaper(paper);
  const plan = planIssue(paper, available.find(s => s.key === paper.planSource));
  const health = healthIssue(paper, available.find(s => s.key === paper.healthSource), !!plan);
  const issues = [plan && 'Line 16 · ' + plan, health && 'Line 17 · ' + health].filter(Boolean);
  const adjustments = {
    selfEmployedRetirementPlanCents: plan ? undefined : paper.retirement,
    selfEmployedHealthInsuranceCents: health ? undefined : paper.health,
  };
  return { available, issues, adjustments };
}

function validatePaper(p: SelfEmployedPaper) {
  const confirmations: unknown[] = [p.planReviewed, p.healthReviewed, p.wagesReviewed];
  if (!confirmations.every(c => typeof c === 'boolean')) fail('INVALID_INPUT', 'Review the Schedule 1 confirmations.');
  for (const cents of [p.retirement, p.planLimit, p.health, p.earnedLimit, p.eligiblePremiums]) {
    if (cents !== undefined && assertCents(cents) < 0) fail('INVALID_INPUT', 'Enter nonnegative deduction and limit amounts.');
  }
}

function text(raw: unknown) {
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Review the annual Schedule 1 fields and save both lines together.');
  return raw.trim();
}

function amount(raw: unknown) {
  const value = text(raw);
  if (!value) return;
  if (!/\d/.test(value)) fail('INVALID_INPUT', 'Enter a Schedule 1 amount in dollars.');
  return parseDollarAmountToCents(value, 'Schedule 1 amount');
}

/** A single annual replacement keeps repeated saves idempotent. Blank amounts are never treated as confirmed zero. */
export function saveSelfEmployed(ws: ReturnWorkspace, body: Partial<Record<keyof SelfEmployedPaper, unknown>>): ReturnWorkspace {
  if (ws.form !== '1040' || body['year'] !== ws.taxYear) fail('INVALID_INPUT', 'Reopen the correct Form 1040 year before saving Schedule 1.');
  const selfEmployed: SelfEmployedPaper = {
    year: ws.taxYear, planSource: text(body['planSource']), planLimit: amount(body['planLimit']),
    retirement: amount(body['retirement']), planReviewed: body['planReviewed'] === true,
    healthSource: text(body['healthSource']), eligiblePremiums: amount(body['eligiblePremiums']),
    earnedLimit: amount(body['earnedLimit']), health: amount(body['health']),
    healthReviewed: body['healthReviewed'] === true, wagesReviewed: body['wagesReviewed'] === true,
  };
  validatePaper(selfEmployed);
  return {
    ...ws, individual: { ...ws.individual, selfEmployed },
    audit: [...ws.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Schedule 1 lines 16 and 17' }],
  };
}
