/**
 * Form 1040 government-form box catalog covering every official page 1 and page 2 line.
 */
import { form1040QbiDeductionLine, form1040SeniorDeductionLine } from '../federal/schedules-credits.ts';
import { pendingDependentCredits } from '../federal/form1040-diagnostics.ts';
import { sumCents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import {
  BOX_COMPUTED,
  BOX_ESTIMATE,
  BOX_ROLLUP,
  catalogBoxes,
  divSources,
  intSources,
  lineBox,
  rollupSource,
  sourceCountFlags,
  src,
  w2Sources,
  type LineBoxSpec,
} from './government-form-box-core.ts';
import type { GovernmentFormBox, OverrideAdjustment } from './types.ts';

function withheldOrZero(value: number | undefined): number {
  return value ?? 0;
}

function form1099Withholding(input: Form1040Input): number {
  const ints = sumCents((input.forms1099Int ?? []).map((f) => withheldOrZero(f.federalWithheldCents)));
  const divs = sumCents((input.forms1099Div ?? []).map((f) => withheldOrZero(f.federalWithheldCents)));
  const nec = sumCents((input.forms1099Nec ?? []).map((f) => withheldOrZero(f.federalWithheldCents)));
  const ret = sumCents((input.forms1099R ?? []).map((f) => withheldOrZero(f.federalWithheldCents)));
  return ints + divs + nec + ret;
}

function iraGross(input: Form1040Input): number {
  return sumCents((input.forms1099R ?? []).filter((r) => r.isIraDistribution !== false).map((r) => r.grossDistributionCents));
}

function pensionGross(input: Form1040Input): number {
  return sumCents((input.forms1099R ?? []).filter((r) => r.isIraDistribution === false).map((r) => r.grossDistributionCents));
}

function pensionTaxable(input: Form1040Input): number {
  return sumCents((input.forms1099R ?? []).filter((r) => r.isIraDistribution === false).map((r) => r.taxableAmountCents));
}

function line14Amount(result: Form1040Result): number {
  return result.deductionAmountCents + result.qbiDeductionCents + result.seniorDeductionCents;
}

function line18Amount(result: Form1040Result): number {
  return result.regularAndLtcgTaxCents + result.amtCents;
}

function line22Amount(result: Form1040Result): number {
  return Math.max(0, line18Amount(result) - result.childTaxCreditNonrefundableCents - result.schedule3NonrefundableCreditsCents);
}

const REVISED_RETURN_YEAR = 2026;
const SCHEDULE_1A_YEAR = 2025;
const NOT_COMPUTED = new Set(['1b', '1c', '1d', '1e', '1f', '1g', '1h', '6a', '6b', '12f', '24b', '32b', '29', '30', '31', '36', '38']);

function deductionLines(result: Form1040Result): LineBoxSpec[] {
  const year = result.taxYear;
  const qbi = form1040QbiDeductionLine(year);
  const additional = form1040SeniorDeductionLine(year);
  const source = year >= REVISED_RETURN_YEAR ? 'Line 44' : 'Line 38';
  return [
    [['1040', qbi], ['Qualified business income deduction from Form 8995 or Form 8995-A', 'Form 1040 Line ' + qbi], result.qbiDeductionCents, rollupSource('f8995A', 'QBI deduction', 'Form 8995-A'), BOX_ROLLUP],
    [['1040', additional], ['Additional deductions from Schedule 1-A, ' + source, 'Form 1040 Line ' + additional], result.seniorDeductionCents, rollupSource('sch1a', 'Schedule 1-A', source), BOX_ROLLUP],
  ];
}

function newLines(result: Form1040Result): LineBoxSpec[] {
  if (result.taxYear < REVISED_RETURN_YEAR) return [];
  const credits = result.eitcCents + result.additionalChildTaxCreditCents;
  return [
    [['1040', '12f'], ['Charitable gifts by non-itemizers', 'Form 1040 Line 12f'], 0, [], BOX_ROLLUP],
    [['1040', '24b'], ['First installment from Form 1062', 'Form 1040 Line 24b'], 0, [], BOX_ROLLUP],
    [['1040', '24c'], ['Tax before any Form 1062 installment', 'Form 1040 Line 24c'], result.totalTaxCents, rollupSource('1040-24', 'Supported tax only', 'Line 24a'), BOX_ESTIMATE],
    [['1040', '32b'], ['Schedule 3-A adjustment', 'Form 1040 Line 32b'], 0, [], BOX_ROLLUP],
    [['1040', '32c'], ['Other payments before any Schedule 3-A adjustment', 'Form 1040 Line 32c'], credits, rollupSource('1040-32', 'Supported credits only', 'Line 32a'), BOX_ESTIMATE],
  ];
}

function unsupportedLine(line: string, result: Form1040Result): boolean {
  if (line === '25c') return result.form8959?.credit === undefined;
  if (line === '13b') return result.taxYear < SCHEDULE_1A_YEAR;
  return NOT_COMPUTED.has(line);
}

function markIncomplete(box: GovernmentFormBox, result: Form1040Result): GovernmentFormBox {
  const reason = result.wageReview?.box2Note;
  if (reason && ['25a', '25d', '33', '34', '35a', '37'].includes(box.line)) return { ...box, provisionalReason: reason };
  return unsupportedLine(box.line, result) ? { ...box, unsupported: true } : box;
}

function withoutDependentCredits(box: GovernmentFormBox): GovernmentFormBox {
  if (['19', '27', '28'].includes(box.line)) return { ...box, unsupported: true, pyFlags: [] };
  if (['20', '21', '22', '24', '24c', '32', '32c', '33', '34', '35a', '37'].includes(box.line)) {
    return { ...box, estimate: true };
  }
  return box;
}

function page1IncomeSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const wages = w2Sources(input);
  const ints = intSources(input);
  const divs = divSources(input);
  const exempt = intSources(input, true);
  const qualified = divSources(input, true);
  const foreignDiv = (input.forms1099Div ?? []).some((d) => (d.foreignTaxPaidCents ?? 0) > 0) ? 2 : 0;
  const z = 0;
  return [
    [['1040', '1a'], ['Total amount from Form(s) W-2, box 1', 'Form 1040 Line 1a'], result.wagesCents, wages, sourceCountFlags(wages.length, 0)],
    [['1040', '1b'], ['Household employee wages not reported on Form(s) W-2', 'Form 1040 Line 1b'], z, rollupSource('1040-1b', 'Household employee wages', 'Line 1b'), BOX_ROLLUP],
    [['1040', '1c'], ['Tip income not reported on line 1a', 'Form 1040 Line 1c'], z, rollupSource('1040-1c', 'Tip income', 'Line 1c'), BOX_ROLLUP],
    [['1040', '1d'], ['Medicaid waiver payments not reported on Form(s) W-2', 'Form 1040 Line 1d'], z, rollupSource('1040-1d', 'Medicaid waiver payments', 'Line 1d'), BOX_ROLLUP],
    [['1040', '1e'], ['Taxable dependent care benefits from Form 2441, line 26', 'Form 1040 Line 1e'], z, rollupSource('1040-1e', 'Form 2441', 'Line 26'), BOX_ROLLUP],
    [['1040', '1f'], ['Employer-provided adoption benefits from Form 8839, line 31', 'Form 1040 Line 1f'], z, rollupSource('1040-1f', 'Form 8839', 'Line 31'), BOX_ROLLUP],
    [['1040', '1g'], ['Wages from Form 8919, line 6', 'Form 1040 Line 1g'], z, rollupSource('1040-1g', 'Form 8919', 'Line 6'), BOX_ROLLUP],
    [['1040', '1h'], ['Other earned income', 'Form 1040 Line 1h'], z, rollupSource('1040-1h', 'Other earned income', 'Line 1h'), BOX_ROLLUP],
    [['1040', '1z'], ['Add lines 1a through 1h', 'Form 1040 Line 1z'], result.wagesCents, rollupSource('1040-1z', 'Wage rollup', 'Line 1z'), BOX_ROLLUP],
    [['1040', '2a'], ['Tax-exempt interest', 'Form 1040 Line 2a'], result.taxExemptInterestCents, exempt, sourceCountFlags(exempt.length, 0)],
    [['1040', '2b'], ['Taxable interest', 'Form 1040 Line 2b / Schedule B'], result.taxableInterestCents, ints, sourceCountFlags(ints.length, 0)],
    [['1040', '3a'], ['Qualified dividends', 'Form 1040 Line 3a'], result.qualifiedDividendsCents, qualified, sourceCountFlags(qualified.length, 0)],
    [['1040', '3b'], ['Ordinary dividends', 'Form 1040 Line 3b / Schedule B'], result.ordinaryDividendsCents, divs, sourceCountFlags(divs.length, foreignDiv)],
    [['1040', '4a'], ['IRA distributions', 'Form 1040 Line 4a'], iraGross(input), rollupSource('1040-4a', 'IRA distributions', 'Line 4a'), BOX_ROLLUP],
    [['1040', '4b'], ['Taxable amount', 'Form 1040 Line 4b'], result.iraDistributionsTaxableCents, rollupSource('1040-4b', 'Taxable IRA', 'Line 4b'), BOX_ROLLUP],
    [['1040', '5a'], ['Pensions and annuities', 'Form 1040 Line 5a'], pensionGross(input), rollupSource('1040-5a', 'Pensions', 'Line 5a'), BOX_ROLLUP],
    [['1040', '5b'], ['Taxable amount', 'Form 1040 Line 5b'], pensionTaxable(input), rollupSource('1040-5b', 'Taxable pensions', 'Line 5b'), BOX_ROLLUP],
    [['1040', '6a'], ['Social security benefits', 'Form 1040 Line 6a'], z, rollupSource('1040-6a', 'Social security', 'Line 6a'), BOX_ROLLUP],
    [['1040', '6b'], ['Taxable amount', 'Form 1040 Line 6b'], z, rollupSource('1040-6b', 'Taxable social security', 'Line 6b'), BOX_ROLLUP],
    [['1040', '7'], ['Capital gain or (loss). Attach Schedule D if required', 'Form 1040 Line 7a / Schedule D'], result.capitalGainOrLossCents, rollupSource('schD', 'Schedule D', 'Lines 16 and 21'), BOX_COMPUTED],
    [['1040', '8'], ['Additional income from Schedule 1, line 10', 'Form 1040 Line 8'], result.schedule1AdditionalIncomeCents, [src('sch1', 'manual', 'Schedule 1', 'Line 10')], BOX_ROLLUP],
    [['1040', '9'], ['This is your total income', 'Form 1040 Line 9'], result.totalIncomeCents, rollupSource('1040-9', 'Total income', 'Line 9'), BOX_ROLLUP],
    [['1040', '10'], ['Adjustments to income from Schedule 1, line 26', 'Form 1040 Line 10'], result.schedule1AdjustmentsCents, rollupSource('sch1-26', 'Schedule 1 adjustments', 'Line 26'), BOX_ROLLUP],
    [['1040', '11'], ['This is your adjusted gross income', 'Form 1040 Line 11'], result.agiCents, [src('1040-agi', 'manual', 'AGI rollup', 'Line 11')], BOX_ROLLUP],
    [['1040', '12'], ['Standard deduction or itemized deductions (from Schedule A)', 'Form 1040 Line 12'], result.deductionAmountCents, rollupSource('1040-12', 'Deduction', 'Line 12'), BOX_ROLLUP],
    ...deductionLines(result),
    [['1040', '14'], ['Add lines 12, 13a, and 13b', 'Form 1040 Line 14'], line14Amount(result), rollupSource('1040-14', 'Deduction total', 'Line 14'), BOX_ROLLUP],
    [['1040', '15'], ['This is your taxable income', 'Form 1040 Line 15'], result.taxableIncomeCents, [src('1040-ti', 'manual', 'Taxable income', 'Line 15')], BOX_ROLLUP],
  ];
}

function withholdingSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const review = result.wageReview;
  const sources = w2Sources(input, true);
  const w2Wh = sumCents(sources.map(s => s.contributionCents ?? 0));
  const f1099Wh = form1099Withholding(input);
  const box2 = review?.box2Note ? BOX_ESTIMATE : sourceCountFlags(sources.length, 0);
  const total = review?.incomplete ? BOX_ESTIMATE : BOX_ROLLUP;
  return [
    [['1040', '25a'], ['Federal income tax withheld from Form(s) W-2', 'Form 1040 Line 25a'], w2Wh, sources, box2, review?.pendingBox2],
    [['1040', '25b'], ['Federal income tax withheld from Form(s) 1099', 'Form 1040 Line 25b'], f1099Wh, rollupSource('1040-25b', '1099 withholding', 'Line 25b'), BOX_ROLLUP],
    [['1040', '25c'], ['Federal income tax withheld from other forms', 'Form 1040 Line 25c'], result.federalWithholdingCents - w2Wh - f1099Wh, rollupSource('1040-25c', 'Other withholding', 'Line 25c'), BOX_ROLLUP],
    [['1040', '25d'], ['Add lines 25a through 25c', 'Form 1040 Line 25d'], result.federalWithholdingCents, rollupSource('1040-25d', 'Total withholding', 'Line 25d'), total, review?.pendingTotal],
  ];
}

