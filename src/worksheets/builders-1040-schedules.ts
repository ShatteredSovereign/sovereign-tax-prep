/**
 * Schedule & State Calculation Worksheet builders for Form 1040 Glass-Box engine:
 * Form 4562, Schedules A/B/C/D/E, Form 8995 (QBI), and State Individual Returns.
 */
import { applyRateBps, clampMinZero, roundToDollarCents, sumCents, type Cents } from '../core/money.ts';
import { form1040SeniorDeductionLine, form1040SeniorWorksheetId, schedule1ASeniorDeductionLine } from '../federal/schedules-credits.ts';
import { computeScheduleB, computeScheduleD } from '../federal/schedules-income.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { detectWashSales } from '../federal/wash-sales.ts';
import type { FederalTaxPack, TaxYear } from '../tax-packs/types.ts';
import type { CalculationWorksheet, GovernedOverride, WorksheetRow, WorksheetSourceRef } from './types.ts';

const QBI_RATE_BPS = 2_000;
const CENTS_PER_DOLLAR = 100;
const REVISED_SCHEDULE_A = 2026;
const CAP_LOSS_LIMIT_MFS_CENTS = -150_000;
const CAP_LOSS_LIMIT_OTHER_CENTS = -300_000;

/** Specification for constructing a finalized CalculationWorksheet. */
export interface BuildWsSpec {
  readonly worksheetId: string;
  readonly formName: string;
  readonly lineNumber: string;
  readonly lineLabel: string;
  readonly ircCitation: string;
  readonly dependsOn: readonly string[];
  readonly rows: readonly WorksheetRow[];
  readonly computedTotalCents: Cents;
  readonly totalExcelFormula?: string;
}

/** Build a single spreadsheet row with deterministic cellRef. */
const FIRST_DATA_ROW_OFFSET = 6;

/** Build a single spreadsheet row with deterministic cellRef. */
export function makeWsRow(
  idx: number,
  label: string,
  sourceRef: WorksheetSourceRef,
  calc: readonly [formula: string, computedCents: Cents],
): WorksheetRow {
  const [formula, computedCents] = calc;
  return {
    rowId: `r${idx}`,
    cellRef: `E${idx + FIRST_DATA_ROW_OFFSET}`,
    label,
    sourceRef,
    formula,
    computedCents,
  };
}

/** Finalize a worksheet by applying any active governed override to produce finalReturnTotalCents. */
export function finalizeWorksheet(
  spec: BuildWsSpec,
  activeOverrides: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const ovr = activeOverrides.get(spec.worksheetId) ?? null;
  const isActive = ovr !== null && ovr.reviewStatus !== 'reverted';
  const finalReturnTotalCents = isActive ? ovr.valueCents : spec.computedTotalCents;
  const normalizedOvr = isActive
    ? { ...ovr, computedAtOverrideCents: spec.computedTotalCents, deltaCents: ovr.valueCents - spec.computedTotalCents }
    : null;
  return {
    worksheetId: spec.worksheetId,
    formName: spec.formName,
    lineNumber: spec.lineNumber,
    lineLabel: spec.lineLabel,
    ircCitation: spec.ircCitation,
    dependsOn: spec.dependsOn,
    rows: spec.rows,
    ...(spec.totalExcelFormula ? { totalExcelFormula: spec.totalExcelFormula } : {}),
    computedTotalCents: spec.computedTotalCents,
    override: normalizedOvr,
    finalReturnTotalCents,
  };
}

/** Populate reverse-edge flowsTo on every worksheet for hover tooltips & drill-down. */
export function attachDownstreamFlows(
  worksheets: readonly CalculationWorksheet[],
): readonly CalculationWorksheet[] {
  const flows = new Map<string, string[]>();
  for (const ws of worksheets) {
    for (const dep of ws.dependsOn) {
      const list = flows.get(dep) ?? [];
      list.push(`${ws.formName} Line ${ws.lineNumber}`);
      flows.set(dep, list);
    }
  }
  return worksheets.map((ws) => ({
    ...ws,
    flowsTo: flows.get(ws.worksheetId) ?? [],
  }));
}

