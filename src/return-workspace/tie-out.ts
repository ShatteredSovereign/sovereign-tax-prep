/**
 * Honest internal tie-out checks. A check that does not apply is labeled as such.
 * Never hardcode a balanced pass.
 */
import { walletReview } from '../activity/wallet-review.ts';
import { reconciliationChecks } from './business-schedules.ts';
import { workspaceToForm1040Input } from './map-input.ts';
import { scheduleDTotals } from '../federal/dispositions.ts';
import type { BusinessReturnResult } from '../federal/business-types.ts';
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

function scheduleLCheck(result: BusinessReturnResult, period: 'beginning' | 'ending'): InternalCheck {
  const column = result.scheduleL?.[period];
  const checkId = period === 'beginning' ? 'schedule-l-beginning' : 'schedule-l';
  const label = `Schedule L ${period} assets equal liabilities and equity`;
  if (!column) {
    return notApplicable(checkId, label, `Schedule L ${period} balances have not been entered.`);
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

function investmentCheck(workspace: ReturnWorkspace, result: Form1040Result) {
  const d = scheduleDTotals(workspaceToForm1040Input(workspace));
  const short = d.shortCovered + d.shortNoncovered + d.shortOther + d.shortK1 + result.form6781ShortTermCents;
  const long = d.longCovered + d.longNoncovered + d.longOther + d.longK1 + d.distributions + result.form6781LongTermCents;
  const papers = workspace.individual;
  const net = short + long - papers.shortTermCapitalLossCarryforwardCents - papers.longTermCapitalLossCarryforwardCents;
  const carried = result.salyCarryforwards.shortTermCapitalLossCents + result.salyCarryforwards.longTermCapitalLossCents;
  const accounted = result.capitalGainOrLossCents - carried;
  const applies = Boolean(workspace.activity.length || papers.forms1099B.length || d.shortK1 || d.longK1 || net || accounted);
  const reconciliation = check({
    checkId: 'capital', label: 'Schedule D to Form 1040 and next year',
    applies, passed: applies ? net === accounted : null,
    detail: 'Net dispositions, distributions, K-1 gains or losses and contracts less prior losses compared with the amount on Form 1040 less losses carried forward.',
    leftCents: net, rightCents: accounted, differenceCents: net - accounted,
  });
  return { net, reconciliation };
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

/** Build the 1040 internal tie-out. Schedule L does not apply. */
export function build1040InternalTieOut(workspace: ReturnWorkspace, result: Form1040Result): InternalTieOut {
  const wallet = walletReview(workspace);
  const capital = investmentCheck(workspace, result);
  return {
    wallet,
    form: '1040',
    taxYear: result.taxYear,
    entityName: `${workspace.individual.taxpayer.firstName} ${workspace.individual.taxpayer.lastName}`.trim() || 'Individual return',
    rows: [
      row('Form 1040', '1a', 'Wages', result.wagesCents),
      row('Form 1040', '2b', 'Taxable interest', result.taxableInterestCents),
      row('Form 1040', '3b', 'Ordinary dividends', result.ordinaryDividendsCents),
      row('Form 1040', '7a', 'Capital gain or deductible loss', result.capitalGainOrLossCents),
      row('Schedule 1', '8v', 'Digital asset income from staking', wallet.stakingCents),
      row('Form 1040', '11a', 'Adjusted gross income', result.agiCents),
      row('Form 1040', '14', 'Total deductions', result.deductionAmountCents + result.seniorDeductionCents + result.qbiDeductionCents),
      row('Form 1040', '15', 'Taxable income', result.taxableIncomeCents),
      row('Form 1040', result.taxYear === SPLIT_TAX_YEAR ? '24a' : '24', 'Total tax on entered items', result.totalTaxCents),
      row('Form 1040', '25d', 'Federal income tax withheld', result.federalWithholdingCents),
      row('Form 1040', '33', 'Payments on entered items', result.totalPaymentsCents),
      row('Form 1040', '34', 'Estimated overpayment', result.refundCents),
      row('Form 1040', '37', 'Estimated amount due', result.amountOwedCents),
      row('Schedule C', '31', 'Net profit or (loss)', result.scheduleCNetProfitCents),
      row('Schedule E', '26', 'Rental income or (loss)', result.scheduleENetIncomeCents),
      row('Schedule D', '16', 'Net capital gain or (loss)', capital.net),
      row('Next year', '6', 'Short-term loss carryforward', result.salyCarryforwards.shortTermCapitalLossCents),
      row('Next year', '14', 'Long-term loss carryforward', result.salyCarryforwards.longTermCapitalLossCents),
      row('Form 8582', 'CF', 'Disallowed passive loss carryforward', result.form8582DisallowedLossCents),
      row('Form 6781', '8', 'Section 1256 short-term (40%)', result.form6781ShortTermCents),
      row('Form 6781', '9', 'Section 1256 long-term (60%)', result.form6781LongTermCents),
    ],
    checks: [
      notApplicable('schedule-l', 'Schedule L balance sheet', 'Schedule L does not apply to Form 1040.'),
      capital.reconciliation,
      incomeCheck(result),
    ],
  };
}

function businessRows(result: BusinessReturnResult) {
  const partnership = result.form === '1065';
  const rows = [
    row(`Form ${result.form}`, partnership ? '23' : '22', 'Ordinary business income (loss)', result.ordinaryBusinessIncomeCents),
    row(`Form ${result.form}`, '3', 'Gross profit', result.grossProfitCents),
  ];
  if (result.scheduleL?.ending) {
    rows.push(row('Schedule L', partnership ? '14' : '15', 'Total assets (12/31)', result.scheduleL.ending.totalAssetsCents));
    rows.push(row('Schedule L', partnership ? '22' : '27', 'Total liabilities and equity (12/31)', result.scheduleL.ending.totalLiabilitiesAndEquityCents));
  }
  return rows;
}

function needsReview(checkId: string, label: string, detail: string): InternalCheck {
  return { ...notApplicable(checkId, label, detail), applies: true, passed: false };
}

function partnerDebtChecks(result: BusinessReturnResult, total: number): InternalCheck[] {
  const shares = result.partnerBasis.reduce((sum, p) => sum + p.recourseLiabilitiesShareCents +
    p.nonrecourseLiabilitiesShareCents + p.qualifiedNonrecourseLiabilitiesShareCents, 0);
  if (shares <= total) return [];
  return [{
    ...needsReview('partner-liabilities', 'Partner liabilities', 'Partner liability shares exceed Schedule L liabilities. Review the book and tax differences.'),
    leftCents: shares, rightCents: total, differenceCents: shares - total,
  }];
}

function ownerDebtChecks(ws: ReturnWorkspace, result: BusinessReturnResult): InternalCheck[] {
  const end = result.scheduleL?.ending;
  if (!end || !result.k1s.length) return [];
  if (result.form === '1065') return partnerDebtChecks(result, end.totalLiabilitiesCents);
  return shareholderDebtChecks(ws, result);
}

function shareholderDebtChecks(ws: ReturnWorkspace, result: BusinessReturnResult): InternalCheck[] {
  if (result.form7203.length !== result.k1s.length) return [];
  const reported = ws.business.scheduleLEnding?.loansFromOwnersCents ?? 0;
  const outstanding = result.form7203.reduce((sum, owner) => sum + owner.endingLoanBalanceCents, 0);
  if (reported === outstanding) return [];
  return [{
    ...needsReview('shareholder-loans', 'Shareholder loans', 'Compare Schedule L line 19 with total ending principal on Form 7203 line 20.'),
    leftCents: reported, rightCents: outstanding, differenceCents: reported - outstanding,
  }];
}

function missingAcquisition(ws: ReturnWorkspace): boolean {
  const year = String(ws.taxYear);
  return ws.dispositions.some(sale => !sale.assetId && !sale.acquisitionDate && sale.dateSold.startsWith(year));
}

function businessReview(ws: ReturnWorkspace, result: BusinessReturnResult): InternalCheck[] {
  const checks = ownerDebtChecks(ws, result);
  if (ws.business.owners.some(owner => owner.basisPending)) {
    checks.push(needsReview('missing-basis', 'Owner opening basis', 'Enter opening basis on the owner workpaper. Use zero only when verified.'));
  }
  const fallback = ws.business.distributionsCents;
  const actual = ws.business.owners.reduce((sum, owner) => sum + (owner.distributionsCents ?? 0), 0);
  if (fallback && actual && fallback !== actual) {
    checks.push({
      ...needsReview('owner-draws', 'Owner distributions', 'The return uses owner amounts. Review the different total entered on the business workpaper.'),
      leftCents: fallback, rightCents: actual, differenceCents: fallback - actual,
    });
  }
  if (missingAcquisition(ws)) {
    checks.push(needsReview('sale-period', 'Form 4797 holding period', 'An earlier unlinked sale has no acquisition date. Verify the prior gain or loss classification.'));
  }
  return checks;
}

/** Build the business-return internal tie-out. */
export function buildBusinessInternalTieOut(workspace: ReturnWorkspace, result: BusinessReturnResult): InternalTieOut {
  const rows = businessRows(result);
  for (const owner of result.form7203) {
    rows.push(row('Form 7203', '15', `Ending stock basis (${owner.ownerName})`, owner.endingStockBasisCents));
    rows.push(row('Form 7203', '31', `Ending debt basis (${owner.ownerName})`, owner.endingDebtBasisCents));
  }
  for (const partner of result.partnerBasis) {
    rows.push(row('Partner basis', 'END', `Ending outside basis (${partner.ownerName})`, partner.endingOutsideBasisCents));
  }
  return {
    form: workspace.form,
    taxYear: result.taxYear,
    entityName: result.entityName || workspace.business.entityName || 'Entity return',
    rows,
    checks: [scheduleLCheck(result, 'beginning'), scheduleLCheck(result, 'ending'), m2Check(result),
      ...businessReview(workspace, result), ...reconciliationChecks(workspace.business, result)],
  };
}
