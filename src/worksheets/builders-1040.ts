/**
 * Master Federal Form 1040 Glass-Box Calculation Worksheet orchestrator.
 * Cascades governed overrides deterministically across Schedules, Form 1040 lines, and State.
 */
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { computeDeduction, computeSeniorDeduction, computeSeniorDeductionMagiCents, form1040SeniorDeductionLine, form1040SeniorWorksheetId } from '../federal/schedules-credits.ts';
import { computeRegularAndLtcgTax } from '../federal/schedules-tax.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { getFederalTaxPack, type FederalTaxPack } from '../tax-packs/registry.ts';
import {
  attachDownstreamFlows,
  buildForm4562Worksheet,
  buildQbiWorksheet,
  buildSeniorDeductionWorksheet,
  buildScheduleAWorksheet,
  buildScheduleBWorksheet,
  buildScheduleCWorksheet,
  buildScheduleDWorksheet,
  buildScheduleEWorksheet,
  finalizeWorksheet,
  makeWsRow,
} from './builders-1040-schedules.ts';
import { buildStateWorksheets } from './builders-state.ts';
import { buildOverrideReport, detectCircularDependencies, indexActiveOverrides } from './overrides.ts';
import type { CalculationWorksheet, GovernedOverride, WorksheetBundle, WorksheetRow } from './types.ts';

function buildWagesWorksheet(
  input: Form1040Input,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const w2s = input.w2s ?? [];
  const rows: WorksheetRow[] = w2s.length > 0
    ? w2s.map((w, idx) => makeWsRow(idx + 1, `W-2 Wages — ${w.employerName}`, { label: `W-2 Box 1 (${w.employerName})`, refType: 'input' }, ['W2.Box1', w.wagesCents]))
    : [makeWsRow(1, 'W-2 Wages, Salaries, Tips', { label: 'W-2 Box 1', refType: 'input' }, ['SUM(W2.Box1)', 0])];
  return finalizeWorksheet({
    worksheetId: '1040:L1z',
    formName: 'Form 1040',
    lineNumber: '1z',
    lineLabel: 'Wages, Salaries, Tips (W-2 Box 1)',
    ircCitation: 'IRC §61(a)(1) / Form 1040 Line 1z',
    dependsOn: [],
    rows,
    computedTotalCents: sumCents(w2s.map((w) => w.wagesCents)),
    totalExcelFormula: `SUM(E7:E${6 + rows.length})`,
  }, active);
}

