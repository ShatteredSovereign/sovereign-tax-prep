/**
 * Honest internal tie-out checks. A check that does not apply is labeled as such.
 * Never hardcode a balanced pass.
 */
import { walletReview } from '../activity/wallet-review.ts';
import { depreciationMismatch, distributionTotals, partnerDebtChecks } from './business-input.ts';
import { shareholderChecks } from './shareholder-checks.ts';
import { documentedTotals, reconciliationChecks } from './business-schedules.ts';
import { reviewSelfEmployed, scheduleEChecks, workspaceToForm1040Input } from './map-input.ts';
import { scheduleDTotals } from '../federal/dispositions.ts';
import type { BusinessIncomeInput, BusinessReturnResult } from '../federal/business-types.ts';
import { officerCheck, reviewOfficerPacket } from './officer-compensation.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { InternalCheck, InternalTieOut, ReturnWorkspace } from './types.ts';

const SPLIT_TAX_YEAR = 2026;

function row(section: string, line: string, label: string, amountCents: number) {
  return { section, line, label, amountCents };
}

function check(partial: InternalCheck): InternalCheck {
  return partial;
}

function notApplicable(checkId: string, label: string, detail: string): InternalCheck {
  return check({
    checkId, label, applies: false, passed: null, detail,
    leftCents: null, rightCents: null, differenceCents: null,
  });
}

function scheduleLCheck(result: BusinessReturnResult, input: BusinessIncomeInput, period: 'beginning' | 'ending'): InternalCheck {
  const column = result.scheduleL?.[period];
  const checkId = period === 'beginning' ? 'schedule-l-beginning' : 'schedule-l';
  const label = `Schedule L ${period} assets equal liabilities and equity`;
  if (!column) {
    return notApplicable(checkId, label, `Schedule L ${period} balances have not been entered.`);
  }
  const evidence = documentedTotals(input, result.form === '1065', period);
  if (!evidence.assets || !evidence.financing) {
    return needsReview(checkId, label, 'Enter both sides of the ' + period + ' Schedule L column. Use 0 only for a confirmed zero.');
  }
  const differenceCents = column.totalAssetsCents - column.totalLiabilitiesAndEquityCents;
  return check({
    checkId, label,
    applies: true,
    passed: differenceCents === 0,
    detail: differenceCents === 0
      ? `Schedule L ${period} balances agree.`
      : `Review the ${period} balances on the Schedule L workpaper.`,
    leftCents: column.totalAssetsCents,
    rightCents: column.totalLiabilitiesAndEquityCents,
    differenceCents,
  });
}

function m2Check(result: BusinessReturnResult): InternalCheck {
  if (result.scheduleM2 === null) {
    return notApplicable('m2-aaa', 'Schedule M-2 AAA rollforward', 'Schedule M-2 is not computed for this form.');
  }
  const m2 = result.scheduleM2;
  const expected = m2.beginningAaaCents + m2.ordinaryIncomeCents + m2.separatelyStatedIncomeCents + m2.otherAdditionsCents
    - m2.ordinaryLossCents - m2.separatelyStatedLossCents - m2.nondeductibleExpensesCents - m2.otherReductionsCents
    - m2.distributionsFromAaaCents;
  const differenceCents = m2.endingAaaCents - expected;
  return check({
    checkId: 'm2-aaa',
    label: 'Internal check: Schedule M-2 ending AAA',
    applies: true,
    passed: differenceCents === 0,
    detail: 'AAA ending balance compared with the computed rollforward.',
    leftCents: m2.endingAaaCents,
    rightCents: expected,
    differenceCents,
  });
}

function ownerTransfers(owners: ReturnType<typeof scheduleDTotals>['owners']) {
  const ownerChecks = owners.flatMap((owner, index) => owner.issue ? [
    needsReview('owner-distribution-' + String(index + 1), owner.payer + ' · Form 7203 distribution',
      owner.issue + ' No distribution gain has been included for this entry.'),
  ] : []);
  const ownerRows = owners.flatMap(owner => owner.row ? [
    row('Form 8949', owner.row.term === 'short' ? 'C' : 'F', owner.payer + ' · Form 7203 nondividend distribution', owner.row.gainOrLossCents),
  ] : []);
  return { ownerChecks, ownerRows };
}