function page2TaxSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  return [
    [['1040', '16'], ['Tax (see instructions)', 'Form 1040 Line 16'], result.regularAndLtcgTaxCents, rollupSource('1040-16', 'Income tax', 'Line 16'), BOX_ROLLUP],
    [['1040', '17'], ['Amount from Schedule 2, line 3', 'Form 1040 Line 17'], result.amtCents, rollupSource('sch2-3', 'Schedule 2 line 3', 'Line 3'), BOX_ROLLUP],
    [['1040', '18'], ['Add lines 16 and 17', 'Form 1040 Line 18'], line18Amount(result), rollupSource('1040-18', 'Tax plus Schedule 2', 'Line 18'), BOX_ROLLUP],
    [['1040', '19'], ['Child tax credit or credit for other dependents from Schedule 8812', 'Form 1040 Line 19'], result.childTaxCreditNonrefundableCents, rollupSource('sch8812', 'Schedule 8812', 'CTC'), BOX_ROLLUP],
    [['1040', '20'], ['Amount from Schedule 3, line 8', 'Form 1040 Line 20'], result.schedule3NonrefundableCreditsCents, rollupSource('sch3-8', 'Schedule 3 line 8', 'Line 8'), BOX_ROLLUP],
    [['1040', '21'], ['Add lines 19 and 20', 'Form 1040 Line 21'], result.childTaxCreditNonrefundableCents + result.schedule3NonrefundableCreditsCents, rollupSource('1040-21', 'Credits total', 'Line 21'), BOX_ROLLUP],
    [['1040', '22'], ['Subtract line 21 from line 18. If zero or less, enter -0-', 'Form 1040 Line 22'], line22Amount(result), rollupSource('1040-22', 'Tax after credits', 'Line 22'), BOX_ROLLUP],
    [['1040', '23'], ['Other taxes, including self-employment tax, from Schedule 2, line 21', 'Form 1040 Line 23'], result.schedule2OtherTaxesCents, rollupSource('sch2-21', 'Schedule 2 line 21', 'Line 21'), BOX_ROLLUP],
    [['1040', '24'], ['This is your total tax', 'Form 1040 Line 24'], result.totalTaxCents, [src('1040-tax', 'manual', 'Total tax', 'Line 24')], BOX_ROLLUP],
    ...withholdingSpecs(result, input),
    [['1040', '26'], [`${input.taxYear} estimated tax payments and amount applied from ${input.taxYear - 1} return`, 'Form 1040 Line 26'], result.estimatedPaymentsCents, rollupSource('1040-26', 'Estimated payments', 'Line 26'), BOX_ROLLUP],
  ];
}