function buildIncomeAndAgiWorksheets(
  input: Form1040Input,
  base: Form1040Result,
  upstream: {
    wsWages: CalculationWorksheet;
    wsSchedB: CalculationWorksheet;
    wsSchedC: CalculationWorksheet;
    wsSchedD: CalculationWorksheet;
    wsSchedE: CalculationWorksheet;
  },
  active: ReadonlyMap<string, GovernedOverride>,
): { wsLine9: CalculationWorksheet; wsLine11: CalculationWorksheet } {
  const otherInc = (input.otherIncomeCents ?? 0) + (input.form4797OrdinaryGainLossCents ?? 0) + base.scheduleFNetProfitCents;
  const totalIncComputed = upstream.wsWages.finalReturnTotalCents + upstream.wsSchedB.finalReturnTotalCents
    + base.iraDistributionsTaxableCents + upstream.wsSchedD.finalReturnTotalCents
    + upstream.wsSchedC.finalReturnTotalCents + upstream.wsSchedE.finalReturnTotalCents + otherInc;

  const wsLine9 = finalizeWorksheet({
    worksheetId: '1040:L9',
    formName: 'Form 1040',
    lineNumber: '9',
    lineLabel: 'Total Income',
    ircCitation: 'IRC §61 / Form 1040 Line 9',
    dependsOn: ['1040:L1z', 'SchedB:L4', 'SchedD:L16', 'SchedC:L31', 'SchedE:L26'],
    rows: [
      makeWsRow(1, 'Wages, Salaries, Tips (Line 1z)', { label: 'Form 1040 Line 1z', refType: 'worksheet', targetId: '1040:L1z' }, ['1040!L1z', upstream.wsWages.finalReturnTotalCents]),
      makeWsRow(2, 'Interest & Ordinary Dividends (Sched B)', { label: 'Schedule B Line 4', refType: 'worksheet', targetId: 'SchedB:L4' }, ['SchedB!L4', upstream.wsSchedB.finalReturnTotalCents]),
      makeWsRow(3, 'Taxable IRA / Pension Distributions', { label: 'Form 1099-R / Form 8606', refType: 'input' }, ['1099R_Taxable', base.iraDistributionsTaxableCents]),
      makeWsRow(4, 'Net Capital Gain/(Loss) (Sched D)', { label: 'Schedule D Line 16', refType: 'worksheet', targetId: 'SchedD:L16' }, ['SchedD!L16', upstream.wsSchedD.finalReturnTotalCents]),
      makeWsRow(5, 'Schedule C Net Business Profit/(Loss)', { label: 'Schedule C Line 31', refType: 'worksheet', targetId: 'SchedC:L31' }, ['SchedC!L31', upstream.wsSchedC.finalReturnTotalCents]),
      makeWsRow(6, 'Schedule E Supplemental Income/(Loss)', { label: 'Schedule E Line 41', refType: 'worksheet', targetId: 'SchedE:L26' }, ['SchedE!L41', upstream.wsSchedE.finalReturnTotalCents]),
      makeWsRow(7, 'Other Income, Farm Profit & Form 4797', { label: 'Schedule 1 Part I', refType: 'input' }, ['SUM(OtherIncome, ScheduleF, Form4797)', otherInc]),
    ],
    computedTotalCents: totalIncComputed,
    totalExcelFormula: 'SUM(E7:E13)',
  }, active);

  const wsLine11 = finalizeWorksheet({
    worksheetId: '1040:L11',
    formName: 'Form 1040',
    lineNumber: '11',
    lineLabel: 'Adjusted Gross Income (AGI)',
    ircCitation: 'IRC §62 / Form 1040 Line 11',
    dependsOn: ['1040:L9'],
    rows: [
      makeWsRow(1, 'Total Income (Line 9)', { label: 'Form 1040 Line 9', refType: 'worksheet', targetId: '1040:L9' }, ['1040!L9', wsLine9.finalReturnTotalCents]),
      makeWsRow(2, 'Less: Deductible 1/2 Self-Employment Tax', { label: 'Schedule SE / Schedule 1 Line 15', refType: 'input' }, ['-HalfSeTax', -base.deductibleHalfSeTaxCents]),
      makeWsRow(3, 'Less: Self-Employed Health Insurance', { label: 'Schedule 1 Line 17', refType: 'input' }, ['-SeHealthIns', -(input.selfEmployedHealthInsuranceCents ?? 0)]),
      makeWsRow(4, 'Less: Self-Employed Retirement Plans', { label: 'Schedule 1 Line 16', refType: 'input' }, ['-SeRetirement', -(input.selfEmployedRetirementPlanCents ?? 0)]),
      makeWsRow(5, 'Less: Other Adjustments to Income', { label: 'Schedule 1 Part II', refType: 'input' }, ['-OtherAdjustments', -(input.otherAdjustmentsToIncomeCents ?? 0)]),
    ],
    computedTotalCents: wsLine9.finalReturnTotalCents - base.schedule1AdjustmentsCents,
    totalExcelFormula: 'SUM(E7:E11)',
  }, active);

  return { wsLine9, wsLine11 };
}

function qbiReductionCents(input: Form1040Input, halfSeTaxCents: Cents): Cents {
  return halfSeTaxCents
    + clampMinZero(input.selfEmployedHealthInsuranceCents ?? 0)
    + clampMinZero(input.selfEmployedRetirementPlanCents ?? 0);
}