/** Build Form 4562 Depreciation worksheet. */
export function buildForm4562Worksheet(
  input: Form1040Input,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const assets = input.fixedAssets ?? [];
  const sec179 = sumCents(assets.map((a) => a.section179Cents));
  const bonus = sumCents(assets.map((a) => a.bonusDepreciationCents));
  const macrs = sumCents(assets.map((a) => a.macrsDepreciationCents));
  const rows = [
    makeWsRow(1, 'Section 179 Expense Deduction', { label: 'Fixed Assets Schedule (Sec 179)', refType: 'input' }, ['SUM(FixedAssets.section179)', sec179]),
    makeWsRow(2, 'Special Bonus Depreciation', { label: 'Fixed Assets Schedule (Bonus)', refType: 'input' }, ['SUM(FixedAssets.bonus)', bonus]),
    makeWsRow(3, 'MACRS Regular Depreciation', { label: 'Fixed Assets Schedule (MACRS)', refType: 'input' }, ['SUM(FixedAssets.macrs)', macrs]),
  ];
  return finalizeWorksheet({
    worksheetId: 'Form4562:L22',
    formName: 'Form 4562 (Depreciation)',
    lineNumber: '22',
    lineLabel: 'Total Depreciation and Amortization',
    ircCitation: 'IRC §167, §168, §179 / Form 4562 Line 22',
    dependsOn: [],
    rows,
    computedTotalCents: sec179 + bonus + macrs,
    totalExcelFormula: 'SUM(E7:E9)',
  }, active);
}

/** Build Schedule C Net Profit worksheet (cascading Form 4562 overrides). */
export function buildScheduleCWorksheet(
  input: Form1040Input,
  ws4562: CalculationWorksheet,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const schedC = input.scheduleC ?? [];
  const gross = sumCents(schedC.map((c) => c.grossReceiptsCents)) + sumCents((input.forms1099Nec ?? []).map((n) => n.nonemployeeCompensationCents));
  const returnsAndCogs = sumCents(schedC.map((c) => (c.returnsAndAllowancesCents ?? 0) + (c.costOfGoodsSoldCents ?? 0)));
  const opEx = sumCents(schedC.map((c) => c.operatingExpensesCents));
  const rawSchedCDep = sumCents((input.fixedAssets ?? []).filter((a) => a.activity === 'schedule-c').map((a) => a.section179Cents + a.bonusDepreciationCents + a.macrsDepreciationCents));
  const schedCDep = rawSchedCDep + (ws4562.finalReturnTotalCents - ws4562.computedTotalCents);
  const rows = [
    makeWsRow(1, 'Gross Receipts & 1099-NEC', { label: 'Schedule C / 1099-NEC Box 1', refType: 'input' }, ['SUM(GrossReceipts, 1099-NEC)', gross]),
    makeWsRow(2, 'Less: Returns, Allowances & COGS', { label: 'Schedule C Part III / GL 5000', refType: 'gl' }, ['-SUM(Returns, COGS)', -returnsAndCogs]),
    makeWsRow(3, 'Less: Operating Expenses', { label: 'Schedule C Part II / GL 6000', refType: 'gl' }, ['-SUM(OperatingExpenses)', -opEx]),
    makeWsRow(4, 'Less: Form 4562 Depreciation', { label: 'Form 4562 Line 22', refType: 'worksheet', targetId: 'Form4562:L22' }, ['-Form4562!L22', -schedCDep]),
  ];
  return finalizeWorksheet({
    worksheetId: 'SchedC:L31',
    formName: 'Schedule C',
    lineNumber: '31',
    lineLabel: 'Net Profit or (Loss) from Business',
    ircCitation: 'IRC §162 / Schedule C Line 31',
    dependsOn: ['Form4562:L22'],
    rows,
    computedTotalCents: gross - returnsAndCogs - opEx - schedCDep,
    totalExcelFormula: 'SUM(E7:E10)',
  }, active);
}

