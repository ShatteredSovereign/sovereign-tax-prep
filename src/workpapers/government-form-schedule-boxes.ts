/**
 * Schedule 1/2/3/A/B/C/D/E/F/SE government-form boxes with official IRS line numbers.
 */
import { sumDepreciation } from '../federal/schedules-income.ts';
import { adjustedSeEarnings } from '../federal/schedules-tax.ts';
import { additionalTaxSpecs, alignedTaxPrior } from './additional-tax-lines.ts';
import { scheduleDTotals } from '../federal/dispositions.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import {
  BOX_COMPUTED,
  BOX_EDGE_COMPUTED,
  BOX_EDGE_ROLLUP,
  BOX_ROLLUP,
  catalogBoxes,
  divSources,
  intSources,
  k1Sources,
  lineBox,
  rollupSource,
  sourceCountFlags,
  src,
  type LineBoxSpec,
} from './government-form-box-core.ts';
import type { GovernmentFormBox, OverrideAdjustment } from './types.ts';

function sch1Specs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const z = 0;
  const digitalIncome = input.digitalAssetIncomeCents ?? 0;
  const totalOtherIncome = input.otherIncomeCents ?? 0;
  return [
    [['sch1', '1'], ['Taxable refunds, credits, or offsets of state and local income taxes', 'Schedule 1 Line 1'], z, rollupSource('sch1-1', 'State refunds', 'Line 1'), BOX_ROLLUP],
    [['sch1', '2a'], ['Alimony received', 'Schedule 1 Line 2a'], z, rollupSource('sch1-2a', 'Alimony received', 'Line 2a'), BOX_ROLLUP],
    [['sch1', '3'], ['Business income or (loss). Attach Schedule C', 'Schedule 1 Line 3'], result.scheduleCNetProfitCents, [src('schC-0', 'manual', 'Schedule C', 'Line 31')], BOX_ROLLUP],
    [['sch1', '4'], ['Other gains or (losses). Attach Form 4797', 'Schedule 1 Line 4'], input.form4797OrdinaryGainLossCents ?? 0, rollupSource('f4797', 'Form 4797', 'Line 17'), BOX_ROLLUP],
    [['sch1', '5'], ['Rental real estate, royalties, partnerships, S corporations, trusts, etc. Attach Schedule E', 'Schedule 1 Line 5'], result.scheduleENetIncomeCents, [src('schE-0', 'manual', 'Schedule E', 'Line 41')], BOX_ROLLUP],
    [['sch1', '6'], ['Farm income or (loss). Attach Schedule F', 'Schedule 1 Line 6'], result.scheduleFNetProfitCents, rollupSource('schF', 'Schedule F', 'Line 34'), BOX_ROLLUP],
    [['sch1', '7'], ['Unemployment compensation', 'Schedule 1 Line 7'], z, rollupSource('sch1-7', 'Unemployment', 'Line 7'), BOX_ROLLUP],
    [['sch1', '8v'], ['Ordinary income from digital assets', 'Schedule 1 Line 8v'], digitalIncome, rollupSource('sch1-8v', 'Digital asset income', 'Line 8v'), BOX_ROLLUP],
    [['sch1', '8z'], ['Other income', 'Schedule 1 Line 8z'], totalOtherIncome - digitalIncome, rollupSource('sch1-8z', 'Other income', 'Line 8z'), BOX_ROLLUP],
    [['sch1', '9'], ['Total other income. Add lines 8a through 8z', 'Schedule 1 Line 9'], totalOtherIncome, rollupSource('sch1-9', 'Other income total', 'Line 9'), BOX_ROLLUP],
    [['sch1', '10'], ['Combine lines 1 through 7 and 9. This is your additional income', 'Schedule 1 Line 10'], result.schedule1AdditionalIncomeCents, [src('sch1', 'manual', 'Schedule 1', 'Line 10')], BOX_ROLLUP],
    [['sch1', '11'], ['Educator expenses', 'Schedule 1 Line 11'], z, rollupSource('sch1-11', 'Educator expenses', 'Line 11'), BOX_ROLLUP],
    [['sch1', '13'], ['Health savings account deduction. Attach Form 8889', 'Schedule 1 Line 13'], z, rollupSource('sch1-13', 'HSA', 'Line 13'), BOX_ROLLUP],
    [['sch1', '15'], ['Deductible part of self-employment tax. Attach Schedule SE', 'Schedule 1 Line 15'], result.deductibleHalfSeTaxCents, [src('schSE', 'manual', 'Schedule SE', 'Line 13')], BOX_ROLLUP],
    [['sch1', '17'], ['Self-employed health insurance deduction', 'Schedule 1 Line 17'], z, rollupSource('sch1-17', 'SE health insurance', 'Line 17'), BOX_ROLLUP],
    [['sch1', '20'], ['IRA deduction', 'Schedule 1 Line 20'], z, rollupSource('sch1-20', 'IRA deduction', 'Line 20'), BOX_ROLLUP],
    [['sch1', '21'], ['Student loan interest deduction', 'Schedule 1 Line 21'], z, rollupSource('sch1-21', 'Student loan interest', 'Line 21'), BOX_ROLLUP],
    [['sch1', '26'], ['Add lines 11 through 23 and 25. These are your adjustments to income', 'Schedule 1 Line 26'], result.schedule1AdjustmentsCents, rollupSource('sch1-26', 'Adjustments total', 'Line 26'), BOX_ROLLUP],
  ];
}