function buildDeductionAndTaxableWorksheets(params: {
  readonly input: Form1040Input;
  readonly pack: FederalTaxPack;
  readonly wsSchedC: CalculationWorksheet;
  readonly wsLine11: CalculationWorksheet;
  readonly base: Pick<Form1040Result, 'deductibleHalfSeTaxCents' | 'qbiDeductionCents'>;
  readonly active: ReadonlyMap<string, GovernedOverride>;
}): {
  wsSchedA: CalculationWorksheet; wsLine12: CalculationWorksheet; wsLine13b: CalculationWorksheet;
  wsQbi: CalculationWorksheet; wsLine15: CalculationWorksheet;
} {
  const { input, pack, wsSchedC, wsLine11, base, active } = params;
  const agi = wsLine11.finalReturnTotalCents;
  const wsSenior = buildSeniorDeductionWorksheet(computeSeniorDeduction(input, computeSeniorDeductionMagiCents(input, agi), pack), input.taxYear, active);
  const qbi = active.get('Form8995:L15')?.valueCents ?? base.qbiDeductionCents;
  const dedCalc = computeDeduction(input, agi, pack, sumCents([qbi, wsSenior.finalReturnTotalCents]));
  const wsSchedA = buildScheduleAWorksheet(input.taxYear, dedCalc.itemizedDetails, active);
  const wsLine12 = finalizeWorksheet({
    worksheetId: '1040:L12', formName: 'Form 1040', lineNumber: '12',
    lineLabel: 'Standard Deduction or Itemized Deductions',
    ircCitation: 'IRC §63 / Form 1040 Line 12',
    dependsOn: [wsSchedA.worksheetId],
    rows: [
      makeWsRow(1, 'Standard Deduction (Tax Pack)', { label: `TY ${input.taxYear} Federal Tax Pack`, refType: 'tax-pack' }, ['StandardDeduction(FilingStatus)', dedCalc.standardDeductionCents]),
      makeWsRow(2, 'Itemized deductions', { label: 'Schedule A Line ' + wsSchedA.lineNumber, refType: 'worksheet', targetId: wsSchedA.worksheetId }, ['SchedA!L' + wsSchedA.lineNumber, wsSchedA.finalReturnTotalCents]),
    ],
    computedTotalCents: Math.max(dedCalc.standardDeductionCents, wsSchedA.finalReturnTotalCents),
    totalExcelFormula: 'MAX(E7,E8)',
  }, active);
  const seniorLine = form1040SeniorDeductionLine(input.taxYear);
  const seniorWsId = form1040SeniorWorksheetId(input.taxYear);

  const wsQbi = buildQbiWorksheet(input, {
    wsSchedC, wsAgi: wsLine11, wsDed: wsLine12, qbiReductionCents: qbiReductionCents(input, base.deductibleHalfSeTaxCents),
    seniorDeductionCents: wsSenior.finalReturnTotalCents,
  }, active);
  const wsLine15 = finalizeWorksheet({
    worksheetId: '1040:L15',
    formName: 'Form 1040',
    lineNumber: '15',
    lineLabel: 'Taxable Income',
    ircCitation: 'IRC §63(a) / Form 1040 Line 15',
    dependsOn: ['1040:L11', '1040:L12', seniorWsId, 'Form8995:L15'],
    rows: [
      makeWsRow(1, 'Adjusted Gross Income (Line 11)', { label: 'Form 1040 Line 11', refType: 'worksheet', targetId: '1040:L11' }, ['1040!L11', wsLine11.finalReturnTotalCents]),
      makeWsRow(2, 'Less: Standard or Itemized Deduction (Line 12)', { label: 'Form 1040 Line 12', refType: 'worksheet', targetId: '1040:L12' }, ['-1040!L12', -wsLine12.finalReturnTotalCents]),
      makeWsRow(3, `Less: Enhanced Deduction for Seniors (Line ${seniorLine})`, { label: `Form 1040 Line ${seniorLine} / Schedule 1-A`, refType: 'worksheet', targetId: seniorWsId }, [`-1040!L${seniorLine}`, -wsSenior.finalReturnTotalCents]),
      makeWsRow(4, 'Less: QBI Deduction (Form 8995 Line 15)', { label: 'Form 8995 Line 15', refType: 'worksheet', targetId: 'Form8995:L15' }, ['-Form8995!L15', -wsQbi.finalReturnTotalCents]),
    ],
    computedTotalCents: clampMinZero(wsLine11.finalReturnTotalCents - wsLine12.finalReturnTotalCents - wsSenior.finalReturnTotalCents - wsQbi.finalReturnTotalCents),
    totalExcelFormula: 'MAX(0,SUM(E7:E10))',
  }, active);

  return { wsSchedA, wsLine12, wsLine13b: wsSenior, wsQbi, wsLine15 };
}