/** Build Schedule B Interest & Dividends worksheet. */
export function buildScheduleBWorksheet(
  input: Form1040Input,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const marketDiscountInterest = detectWashSales(input.forms1099B, input.openSecurityLots, input.retirementSales).marketDiscountInterestCents;
  const scheduleB = computeScheduleB(input);
  const interest = sumCents([scheduleB.taxableInterestCents, marketDiscountInterest]);
  const dividends = scheduleB.ordinaryDividendsCents;
  const rows = [
    makeWsRow(1, 'Taxable Interest (1099-INT, K-1 & 1099-B Box 1f)', { label: '1099-INT Box 1 / K-1 / 1099-B Box 1f', refType: 'input' }, ['SUM(1099-INT.Box1, K1.Interest, 1099-B.Box1f)', interest]),
    makeWsRow(2, 'Ordinary Dividends (1099-DIV & K-1)', { label: '1099-DIV Box 1a / K-1', refType: 'input' }, ['SUM(1099-DIV.Box1a, K1.Dividends)', dividends]),
  ];
  return finalizeWorksheet({
    worksheetId: 'SchedB:L4',
    formName: 'Schedule B',
    lineNumber: '4',
    lineLabel: 'Total Taxable Interest and Ordinary Dividends',
    ircCitation: 'IRC §61(a)(4),(7) / Schedule B Lines 2 & 6',
    dependsOn: [],
    rows,
    computedTotalCents: interest + dividends,
    totalExcelFormula: 'SUM(E7:E8)',
  }, active);
}

/** Build Schedule D Capital Gains & Losses worksheet. */
export function buildScheduleDWorksheet(
  input: Form1040Input,
  active: ReadonlyMap<string, GovernedOverride>,
  pack: FederalTaxPack,
): CalculationWorksheet {
  const totals = computeScheduleD(input, pack, computeScheduleB(input).capitalGainDistributionsCents);
  const capLimit = input.filingStatus === 'mfs' ? CAP_LOSS_LIMIT_MFS_CENTS : CAP_LOSS_LIMIT_OTHER_CENTS;
  const rows = [
    makeWsRow(1, 'Net Short-Term Gain/(Loss) incl. Carryover', { label: 'Schedule D line 7', refType: 'carryover' }, ['SUM(8949_ST, K1_ST, 6781_ST) - PY_ST_Loss', totals.netShortTermCents]),
    makeWsRow(2, 'Net Long-Term Gain/(Loss) incl. Carryover', { label: 'Schedule D line 15', refType: 'carryover' }, ['SUM(8949_LT, K1_LT, 6781_LT, Distributions) - PY_LT_Loss', totals.netLongTermCents]),
  ];
  return finalizeWorksheet({
    worksheetId: 'SchedD:L16',
    formName: 'Schedule D',
    lineNumber: '16',
    lineLabel: 'Net Capital Gain or (Deductible Loss)',
    ircCitation: 'IRC §1211(b), §1222 / Schedule D Lines 16 & 21',
    dependsOn: [],
    rows,
    computedTotalCents: totals.deductibleOn1040Cents,
    totalExcelFormula: `MAX(SUM(E7:E8),${(capLimit / CENTS_PER_DOLLAR).toFixed(2)})`,
  }, active);
}