function sch3Specs(result: Form1040Result): LineBoxSpec[] {
  const z = 0;
  return [
    [['sch3', '1'], ['Foreign tax credit. Attach Form 1116 if required', 'Schedule 3 Line 1 / Form 1116'], result.foreignTaxCreditCents, [src('f1116', '1099-div', 'Form 1116', 'Line 24')], BOX_EDGE_COMPUTED],
    [['sch3', '2'], ['Credit for child and dependent care expenses from Form 2441, line 11', 'Schedule 3 Line 2'], z, rollupSource('sch3-2', 'Form 2441', 'Line 11'), BOX_ROLLUP],
    [['sch3', '3'], ['Education credits from Form 8863, line 19', 'Schedule 3 Line 3'], z, rollupSource('sch3-3', 'Form 8863', 'Line 19'), BOX_ROLLUP],
    [['sch3', '4'], ['Retirement savings contributions credit. Attach Form 8880', 'Schedule 3 Line 4'], result.saversCreditCents, rollupSource('sch3-4', 'Saver\'s credit', 'Line 4'), BOX_ROLLUP],
    [['sch3', '6z'], ['Other nonrefundable credits', 'Schedule 3 Line 6z'], z, rollupSource('sch3-6z', 'Other credits', 'Line 6z'), BOX_ROLLUP],
    [['sch3', '8'], ['Add lines 1 through 4, 5a, 5b, and 7. Enter here and on Form 1040, line 20', 'Schedule 3 Line 8'], result.schedule3NonrefundableCreditsCents, rollupSource('sch3-8', 'Schedule 3 total', 'Line 8'), BOX_ROLLUP],
    [['sch3', '9'], ['Net premium tax credit. Attach Form 8962', 'Schedule 3 Line 9'], z, rollupSource('sch3-9', 'Form 8962', 'Line 9'), BOX_ROLLUP],
    [['sch3', '15'], ['Add lines 9 through 12 and 14. Enter here and on Form 1040, line 31', 'Schedule 3 Line 15'], z, rollupSource('sch3-15', 'Other payments', 'Line 15'), BOX_ROLLUP],
  ];
}

function centsOrZero(value: number | undefined): number {
  return value ?? 0;
}

function schASpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const a = input.scheduleA;
  const medical = centsOrZero(a?.medicalExpensesCents);
  const salt = centsOrZero(a?.stateAndLocalTaxesCents);
  const mortgage = centsOrZero(a?.mortgageInterestCents);
  const charity = centsOrZero(a?.charitableContributionsCents);
  const z = 0;
  return [
    [['schA', '1'], ['Medical and dental expenses', 'Schedule A Line 1'], medical, rollupSource('scha-1', 'Medical', 'Line 1'), BOX_ROLLUP],
    [['schA', '2'], ['Enter amount from Form 1040, line 11', 'Schedule A Line 2'], result.agiCents, rollupSource('scha-2', 'AGI', 'Line 2'), BOX_ROLLUP],
    [['schA', '4'], ['Subtract line 3 from line 1. If line 3 is more than line 1, enter -0-', 'Schedule A Line 4'], z, rollupSource('scha-4', 'Medical deduction', 'Line 4'), BOX_ROLLUP],
    [['schA', '5a'], ['State and local income taxes or general sales taxes', 'Schedule A Line 5a'], salt, rollupSource('scha-5a', 'SALT', 'Line 5a'), BOX_ROLLUP],
    [['schA', '5e'], ['Add lines 5a through 5d', 'Schedule A Line 5e'], salt, rollupSource('scha-5e', 'SALT total', 'Line 5e'), BOX_ROLLUP],
    [['schA', '7'], ['Add lines 5e and 6', 'Schedule A Line 7'], salt, rollupSource('scha-7', 'Taxes paid', 'Line 7'), BOX_ROLLUP],
    [['schA', '8a'], ['Home mortgage interest and points reported to you on Form 1098', 'Schedule A Line 8a'], mortgage, rollupSource('scha-8a', 'Mortgage interest', 'Line 8a'), BOX_ROLLUP],
    [['schA', '8e'], ['Add lines 8a through 8c', 'Schedule A Line 8e'], mortgage, rollupSource('scha-8e', 'Interest total', 'Line 8e'), BOX_ROLLUP],
    [['schA', '10'], ['Add lines 8e and 9', 'Schedule A Line 10'], mortgage, rollupSource('scha-10', 'Interest paid', 'Line 10'), BOX_ROLLUP],
    [['schA', '11'], ['Gifts by cash or check', 'Schedule A Line 11'], charity, rollupSource('scha-11', 'Cash gifts', 'Line 11'), BOX_ROLLUP],
    [['schA', '14'], ['Add lines 11 through 13', 'Schedule A Line 14'], charity, rollupSource('scha-14', 'Gifts total', 'Line 14'), BOX_ROLLUP],
    [['schA', '17'], ['Add lines 4 through 16. This is your total itemized deductions', 'Schedule A Line 17'], result.itemizedDeductionCents, [src('scha', 'manual', 'Schedule A', 'Line 17')], BOX_ROLLUP],
  ];
}

function schBSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const ints = intSources(input);
  const divs = divSources(input);
  return [
    [['schB', '2'], ['Add the amounts on line 1. Taxable interest', 'Schedule B Line 2'], result.taxableInterestCents, ints, sourceCountFlags(ints.length, 0)],
    [['schB', '4'], ['Subtract line 3 from line 2', 'Schedule B Line 4'], result.taxableInterestCents, ints, BOX_COMPUTED],
    [['schB', '6'], ['Add the amounts on line 5. Ordinary dividends', 'Schedule B Line 6'], result.ordinaryDividendsCents, divs, BOX_COMPUTED],
  ];
}

function schCSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const biz = (input.scheduleC ?? [])[0];
  const gross = centsOrZero(biz?.grossReceiptsCents);
  const returns = centsOrZero(biz?.returnsAndAllowancesCents);
  const cost = centsOrZero(biz?.costOfGoodsSoldCents);
  const net = gross - returns;
  const profit = net - cost;
  const depreciation = sumDepreciation(input.fixedAssets, 'schedule-c');
  const expenses = centsOrZero(biz?.operatingExpensesCents) + depreciation;
  const meals: LineBoxSpec[] = biz?.expenseDetail ? [
    [['schC', '24b'], ['Deductible meals', 'Schedule C Line 24b'], biz.expenseDetail.mealsCents, rollupSource('schC-24b', 'Deductible meals', 'Line 24b'), BOX_ROLLUP],
  ] : [];
  return [
    [['schC', '1'], ['Gross receipts or sales', 'Schedule C Line 1'], gross, [src('schC-0', 'manual', 'Schedule C books', 'Line 1')], BOX_COMPUTED],
    [['schC', '2'], ['Returns and allowances', 'Schedule C Line 2'], returns, rollupSource('schC-2', 'Returns', 'Line 2'), BOX_ROLLUP],
    [['schC', '3'], ['Subtract line 2 from line 1', 'Schedule C Line 3'], net, rollupSource('schC-3', 'Net receipts', 'Line 3'), BOX_ROLLUP],
    [['schC', '4'], ['Cost of goods sold', 'Schedule C Line 4'], cost, rollupSource('schC-4', 'Cost of goods sold', 'Line 4'), BOX_ROLLUP],
    [['schC', '5'], ['Gross profit. Subtract line 4 from line 3', 'Schedule C Line 5'], profit, rollupSource('schC-5', 'Gross profit', 'Line 5'), BOX_ROLLUP],
    [['schC', '7'], ['Gross income. Add lines 5 and 6', 'Schedule C Line 7'], profit, rollupSource('schC-7', 'Gross income', 'Line 7'), BOX_ROLLUP],
    [['schC', '13'], ['Depreciation and section 179 expense deduction', 'Schedule C Line 13'], depreciation, rollupSource('schC-13', 'Form 4562', 'Line 13'), BOX_ROLLUP],
    ...meals,
    [['schC', '28'], ['Total expenses before expenses for business use of home', 'Schedule C Line 28'], expenses, rollupSource('schC-28', 'Total expenses', 'Line 28'), BOX_ROLLUP],
    [['schC', '31'], ['Net profit or (loss)', 'Schedule C Line 31'], result.scheduleCNetProfitCents, [src('schC-0', 'manual', 'Schedule C books', 'Line 31')], BOX_COMPUTED],
  ];
}

