/**
 * Honest internal tie-out checks. A check that does not apply is labeled as such.
 * Never hardcode a balanced pass.
 */
import type { BusinessReturnResult } from '../federal/business-types.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { InternalCheck, InternalTieOut, ReturnWorkspace } from './types.ts';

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

function scheduleLCheck(result: BusinessReturnResult): InternalCheck {
  const end = result.scheduleL?.ending ?? null;
  if (end === null) {
    return notApplicable('schedule-l', 'Schedule L Assets = Liabilities + Equity', 'Schedule L ending balances have not been entered.');
  }
  const differenceCents = end.totalAssetsCents - end.totalLiabilitiesAndEquityCents;
  return check({
    checkId: 'schedule-l',
    label: 'Internal check: Schedule L Assets = Liabilities + Equity',
    applies: true,
    passed: differenceCents === 0,
    detail: differenceCents === 0
      ? 'Ending Schedule L balances internally.'
      : 'Ending Schedule L does not balance. This is an internal arithmetic check, not an external grader result.',
    leftCents: end.totalAssetsCents,
    rightCents: end.totalLiabilitiesAndEquityCents,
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

/** Build the 1040 internal tie-out. Schedule L does not apply. */
export function build1040InternalTieOut(workspace: ReturnWorkspace, result: Form1040Result): InternalTieOut {
  return {
    form: '1040',
    taxYear: result.taxYear,
    entityName: `${workspace.individual.taxpayer.firstName} ${workspace.individual.taxpayer.lastName}`.trim() || 'Individual return',
    rows: [
      row('Form 1040', '1a', 'Wages', result.wagesCents),
      row('Form 1040', '11', 'Adjusted gross income', result.agiCents),
      row('Form 1040', '15', 'Taxable income', result.taxableIncomeCents),
      row('Form 1040', '24', 'Total tax', result.totalTaxCents),
      row('Schedule C', '31', 'Net profit or (loss)', result.scheduleCNetProfitCents),
      row('Schedule E', '26', 'Rental income or (loss)', result.scheduleENetIncomeCents),
      row('Schedule D', '16', 'Capital gain or (loss)', result.capitalGainOrLossCents),
      row('Form 8582', 'CF', 'Disallowed passive loss carryforward', result.form8582DisallowedLossCents),
      row('Form 6781', '8', 'Section 1256 short-term (40%)', result.form6781ShortTermCents),
      row('Form 6781', '9', 'Section 1256 long-term (60%)', result.form6781LongTermCents),
    ],
    checks: [
      notApplicable('schedule-l', 'Schedule L balance sheet', 'Schedule L does not apply to Form 1040.'),
      check({
        checkId: 'agi-taxable',
        label: 'Internal check: taxable income does not exceed AGI',
        applies: true,
        passed: result.taxableIncomeCents <= result.agiCents || result.agiCents < 0,
        detail: 'Taxable income compared with AGI after deductions.',
        leftCents: result.taxableIncomeCents,
        rightCents: result.agiCents,
        differenceCents: result.taxableIncomeCents - result.agiCents,
      }),
    ],
  };
}

/** Build the business-return internal tie-out. */
export function buildBusinessInternalTieOut(workspace: ReturnWorkspace, result: BusinessReturnResult): InternalTieOut {
  const rows = [
    row(`Form ${result.form}`, '21', 'Ordinary business income / (loss)', result.ordinaryBusinessIncomeCents),
    row(`Form ${result.form}`, 'GP', 'Gross profit / total income', result.grossProfitCents),
  ];
  if (result.scheduleL?.ending) {
    rows.push(row('Schedule L', '15', 'Total assets (12/31)', result.scheduleL.ending.totalAssetsCents));
    rows.push(row('Schedule L', '27', 'Total liabilities and equity (12/31)', result.scheduleL.ending.totalLiabilitiesAndEquityCents));
  }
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
    checks: [scheduleLCheck(result), m2Check(result)],
  };
}