/** Build Schedule E Supplemental Income worksheet. */
export function buildScheduleEWorksheet(
  input: Form1040Input,
  active: ReadonlyMap<string, GovernedOverride>,
  allowedNetCents: Cents,
): CalculationWorksheet {
  const props = input.scheduleEProperties ?? [];
  const rents = sumCents(props.map((p) => p.rentsReceivedCents));
  const expenses = sumCents(props.map((p) => p.expensesCents));
  const dep = sumCents((input.fixedAssets ?? []).filter((a) => a.activity === 'schedule-e').map((a) => a.section179Cents + a.bonusDepreciationCents + a.macrsDepreciationCents));
  const k1Ord = sumCents((input.scheduleK1s ?? []).map((k) => k.ordinaryBusinessIncomeCents + (k.netRentalIncomeCents ?? 0)));
  const change = sumCents([allowedNetCents, -rents, expenses, dep, -k1Ord]);
  const rows = [
    makeWsRow(1, 'Rental Real Estate Rents Received', { label: 'Schedule E Part I', refType: 'input' }, ['SUM(Properties.rentsReceived)', rents]),
    makeWsRow(2, 'Less: Rental Expenses & Form 4562 Depr.', { label: 'Schedule E / Form 4562', refType: 'worksheet', targetId: 'Form4562:L22' }, ['-(SUM(Expenses) + SchedE_Depr)', -(expenses + dep)]),
    makeWsRow(3, 'K-1 Ordinary and Rental Income', { label: 'Schedule E Parts II and III', refType: 'input' }, ['SUM(K1.ordinary + K1.rental)', k1Ord]),
    makeWsRow(4, 'Losses suspended less prior losses released', { label: 'Form 8582', refType: 'input' }, ['Passive loss adjustment', change]),
  ];
  return finalizeWorksheet({
    worksheetId: 'SchedE:L26',
    formName: 'Schedule E',
    lineNumber: '41',
    lineLabel: 'Total Supplemental Income or (Loss)',
    ircCitation: 'IRC §61(a)(5), §702, §1366 / Schedule E Line 41',
    dependsOn: ['Form4562:L22'],
    rows,
    computedTotalCents: allowedNetCents,
    totalExcelFormula: 'SUM(E7:E10)',
  }, active);
}

function itemizedRows(revised: boolean, details: Form1040Result['itemizedDetails']): WorksheetRow[] {
  if (!details) return [];
  const rows = [
    makeWsRow(1, 'Medical and dental above 7.5% of AGI', { label: 'Schedule A Line 4', refType: 'worksheet', targetId: '1040:L11' }, ['MAX(0, Medical - 7.5% * AGI)', details.medicalDeductionCents]),
    makeWsRow(2, 'State and local taxes after income limitation', { label: 'Schedule A Line 5e', refType: 'input' }, ['MIN(SALT, SALT_Cap(MAGI))', details.taxesDeductedCents]),
    makeWsRow(3, 'Deductible mortgage interest', { label: 'Schedule A Line 8e', refType: 'input' }, ['Deductible mortgage interest', details.interestCents]),
    makeWsRow(4, 'Eligible gifts after limits', { label: 'Schedule A Line ' + (revised ? '15' : '14'), refType: 'input' }, ['Eligible gifts less applicable floor', details.charitableDeductionCents]),
  ];
  if (revised) rows.push(makeWsRow(5, 'High-income reduction', { label: 'Schedule A Line 18 worksheet', refType: 'input' },
    ['-5.4% of limited amount', 0 - details.limitationCents]));
  return rows;
}

/** Use the same capped amounts as the return, with the governing Schedule A line for the year. */
export function buildScheduleAWorksheet(
  year: TaxYear,
  details: Form1040Result['itemizedDetails'],
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const revised = year >= REVISED_SCHEDULE_A;
  const lineNumber = revised ? '18' : '17';
  const rows = itemizedRows(revised, details);
  return finalizeWorksheet({
    worksheetId: 'SchedA:L' + lineNumber, formName: 'Schedule A', lineNumber,
    lineLabel: details ? 'Itemized deductions from entered amounts' : 'No itemized amounts entered',
    ircCitation: 'IRC §63(d), §68, §164(b)(6), §213 / Schedule A Line ' + lineNumber,
    dependsOn: ['1040:L11'],
    rows,
    computedTotalCents: details?.totalCents ?? 0,
    totalExcelFormula: rows.length === 0 ? '0' : revised ? 'SUM(E7:E11)' : 'SUM(E7:E10)',
  }, active);
}