function buildTaxWorksheets(params: {
  readonly input: Form1040Input;
  readonly base: Form1040Result;
  readonly pack: FederalTaxPack;
  readonly wsTaxable: CalculationWorksheet;
  readonly active: ReadonlyMap<string, GovernedOverride>;
}): { wsLine16: CalculationWorksheet; wsLine24: CalculationWorksheet } {
  const { input, base, pack, wsTaxable, active } = params;
  const regTax = computeRegularAndLtcgTax({
    taxableIncomeCents: wsTaxable.finalReturnTotalCents,
    qualifiedDividendsCents: base.qualifiedDividendsCents,
    netLongTermGainCents: clampMinZero(base.capitalGainOrLossCents),
    filingStatus: input.filingStatus,
    pack,
    ...(input.useIrsTaxTable !== undefined ? { useIrsTaxTable: input.useIrsTaxTable } : {}),
  });
  const wsLine16 = finalizeWorksheet({
    worksheetId: '1040:L16',
    formName: 'Form 1040',
    lineNumber: '16',
    lineLabel: 'Regular & Qualified Dividends/LTCG Tax',
    ircCitation: 'IRC §1(a)-(d), §1(h) / Form 1040 Line 16',
    dependsOn: ['1040:L15'],
    rows: [makeWsRow(1, 'Taxable Income (Cascaded from Line 15)', { label: 'Form 1040 Line 15', refType: 'worksheet', targetId: '1040:L15' }, ['BracketTax(1040!L15)', regTax])],
    computedTotalCents: regTax,
    totalExcelFormula: 'SUM(E7:E7)',
  }, active);
  const wsLine24 = finalizeWorksheet({
    worksheetId: '1040:L24',
    formName: 'Form 1040',
    lineNumber: '24',
    lineLabel: 'Total Federal Tax',
    ircCitation: 'IRC §1, §1401, §1411 / Form 1040 Line 24',
    dependsOn: ['1040:L16'],
    rows: [
      makeWsRow(1, 'Regular & LTCG Tax (Line 16)', { label: 'Form 1040 Line 16', refType: 'worksheet', targetId: '1040:L16' }, ['1040!L16', wsLine16.finalReturnTotalCents]),
      makeWsRow(2, 'Alternative minimum tax', { label: 'Schedule 2 Line 3', refType: 'input' }, ['AMT', base.amtCents]),
      makeWsRow(3, 'Less: Nonrefundable Credits (CTC, Saver, FTC)', { label: 'Form 1040 Line 21', refType: 'input' }, ['-SUM(CTC, Savers, FTC)', -base.childTaxCreditNonrefundableCents - base.schedule3NonrefundableCreditsCents]),
      makeWsRow(4, 'Self-employment, investment and Medicare taxes', { label: 'Schedule 2 Line 21', refType: 'input' }, ['SUM(SE_Tax, NIIT, AddlMed)', base.schedule2OtherTaxesCents]),
    ],
    computedTotalCents: clampMinZero(wsLine16.finalReturnTotalCents + base.amtCents - base.childTaxCreditNonrefundableCents - base.schedule3NonrefundableCreditsCents) + base.schedule2OtherTaxesCents,
    totalExcelFormula: 'MAX(0,SUM(E7:E9))+E10',
  }, active);
  return { wsLine16, wsLine24 };
}

function buildPaymentWorksheets(
  base: Form1040Result,
  wsLine24: CalculationWorksheet,
  active: ReadonlyMap<string, GovernedOverride>,
): readonly CalculationWorksheet[] {
  const wsLine33 = finalizeWorksheet({
    worksheetId: '1040:L33',
    formName: 'Form 1040',
    lineNumber: '33',
    lineLabel: 'Total Federal Payments & Refundable Credits',
    ircCitation: 'IRC §31, §32, §24(d) / Form 1040 Line 33',
    dependsOn: [],
    rows: [
      makeWsRow(1, 'Federal Income Tax Withheld (W-2 / 1099)', { label: 'W-2 Box 2 / 1099 Withholding', refType: 'input' }, ['SUM(Withholding)', base.federalWithholdingCents]),
      makeWsRow(2, 'Estimated Tax Payments', { label: 'Form 1040-ES Payments', refType: 'input' }, ['EstimatedPayments', base.estimatedPaymentsCents]),
      makeWsRow(3, 'Refundable Credits (ACTC & EITC)', { label: 'Form 8812 / Schedule EIC', refType: 'input' }, ['SUM(ACTC, EITC)', base.additionalChildTaxCreditCents + base.eitcCents]),
    ],
    computedTotalCents: base.totalPaymentsCents,
    totalExcelFormula: 'SUM(E7:E9)',
  }, active);

  const wsLine34 = finalizeWorksheet({
    worksheetId: '1040:L34',
    formName: 'Form 1040',
    lineNumber: '34',
    lineLabel: 'Overpayment / Federal Refund',
    ircCitation: 'IRC §6401 / Form 1040 Line 34',
    dependsOn: ['1040:L33', '1040:L24'],
    rows: [
      makeWsRow(1, 'Total Payments (Line 33)', { label: 'Form 1040 Line 33', refType: 'worksheet', targetId: '1040:L33' }, ['1040!L33', wsLine33.finalReturnTotalCents]),
      makeWsRow(2, 'Less: Total Tax (Line 24)', { label: 'Form 1040 Line 24', refType: 'worksheet', targetId: '1040:L24' }, ['-1040!L24', -wsLine24.finalReturnTotalCents]),
    ],
    computedTotalCents: clampMinZero(wsLine33.finalReturnTotalCents - wsLine24.finalReturnTotalCents),
    totalExcelFormula: 'MAX(0,SUM(E7:E8))',
  }, active);

  const wsLine37 = finalizeWorksheet({
    worksheetId: '1040:L37',
    formName: 'Form 1040',
    lineNumber: '37',
    lineLabel: 'Amount You Owe',
    ircCitation: 'IRC §6151 / Form 1040 Line 37',
    dependsOn: ['1040:L24', '1040:L33'],
    rows: [
      makeWsRow(1, 'Total Tax (Line 24)', { label: 'Form 1040 Line 24', refType: 'worksheet', targetId: '1040:L24' }, ['1040!L24', wsLine24.finalReturnTotalCents]),
      makeWsRow(2, 'Less: Total Payments (Line 33)', { label: 'Form 1040 Line 33', refType: 'worksheet', targetId: '1040:L33' }, ['-1040!L33', -wsLine33.finalReturnTotalCents]),
    ],
    computedTotalCents: clampMinZero(wsLine24.finalReturnTotalCents - wsLine33.finalReturnTotalCents),
    totalExcelFormula: 'MAX(0,SUM(E7:E8))',
  }, active);

  return [wsLine33, wsLine34, wsLine37];
}