function page2PaymentSpecs(result: Form1040Result): LineBoxSpec[] {
  const z = 0;
  const otherPayments = result.eitcCents + result.additionalChildTaxCreditCents;
  return [
    [['1040', '27'], ['Earned income credit (EIC)', 'Form 1040 Line 27'], result.eitcCents, rollupSource('1040-27', 'EIC', 'Line 27'), BOX_ROLLUP],
    [['1040', '28'], ['Additional child tax credit from Schedule 8812', 'Form 1040 Line 28'], result.additionalChildTaxCreditCents, rollupSource('1040-28', 'ACTC', 'Line 28'), BOX_ROLLUP],
    [['1040', '29'], ['American opportunity credit from Form 8863, line 8', 'Form 1040 Line 29'], z, rollupSource('1040-29', 'AOC', 'Line 29'), BOX_ROLLUP],
    [['1040', '30'], ['Refundable adoption credit from Form 8839, line 13', 'Form 1040 Line 30'], z, rollupSource('1040-30', 'Form 8839', 'Line 13'), BOX_ROLLUP],
    [['1040', '31'], ['Amount from Schedule 3, line 15', 'Form 1040 Line 31'], z, rollupSource('sch3-15', 'Schedule 3 line 15', 'Line 15'), BOX_ROLLUP],
    [['1040', '32'], ['Add lines 27a, 28, 29, 30, and 31. These are your total other payments and refundable credits', 'Form 1040 Line 32'], otherPayments, rollupSource('1040-32', 'Other payments', 'Line 32'), BOX_ESTIMATE],
    [['1040', '33'], ['Add lines 25d, 26, and 32. These are your total payments', 'Form 1040 Line 33'], result.totalPaymentsCents, rollupSource('1040-33', 'Total payments', 'Line 33'), BOX_ESTIMATE],
    [['1040', '34'], ['If line 33 is more than line 24, subtract line 24 from line 33. This is the amount you overpaid', 'Form 1040 Line 34'], result.refundCents, rollupSource('1040-34', 'Overpaid', 'Line 34'), BOX_ESTIMATE],
    [['1040', '35a'], ['Amount of line 34 you want refunded to you', 'Form 1040 Line 35a'], result.refundCents, rollupSource('1040-35a', 'Refund', 'Line 35a'), BOX_ESTIMATE],
    [['1040', '36'], [`Amount of line 34 you want applied to your ${result.taxYear + 1} estimated tax`, 'Form 1040 Line 36'], z, rollupSource('1040-36', 'Applied to estimates', 'Line 36'), BOX_ROLLUP],
    [['1040', '37'], ['Subtract line 33 from line 24. This is the amount you owe', 'Form 1040 Line 37'], result.amountOwedCents, rollupSource('1040-37', 'Amount you owe', 'Line 37'), BOX_ESTIMATE],
    [['1040', '38'], ['Estimated tax penalty', 'Form 1040 Line 38'], z, rollupSource('1040-38', 'Estimated tax penalty', 'Line 38'), BOX_ROLLUP],
  ];
}

/** Build every official Form 1040 page 1 and page 2 box. */
export function build1040Boxes(
  result: Form1040Result,
  input: Form1040Input,
  prior: Readonly<Record<string, number>>,
  adjustments: readonly OverrideAdjustment[],
): GovernmentFormBox[] {
  const specs = [
    ...page1IncomeSpecs(result, input),
    ...page2TaxSpecs(result, input),
    ...page2PaymentSpecs(result),
    ...newLines(result),
  ].map(lineBox);
  const boxes = catalogBoxes(prior, adjustments, specs).map(box => markIncomplete(box, result));
  return pendingDependentCredits(input) ? boxes.map(withoutDependentCredits) : boxes;
}