function specialRateChecks(papers: ReturnWorkspace['individual'], net: number, long: number): InternalCheck[] {
  if (net <= 0 || long <= papers.longTermCapitalLossCarryforwardCents) return [];
  const rates = papers.specialGains;
  if (rates?.gain28Cents === 0 && rates.unrecapturedCents === 0 && !papers.filing4952) return [];
  return [needsReview('capital-rates', 'Review Schedule D tax calculation',
    'Review lines 18 and 19 and Form 4952. Special rates are excluded from Form 1040 tax and the estimated balance.')];
}

function investmentCheck(workspace: ReturnWorkspace, result: Form1040Result, input: ReturnType<typeof workspaceToForm1040Input>) {
  const d = scheduleDTotals(input);
  const short = d.shortCovered + d.shortNoncovered + d.shortOther + d.shortK1 + result.form6781ShortTermCents;
  const long = d.longCovered + d.longNoncovered + d.longOther + d.longK1 + d.distributions + d.equipment + result.form6781LongTermCents;
  const papers = workspace.individual;
  const net = short + long - papers.shortTermCapitalLossCarryforwardCents - papers.longTermCapitalLossCarryforwardCents;
  const carried = result.salyCarryforwards.shortTermCapitalLossCents + result.salyCarryforwards.longTermCapitalLossCents;
  const accounted = result.capitalGainOrLossCents - carried;
  const applies = Boolean(workspace.activity.length || papers.forms1099B.length || d.shortK1 || d.longK1 || net || accounted);
  const reconciliation = check({
    checkId: 'capital', label: 'Schedule D to Form 1040 and next year',
    applies, passed: applies ? net === accounted : null,
    detail: 'Net dispositions, distributions, Form 4797 capital gains, K-1 gains or losses and contracts less prior losses compared with the amount on Form 1040 less losses carried forward.',
    leftCents: net, rightCents: accounted, differenceCents: net - accounted,
  });
  return { net, reconciliation, rates: specialRateChecks(papers, net, long), ...ownerTransfers(d.owners) };
}

function incomeCheck(result: Form1040Result): InternalCheck {
  const deductions = result.deductionAmountCents + result.seniorDeductionCents + result.qbiDeductionCents;
  const expected = Math.max(0, result.agiCents - deductions);
  const differenceCents = result.taxableIncomeCents - expected;
  return check({
    checkId: 'agi-taxable', label: 'Form 1040 taxable income after deductions',
    applies: true, passed: differenceCents === 0,
    detail: 'Line 15 compared with adjusted gross income less the standard or itemized deduction, additional deductions and qualified business income deduction, with a minimum of zero.',
    leftCents: result.taxableIncomeCents, rightCents: expected, differenceCents,
  });
}

function rentalChecks(workspace: ReturnWorkspace, result: Form1040Result): InternalCheck[] {
  const pending = workspace.individual.scheduleEProperties.filter(p => p.participationReviewPending);
  const checks: InternalCheck[] = [];
  if (pending.length) {
    checks.push(needsReview('rental-participation', 'Review annual participation on Schedule E',
      'Check and save participation, days of use and supporting details for each rolled property. Remaining properties · ' + String(pending.length)));
  }
  if (result.form8582?.unassignedPriorCents) {
    checks.push(needsReview('rental-opening', 'Review prior suspended losses on Form 8582',
      'Assign the remaining Part V balance to its property or K-1 before relying on the activity results.'));
  }
  return checks;
}

function withholdingRows(result: Form1040Result): InternalTieOut['rows'] {
  const review = result.wageReview;
  const label = review?.incomplete ? 'Federal income tax withheld · provisional' : 'Federal income tax withheld';
  const total = row('Form 1040', '25d', label, result.federalWithholdingCents);
  const rows: InternalTieOut['rows'][number][] = [review?.pendingTotal ? { ...total, pending: review.pendingTotal } : total];
  if (review?.box2Note) {
    const wages = row('Form 1040', '25a', 'W-2 withholding · confirm Box 2', review.reportedBox2Cents);
    rows.unshift({ ...wages, pending: review.pendingBox2 });
  }
  return rows;
}

function wageChecks(result: Form1040Result): InternalCheck[] {
  const review = result.wageReview;
  if (!review) return [];
  const checks: InternalCheck[] = [];
  if (review.box2Note) checks.push(needsReview('w2-box2', 'Confirm W-2 withholding', review.box2Note));
  if (review.socialSecurityNote) checks.push(needsReview('w2-social-security', 'Check Social Security wages', review.socialSecurityNote));
  if (result.form8959?.credit === undefined && review.incomplete) {
    checks.push(needsReview('w2-medicare', 'Check Medicare withholding',
      'Confirm Boxes 5 and 6 on each W-2. Lines 25c and 25d exclude unconfirmed Additional Medicare withholding.'));
  }
  return checks;
}