function carryoverCents(value: number | undefined): number {
  return value ?? 0;
}

function scheduleDSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const z = 0;
  const stCarry = carryoverCents(input.priorYearSaly?.shortTermCapitalLossCarryforwardCents);
  const ltCarry = carryoverCents(input.priorYearSaly?.longTermCapitalLossCarryforwardCents);
  const d = scheduleDTotals(input);
  const stNet = d.shortCovered + d.shortNoncovered + d.shortOther + d.shortK1 + result.form6781ShortTermCents - stCarry;
  const ltNet = d.longCovered + d.longNoncovered + d.longOther + d.longK1 + d.distributions + result.form6781LongTermCents - ltCarry;
  return [
    [['schD', '1a'], ['Short-term totals, basis reported, no adjustments', 'Schedule D Line 1a'], z, rollupSource('schD-1a', 'Short-term covered', 'Line 1a'), BOX_ROLLUP],
    [['schD', '1b'], ['Short-term Form 8949 Box A or G', 'Schedule D Line 1b'], d.shortCovered, rollupSource('schD-1b', '8949 Box A or G', 'Line 1b'), BOX_ROLLUP],
    [['schD', '2'], ['Short-term Form 8949 Box B or H', 'Schedule D Line 2'], d.shortNoncovered, rollupSource('schD-2', '8949 Box B or H', 'Line 2'), BOX_ROLLUP],
    [['schD', '3'], ['Short-term Form 8949 Box C or I', 'Schedule D Line 3'], d.shortOther, rollupSource('schD-3', '8949 Box C or I', 'Line 3'), BOX_ROLLUP],
    [['schD', '4'], ['Short-term gain or (loss) from Forms 6252, 4684, 6781, and 8824', 'Schedule D Line 4'], result.form6781ShortTermCents, [src('f6781', 'manual', 'Form 6781', 'Line 8')], BOX_COMPUTED],
    [['schD', '5'], ['Net short-term gain or (loss) from Schedule K-1', 'Schedule D Line 5'], d.shortK1, k1Sources(input, 'short'), BOX_ROLLUP],
    [['schD', '6'], ['Short-term capital loss carryover', 'Schedule D Line 6'], -stCarry, rollupSource('schD-6', 'ST carryover', 'Line 6'), BOX_ROLLUP],
    [['schD', '7'], ['Net short-term capital gain or (loss)', 'Schedule D Line 7'], stNet, rollupSource('schD-7', 'Short-term', 'Line 7'), BOX_ROLLUP],
    [['schD', '8a'], ['Long-term totals, basis reported, no adjustments', 'Schedule D Line 8a'], z, rollupSource('schD-8a', 'Long-term covered', 'Line 8a'), BOX_ROLLUP],
    [['schD', '8b'], ['Long-term Form 8949 Box D or J', 'Schedule D Line 8b'], d.longCovered, rollupSource('schD-8b', '8949 Box D or J', 'Line 8b'), BOX_ROLLUP],
    [['schD', '9'], ['Long-term Form 8949 Box E or K', 'Schedule D Line 9'], d.longNoncovered, rollupSource('schD-9', '8949 Box E or K', 'Line 9'), BOX_ROLLUP],
    [['schD', '10'], ['Long-term Form 8949 Box F or L', 'Schedule D Line 10'], d.longOther, rollupSource('schD-10', '8949 Box F or L', 'Line 10'), BOX_ROLLUP],
    [['schD', '11'], ['Long-term gain or (loss) from Forms 4797, 2439, 6252, 4684, 6781, and 8824', 'Schedule D Line 11'], result.form6781LongTermCents, [src('f6781', 'manual', 'Form 6781', 'Line 9')], BOX_COMPUTED],
    [['schD', '12'], ['Net long-term gain or (loss) from Schedule K-1', 'Schedule D Line 12'], d.longK1, k1Sources(input, 'long'), BOX_ROLLUP],
    [['schD', '13'], ['Capital gain distributions', 'Schedule D Line 13'], d.distributions, rollupSource('schD-13', 'Capital gain distributions', 'Line 13'), BOX_ROLLUP],
    [['schD', '14'], ['Long-term capital loss carryover', 'Schedule D Line 14'], -ltCarry, rollupSource('schD-14', 'LT carryover', 'Line 14'), BOX_ROLLUP],
    [['schD', '15'], ['Net long-term capital gain or (loss)', 'Schedule D Line 15'], ltNet, [src('8949', '1099-b', 'Form 8949', 'Totals')], BOX_COMPUTED],
    [['schD', '16'], ['Combine lines 7 and 15', 'Schedule D Line 16'], stNet + ltNet, [src('8949', '1099-b', 'Form 8949', 'Totals')], BOX_COMPUTED],
    [['schD', '18'], ['28% rate gain', 'Schedule D Line 18'], z, rollupSource('schD-18', '28% gain', 'Line 18'), BOX_ROLLUP],
    [['schD', '19'], ['Unrecaptured section 1250 gain', 'Schedule D Line 19'], z, rollupSource('schD-19', '1250 gain', 'Line 19'), BOX_ROLLUP],
    [['schD', '21'], ['If line 16 is a loss, enter the smaller of the loss or $3,000', 'Schedule D Line 21'], Math.min(0, result.capitalGainOrLossCents), rollupSource('schD-21', 'Allowable loss', 'Line 21'), BOX_ROLLUP],
  ];
}

function employmentSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const k1 = k1Sources(input, 'se');
  const farmSources = k1Sources(input, 'farm');
  if (result.scheduleFNetProfitCents) {
    farmSources.push({ ...src('schF', 'manual', 'Schedule F', 'Line 34'), contributionCents: result.scheduleFNetProfitCents });
  }
  const farm = farmSources.reduce((n, source) => n + (source.contributionCents ?? 0), 0);
  const business = result.scheduleCNetProfitCents;
  const line2 = k1.reduce((n, source) => n + (source.contributionCents ?? 0), business);
  const sources = business ? [{ ...src('schC-0', 'manual', 'Schedule C', 'Line 31'), contributionCents: business }, ...k1] : k1;
  return [
    [['schSE', '1a'], ['Net farm profit or loss', 'Schedule SE Line 1a'], farm, farmSources, BOX_ROLLUP],
    [['schSE', '2'], ['Schedule C and partnership net earnings', 'Schedule SE Line 2'], line2, sources, BOX_ROLLUP],
    [['schSE', '3'], ['Combined farm and nonfarm earnings', 'Schedule SE Line 3'], farm + line2, rollupSource('schSE-3', 'Combined earnings', 'Line 3'), BOX_ROLLUP],
    [['schSE', '4a'], ['Net earnings after adjustment', 'Schedule SE Line 4a'], adjustedSeEarnings(farm + line2), rollupSource('schSE-4a', 'SE base', 'Line 4a'), BOX_ROLLUP],
  ];
}