/** Options for building Form 1040 Glass-Box Calculation Worksheets. */
export interface Build1040WorksheetsOptions {
  readonly overrides?: readonly GovernedOverride[];
  readonly stateCode?: string;
  readonly stateWithheldCents?: Cents;
  readonly generatedAt?: string;
}

/**
 * Compute all Glass-Box Calculation Worksheets for Form 1040 (+ Schedules A/B/C/D/E,
 * Form 4562, Form 8995 QBI, and optional State return) with full downstream override cascading.
 */
export function buildForm1040Worksheets(
  input: Form1040Input,
  options: Build1040WorksheetsOptions = {},
): WorksheetBundle {
  const pack = getFederalTaxPack(input.taxYear);
  const base = computeForm1040(input);
  const history = options.overrides ?? [];
  const active = indexActiveOverrides(history);

  const ws4562 = buildForm4562Worksheet(input, active);
  const wsSchedC = buildScheduleCWorksheet(input, ws4562, active);
  const wsSchedB = buildScheduleBWorksheet(input, active);
  const wsSchedD = buildScheduleDWorksheet(input, active, pack);
  const wsSchedE = buildScheduleEWorksheet(input, active, base.scheduleENetIncomeCents);
  const wsWages = buildWagesWorksheet(input, active);

  const { wsLine9, wsLine11 } = buildIncomeAndAgiWorksheets(input, base, { wsWages, wsSchedB, wsSchedC, wsSchedD, wsSchedE }, active);
  const { wsSchedA, wsLine12, wsLine13b, wsQbi, wsLine15 } = buildDeductionAndTaxableWorksheets({
    input, pack, wsSchedC, wsLine11, base, active,
  });
  const { wsLine16, wsLine24 } = buildTaxWorksheets({ input, base, pack, wsTaxable: wsLine15, active });
  const payments = buildPaymentWorksheets(base, wsLine24, active);
  const stateWs = options.stateCode
    ? buildStateWorksheets({ input, baseResult: base, wsAgi: wsLine11, stateCode: options.stateCode.toUpperCase(), stateWithheldCents: options.stateWithheldCents ?? 0, active })
    : [];

  const rawWorksheets: readonly CalculationWorksheet[] = [
    ws4562, wsSchedB, wsSchedC, wsSchedD, wsSchedE,
    wsWages, wsLine9, wsLine11, wsSchedA, wsLine12, wsLine13b, wsQbi, wsLine15,
    wsLine16, wsLine24, ...payments, ...stateWs,
  ];
  detectCircularDependencies(rawWorksheets);
  const worksheets = attachDownstreamFlows(rawWorksheets);
  const worksheetMap = new Map<string, CalculationWorksheet>(worksheets.map((w) => [w.worksheetId, w]));
  const overrideReport = buildOverrideReport(worksheets, history, options.generatedAt);
  return {
    returnType: '1040',
    taxYear: input.taxYear,
    taxPackVersion: `${input.taxYear}-${pack.meta.status}`,
    worksheets,
    worksheetMap,
    overrideHistory: history,
    overrideReport,
    preFileDiagnostics: overrideReport.preFileDiagnostics,
  };
}