/** Build the 1040 internal tie-out. Schedule L does not apply. */
export function build1040InternalTieOut(workspace: ReturnWorkspace, result: Form1040Result): InternalTieOut {
  const wallet = walletReview(workspace);
  const input = workspaceToForm1040Input(workspace);
  const capital = investmentCheck(workspace, result, input);
  const adjustments = reviewSelfEmployed(workspace, input.fixedAssets ?? []);
  return {
    wallet,
    rentalAllocations: result.form8582?.rentalAllocations,
    form: '1040',
    taxYear: result.taxYear,
    entityName: `${workspace.individual.taxpayer.firstName} ${workspace.individual.taxpayer.lastName}`.trim() || 'Individual return',
    rows: [
      row('Form 1040', '1a', 'Wages', result.wagesCents),
      row('Form 1040', '2b', 'Taxable interest', result.taxableInterestCents),
      row('Form 1040', '3b', 'Ordinary dividends', result.ordinaryDividendsCents),
      row('Form 1040', '7a', 'Capital gain or deductible loss', result.capitalGainOrLossCents),
      row('Schedule 1', '4', 'Ordinary equipment gain or loss', input.form4797OrdinaryGainLossCents ?? 0),
      row('Schedule 1', '8v', 'Digital asset income from staking', wallet.stakingCents),
      row('Form 1040', '11a', 'Adjusted gross income', result.agiCents),
      row('Form 1040', '14', 'Total deductions', result.deductionAmountCents + result.seniorDeductionCents + result.qbiDeductionCents),
      row('Form 1040', '15', 'Taxable income', result.taxableIncomeCents),
      row('Form 1040', result.taxYear === SPLIT_TAX_YEAR ? '24a' : '24', 'Total tax on entered items', result.totalTaxCents),
      ...withholdingRows(result),
      row('Form 1040', '33', 'Payments on entered items', result.totalPaymentsCents),
      row('Form 1040', '34', 'Estimated overpayment', result.refundCents),
      row('Form 1040', '37', 'Estimated amount due', result.amountOwedCents),
      row('Schedule C', '31', 'Net profit or (loss)', result.scheduleCNetProfitCents),
      row('Schedule E', '41', 'Total supplemental income or loss', result.scheduleENetIncomeCents),
      row('Schedule D', '16', 'Net capital gain or (loss)', capital.net),
      ...capital.ownerRows,
      row('Next year', '6', 'Short-term loss carryforward', result.salyCarryforwards.shortTermCapitalLossCents),
      row('Next year', '14', 'Long-term loss carryforward', result.salyCarryforwards.longTermCapitalLossCents),
      row('Form 8582', 'CF', 'Disallowed passive loss carryforward', result.form8582DisallowedLossCents),
      row('Form 6781', '8', 'Section 1256 short-term (40%)', result.form6781ShortTermCents),
      row('Form 6781', '9', 'Section 1256 long-term (60%)', result.form6781LongTermCents),
    ],
    checks: [
      notApplicable('schedule-l', 'Schedule L balance sheet', 'Schedule L does not apply to Form 1040.'),
      capital.reconciliation,
      ...capital.rates,
      ...capital.ownerChecks,
      ...wageChecks(result),
      ...saleChecks(workspace),
      incomeCheck(result),
      ...adjustments.issues.map((issue, index) => needsReview('self-employed-' + String(index), 'Schedule 1 self-employed deductions', issue)),
      ...rentalChecks(workspace, result),
      ...scheduleEChecks(input, result),
    ],
  };
}

function businessRows(result: BusinessReturnResult, input: BusinessIncomeInput) {
  const partnership = result.form === '1065';
  const rows = [
    row(`Form ${result.form}`, partnership ? '23' : '22', 'Ordinary business income (loss)', result.ordinaryBusinessIncomeCents),
    row(`Form ${result.form}`, '3', 'Gross profit', result.grossProfitCents),
  ];
  return [...rows, ...closingRows(result, input, partnership)];
}