function supplementalK1Specs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const businesses = k1Sources(input, 'business');
  const trusts = k1Sources(input, 'trust');
  const trustAdjustment = result.form8582?.k1TrustAdjustmentCents ?? 0;
  const businessAdjustment = (result.form8582?.k1AdjustmentCents ?? 0) - trustAdjustment;
  const line32 = businesses.reduce((n, s) => n + (s.contributionCents ?? 0), businessAdjustment);
  const line37 = trusts.reduce((n, s) => n + (s.contributionCents ?? 0), trustAdjustment);
  return [
    [['schE', '32'], ['Partnerships and S corporations', 'Schedule E Line 32'], line32, businesses, BOX_COMPUTED],
    [['schE', '37'], ['Estates and trusts', 'Schedule E Line 37'], line37, trusts, BOX_COMPUTED],
    [['schE', '41'], ['Total supplemental income or loss', 'Schedule E Line 41'], result.scheduleENetIncomeCents, rollupSource('schE-41', 'Schedule E', 'Line 41'), BOX_COMPUTED],
  ];
}

function remainingScheduleSpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const rentals = input.scheduleEProperties ?? [];
  const rent = rentals.reduce((n, p) => n + p.rentsReceivedCents, 0);
  const register = sumDepreciation(input.fixedAssets, 'schedule-e');
  const depreciation = rentals.reduce((n, p) => n + rentalShare(p.manualDepreciationCents ?? 0, p), register);
  const expenses = rentals.reduce((n, p) => n + p.expensesCents, register);
  const line26 = rent - expenses + (result.form8582?.rentalAdjustmentCents ?? 0);
  return [
    ...scheduleDSpecs(result, input),
    [['schE', '3'], ['Rents received', 'Schedule E Line 3'], rent, rollupSource('schE-3', 'Rents', 'Line 3'), BOX_ROLLUP],
    [['schE', '18'], ['Depreciation expense or depletion', 'Schedule E Line 18'], depreciation, rollupSource('schE-18', 'Rental depreciation', 'Line 18'), BOX_ROLLUP],
    [['schE', '20'], ['Total expenses. Add lines 5 through 19', 'Schedule E Line 20'], expenses, rollupSource('schE-20', 'Rental expenses', 'Line 20'), BOX_ROLLUP],
    [['schE', '21'], ['Income or loss before passive loss limits', 'Schedule E Line 21'], rent - expenses, rollupSource('schE-21', 'Rental income less expenses', 'Line 21'), BOX_ROLLUP],
    [['schE', '26'], ['Total rental real estate and royalty income or (loss)', 'Schedule E Line 26'], line26, [src('schE-0', 'manual', 'Schedule E properties', 'Part I')], BOX_COMPUTED],
    ...supplementalK1Specs(result, input),
    [['schF', '9'], ['Gross income', 'Schedule F Line 9'], input.scheduleF?.grossFarmIncomeCents ?? 0, rollupSource('schF-9', 'Farm gross', 'Line 9'), BOX_EDGE_ROLLUP],
    [['schF', '33'], ['Total expenses', 'Schedule F Line 33'], input.scheduleF?.totalFarmExpensesCents ?? 0, rollupSource('schF-33', 'Farm expenses', 'Line 33'), BOX_EDGE_ROLLUP],
    [['schF', '34'], ['Net farm profit or (loss)', 'Schedule F Line 34'], result.scheduleFNetProfitCents, [src('schF', 'manual', 'Schedule F', 'Line 34')], BOX_EDGE_ROLLUP],
    ...employmentSpecs(result, input),
    [['schSE', '12'], ['Self-employment tax. Add lines 10 and 11', 'Schedule SE Line 12'], result.selfEmploymentTaxCents, [src('schSE', 'manual', 'Schedule SE', 'Line 12')], BOX_ROLLUP],
    [['schSE', '13'], ['Deduction for one-half of self-employment tax', 'Schedule SE Line 13'], result.deductibleHalfSeTaxCents, rollupSource('schSE-13', 'Half SE tax', 'Line 13'), BOX_ROLLUP],
  ];
}

/** Build Schedule 1–3, A–F, and SE government-form boxes. */
export function buildScheduleBoxes(
  result: Form1040Result,
  input: Form1040Input,
  prior: Readonly<Record<string, number>>,
  adjustments: readonly OverrideAdjustment[],
): GovernmentFormBox[] {
  const specs = [
    ...sch1Specs(result, input),
    ...additionalTaxSpecs('sch2', result),
    ...sch3Specs(result),
    ...schASpecs(result, input),
    ...schBSpecs(result, input),
    ...schCSpecs(result, input),
    ...remainingScheduleSpecs(result, input),
  ].map(lineBox);
  return catalogBoxes(alignedTaxPrior(prior, result.taxYear), adjustments, specs);
}