/** Build Schedule 1-A Part V enhanced deduction for seniors worksheet (year-gated Form 1040 line). */
export function buildSeniorDeductionWorksheet(
  seniorDeductionCents: Cents,
  taxYear: TaxYear,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const formLine = form1040SeniorDeductionLine(taxYear);
  const scheduleLine = schedule1ASeniorDeductionLine(taxYear);
  return finalizeWorksheet({
    worksheetId: form1040SeniorWorksheetId(taxYear),
    formName: 'Schedule 1-A',
    lineNumber: scheduleLine,
    lineLabel: 'Enhanced Deduction for Seniors',
    ircCitation: `IRC §151(d)(5)(C) / Schedule 1-A Part V / Form 1040 Line ${formLine}`,
    dependsOn: ['1040:L11'],
    rows: [
      makeWsRow(1, 'OBBBA Senior Deduction (age 65+, MAGI phaseout)', { label: `Schedule 1-A Line ${scheduleLine}`, refType: 'tax-pack' }, ['SeniorDeduction(MAGI, FilingStatus, Age65)', seniorDeductionCents]),
    ],
    computedTotalCents: seniorDeductionCents,
    totalExcelFormula: 'SUM(E7:E7)',
  }, active);
}

/** Build Form 8995 QBI Deduction worksheet. */
export function buildQbiWorksheet(
  input: Form1040Input,
  upstream: {
    readonly wsSchedC: CalculationWorksheet;
    readonly wsAgi: CalculationWorksheet;
    readonly wsDed: CalculationWorksheet;
    readonly qbiReductionCents: Cents;
    readonly seniorDeductionCents?: Cents;
  },
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const { wsSchedC, wsAgi, wsDed, qbiReductionCents } = upstream;
  const seniorDeductionCents = upstream.seniorDeductionCents ?? 0;
  const k1Qbi = sumCents((input.scheduleK1s ?? []).map((k) => k.qbiEligibleCents ?? 0));
  const netQbi = clampMinZero(wsSchedC.finalReturnTotalCents + k1Qbi - qbiReductionCents)
    - (input.priorYearSaly?.qbiLossCarryforwardCents ?? 0);
  const raw20 = applyRateBps(clampMinZero(netQbi), QBI_RATE_BPS);
  const taxableBeforeQbi = clampMinZero(wsAgi.finalReturnTotalCents - wsDed.finalReturnTotalCents - seniorDeductionCents);
  const cap20 = applyRateBps(taxableBeforeQbi, QBI_RATE_BPS);
  const seniorLine = form1040SeniorDeductionLine(input.taxYear);
  const seniorWsId = form1040SeniorWorksheetId(input.taxYear);
  const rows = [
    makeWsRow(1, '20% of QBI after 1/2 SE tax, SE health, and SE retirement (IRC §199A)', { label: 'Schedule C L31 & K-1 QBI', refType: 'worksheet', targetId: 'SchedC:L31' }, ['20% * MAX(0, SchedC + K1_QBI - HalfSe - SeHealth - SeRetire - PY_Loss)', raw20]),
    makeWsRow(2, '20% of Taxable Income Before QBI Cap', { label: `Form 1040 L11 - L12e - L${seniorLine}`, refType: 'worksheet', targetId: '1040:L11' }, ['20% * MAX(0, AGI - Deduction - SeniorDeduction)', cap20]),
  ];
  return finalizeWorksheet({
    worksheetId: 'Form8995:L15',
    formName: 'Form 8995 (QBI)',
    lineNumber: '15',
    lineLabel: 'Qualified Business Income Deduction (IRC §199A)',
    ircCitation: 'IRC §199A / Form 8995 Line 15',
    dependsOn: ['SchedC:L31', '1040:L11', '1040:L12', seniorWsId],
    rows,
    computedTotalCents: roundToDollarCents(Math.min(raw20, cap20)),
    totalExcelFormula: 'MIN(E7,E8)',
  }, active);
}