function closingRows(result: BusinessReturnResult, input: BusinessIncomeInput, partnership: boolean) {
  const close = result.scheduleL?.ending;
  if (!close) return [];
  const evidence = documentedTotals(input, partnership, 'ending');
  const rows = [];
  if (evidence.assets) rows.push(row('Schedule L', partnership ? '14' : '15', 'Total assets (12/31)', close.totalAssetsCents));
  if (evidence.financing) rows.push(row('Schedule L', partnership ? '22' : '27', 'Total liabilities and equity (12/31)', close.totalLiabilitiesAndEquityCents));
  return rows;
}

function needsReview(checkId: string, label: string, detail: string): InternalCheck {
  return { ...notApplicable(checkId, label, detail), applies: true, passed: false };
}

function ownerChecks(ws: ReturnWorkspace, result: BusinessReturnResult): InternalCheck[] {
  const checks = result.form === '1120-S' ? shareholderChecks(ws, result) : [];
  if (result.form === '1065') checks.push(...partnerDebtChecks(ws.business));
  const warnings = ws.businessOpening?.warnings;
  if (warnings?.length) {
    checks.push(needsReview('prior-close', 'Prior close needs review', warnings.join(' ') + ' Correct the prior return and refresh the opening balances.'));
  }
  return checks;
}

function missingAcquisition(ws: ReturnWorkspace): boolean {
  const year = String(ws.taxYear);
  const dated = new Set(ws.assets.filter(a => a.acquisitionDate).map(a => a.assetId));
  return ws.dispositions.some(sale => sale.dateSold.startsWith(year) && !sale.acquisitionDate && !dated.has(sale.assetId ?? ''));
}

function saleChecks(ws: ReturnWorkspace) {
  if (!missingAcquisition(ws)) return [];
  return [needsReview('sale-period', 'Form 4797 holding period', 'Missing acquisition date. Verify sale records. Ordinary totals are provisional and the holding-period split may be unavailable.')];
}

function businessReview(ws: ReturnWorkspace, result: BusinessReturnResult, input: BusinessIncomeInput): InternalCheck[] {
  const checks = ownerChecks(ws, result);
  const mismatch = depreciationMismatch(ws);
  if (mismatch) checks.push({ ...needsReview('depreciation-register', 'Form 4562 and asset register', mismatch.detail), ...mismatch });
  if (input.owners?.some(owner => owner.basisPending)) {
    checks.push(needsReview('missing-basis', 'Owner opening basis', 'Enter opening basis on the owner workpaper. Use zero only when verified.'));
  }
  const fallback = ws.business.distributionsCents;
  const { actual } = distributionTotals(ws);
  if (fallback && actual !== undefined && fallback !== actual) {
    checks.push({
      ...needsReview('owner-draws', 'Owner distributions', 'The return uses owner amounts. Check each entry, including zeros. Clear all owner amounts to use the business total.'),
      leftCents: fallback, rightCents: actual, differenceCents: fallback - actual,
    });
  }
  checks.push(...saleChecks(ws));
  return checks;
}

/** Build the business-return internal tie-out. */
export function buildBusinessInternalTieOut(
  workspace: ReturnWorkspace, result: BusinessReturnResult, input: BusinessIncomeInput,
): InternalTieOut {
  const rows = businessRows(result, input);
  const officers = result.form === '1120-S' ? [officerCheck(workspace.business, input)] : [];
  for (const owner of result.form7203) {
    rows.push(row('Form 7203', '15', `Ending stock basis (${owner.ownerName})`, owner.endingStockBasisCents));
    rows.push(row('Form 7203', '31', `Ending debt basis (${owner.ownerName})`, owner.endingDebtBasisCents));
    if (owner.excessDistributionGainCents > 0) {
      rows.push(row('Form 7203', '6 less 5', `Excess distribution gain (${owner.ownerName})`, owner.excessDistributionGainCents));
    }
  }
  for (const partner of result.partnerBasis) {
    rows.push(row('Partner basis', 'END', `Ending outside basis (${partner.ownerName})`, partner.endingOutsideBasisCents));
  }
  return reviewOfficerPacket(workspace, {
    form: workspace.form,
    taxYear: result.taxYear,
    entityName: result.entityName || workspace.business.entityName || 'Entity return',
    rows,
    checks: [scheduleLCheck(result, input, 'beginning'), scheduleLCheck(result, input, 'ending'), m2Check(result),
      ...businessReview(workspace, result, input), ...officers, ...reconciliationChecks(workspace.business, result, input.ordinaryDispositionCents)],
  });
}
