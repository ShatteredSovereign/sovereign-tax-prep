/**
 * Glass-Box Calculation Worksheets for Federal Business Returns
 * (Form 1120-S, Form 1065, Form 1120) with downstream override cascading.
 */
import { applyRateBps, clampMinZero } from '../core/money.ts';
const BPS_PER_PERCENT = 100;
const HEADER_ROW_OFFSET = 6;
import {
  computeForm1065,
  computeForm1120,
  computeForm1120S,
  type BusinessIncomeInput,
} from '../federal/business.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import { attachDownstreamFlows, finalizeWorksheet, makeWsRow } from './builders-1040-schedules.ts';
import { buildOverrideReport, detectCircularDependencies, indexActiveOverrides } from './overrides.ts';
import type { CalculationWorksheet, GovernedOverride, WorksheetBundle, WorksheetRow } from './types.ts';

/** Options for building Business Return Glass-Box Worksheets. */
export interface BuildBusinessWorksheetsOptions {
  readonly overrides?: readonly GovernedOverride[];
  readonly generatedAt?: string;
}

const BIZ_LINE_META: Readonly<Record<'1120-S' | '1065' | '1120', { dedLine: string; ordLine: string; ordLabel: string; ordCite: string }>> = {
  '1120-S': { dedLine: '20', ordLine: '21', ordLabel: 'Ordinary Business Income (Loss)', ordCite: 'IRC §1366 / Form 1120-S Line 21' },
  '1065': { dedLine: '21', ordLine: '22', ordLabel: 'Ordinary Business Income (Loss)', ordCite: 'IRC §702 / Form 1065 Line 22' },
  '1120': { dedLine: '27', ordLine: '28', ordLabel: 'Taxable Income Before NOL & Special Deductions', ordCite: 'IRC §63 / Form 1120 Line 28' },
};

function validateBusinessReturn(form: '1120-S' | '1065' | '1120', input: BusinessIncomeInput): void {
  if (form === '1120-S') computeForm1120S(input);
  else if (form === '1065') computeForm1065(input);
  else computeForm1120(input);
}

function buildGrossProfitWs(
  form: '1120-S' | '1065' | '1120',
  input: BusinessIncomeInput,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const returnsAmt = input.returnsAndAllowancesCents ?? 0;
  const cogsAmt = input.costOfGoodsSoldCents ?? 0;
  return finalizeWorksheet({
    worksheetId: `${form}:L3`,
    formName: `Form ${form}`,
    lineNumber: '3',
    lineLabel: 'Gross Profit',
    ircCitation: `IRC §61(a)(2) / Form ${form} Line 3`,
    dependsOn: [],
    rows: [
      makeWsRow(1, 'Gross Receipts or Sales', { label: 'GL 4000 / Trial Balance', refType: 'gl' }, ['GrossReceipts', input.grossReceiptsCents]),
      makeWsRow(2, 'Less: Returns and Allowances', { label: 'GL 4100 / Trial Balance', refType: 'gl' }, ['-ReturnsAllowances', -returnsAmt]),
      makeWsRow(3, 'Less: Cost of Goods Sold (Form 1125-A)', { label: 'GL 5000 / Form 1125-A', refType: 'gl' }, ['-COGS', -cogsAmt]),
    ],
    computedTotalCents: input.grossReceiptsCents - returnsAmt - cogsAmt,
    totalExcelFormula: 'SUM(E7:E9)',
  }, active);
}

const DEDUCTION_SPECS: readonly {
  readonly key: keyof Pick<BusinessIncomeInput, 'officerCompensationCents' | 'salariesAndWagesCents' | 'rentExpenseCents' | 'depreciationForm4562Cents' | 'otherDeductionsCents'>;
  readonly label: string;
  readonly source: string;
  readonly refType: 'gl' | 'input';
  readonly formula: string;
}[] = [
  { key: 'officerCompensationCents', label: 'Compensation of Officers (Form 1125-E)', source: 'GL 6100 / Form 1125-E', refType: 'gl', formula: 'OfficerComp' },
  { key: 'salariesAndWagesCents', label: 'Salaries and Wages', source: 'GL 6110 / Payroll', refType: 'gl', formula: 'SalariesWages' },
  { key: 'rentExpenseCents', label: 'Rents', source: 'GL 6200 / Lease Schedule', refType: 'gl', formula: 'RentExpense' },
  { key: 'depreciationForm4562Cents', label: 'Depreciation (Form 4562)', source: 'Form 4562', refType: 'input', formula: 'Form4562_Depr' },
  { key: 'otherDeductionsCents', label: 'Other Deductions', source: 'GL 6900 / Other', refType: 'gl', formula: 'OtherDeductions' },
];

function buildDeductionsWs(
  form: '1120-S' | '1065' | '1120',
  dedLine: string,
  input: BusinessIncomeInput,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const rows = DEDUCTION_SPECS.map((spec, idx) =>
    makeWsRow(idx + 1, spec.label, { label: spec.source, refType: spec.refType }, [spec.formula, input[spec.key] ?? 0]),
  );
  const totalDed = rows.reduce((a, r) => a + r.computedCents, 0);
  return finalizeWorksheet({
    worksheetId: `${form}:L${dedLine}`,
    formName: `Form ${form}`,
    lineNumber: dedLine,
    lineLabel: 'Total Business Deductions',
    ircCitation: `IRC §162, §167 / Form ${form} Line ${dedLine}`,
    dependsOn: [],
    rows,
    computedTotalCents: totalDed,
    totalExcelFormula: 'SUM(E7:E11)',
  }, active);
}

function buildCorpTaxWorksheets(
  input: BusinessIncomeInput,
  wsOrdinary: CalculationWorksheet,
  corpRateBps: number,
  active: ReadonlyMap<string, GovernedOverride>,
): readonly CalculationWorksheet[] {
  const corpTax = applyRateBps(clampMinZero(wsOrdinary.finalReturnTotalCents), corpRateBps);
  const wsTax = finalizeWorksheet({
    worksheetId: '1120:L31',
    formName: 'Form 1120',
    lineNumber: '31',
    lineLabel: 'Total Corporate Income Tax (21% Flat)',
    ircCitation: 'IRC §11 / Form 1120 Line 31',
    dependsOn: ['1120:L28'],
    rows: [makeWsRow(1, 'Taxable Income (Line 28) x 21%', { label: 'Form 1120 Line 28', refType: 'worksheet', targetId: '1120:L28' }, ['MAX(0, 1120!L28) * 21%', corpTax])],
    computedTotalCents: corpTax,
    totalExcelFormula: 'SUM(E7:E7)',
  }, active);
  const est = input.estimatedPaymentsCents ?? 0;
  const wsBal = finalizeWorksheet({
    worksheetId: '1120:L35',
    formName: 'Form 1120',
    lineNumber: '35',
    lineLabel: 'Balance Due / (Overpayment)',
    ircCitation: 'IRC §6151 / Form 1120 Lines 35 & 36',
    dependsOn: ['1120:L31'],
    rows: [
      makeWsRow(1, 'Total Corporate Tax (Line 31)', { label: 'Form 1120 Line 31', refType: 'worksheet', targetId: '1120:L31' }, ['1120!L31', wsTax.finalReturnTotalCents]),
      makeWsRow(2, 'Less: Estimated Tax Payments', { label: 'Form 1120-W Payments', refType: 'input' }, ['-EstimatedPayments', -est]),
    ],
    computedTotalCents: wsTax.finalReturnTotalCents - est,
    totalExcelFormula: 'SUM(E7:E8)',
  }, active);
  return [wsTax, wsBal];
}

function buildK1AllocationWorksheet(
  form: '1120-S' | '1065',
  input: BusinessIncomeInput,
  wsOrdinary: CalculationWorksheet,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  const owners = input.owners ?? [];
  const rows: WorksheetRow[] = owners.length > 0
    ? owners.map((o, idx) => makeWsRow(
      idx + 1,
      `K-1 Ordinary Share — ${o.name} (${(o.ownershipBps / BPS_PER_PERCENT).toFixed(2)}%)`,
      { label: `${form} Line ${wsOrdinary.lineNumber}`, refType: 'worksheet', targetId: wsOrdinary.worksheetId },
      [`OrdinaryIncome * ${(o.ownershipBps / BPS_PER_PERCENT).toFixed(2)}%`, applyRateBps(wsOrdinary.finalReturnTotalCents, o.ownershipBps)],
    ))
    : [makeWsRow(1, 'Unallocated Ordinary Business Income', { label: wsOrdinary.formName, refType: 'worksheet', targetId: wsOrdinary.worksheetId }, ['OrdinaryIncome', wsOrdinary.finalReturnTotalCents])];
  const totalAllocated = rows.reduce((acc, r) => acc + r.computedCents, 0);
  return finalizeWorksheet({
    worksheetId: `${form}:K1`,
    formName: `Form ${form} Schedule K-1`,
    lineNumber: 'K-1',
    lineLabel: 'Total Owner K-1 Ordinary Income Allocations',
    ircCitation: form === '1120-S' ? 'IRC §1366 / Form 1120-S Schedule K-1 Box 1' : 'IRC §702 / Form 1065 Schedule K-1 Box 1',
    dependsOn: [wsOrdinary.worksheetId],
    rows,
    computedTotalCents: totalAllocated,
    totalExcelFormula: `SUM(E7:E${HEADER_ROW_OFFSET + rows.length})`,
  }, active);
}

/** Build Glass-Box Calculation Worksheets for Form 1120-S, Form 1065, or Form 1120. */
export function buildBusinessWorksheets(
  form: '1120-S' | '1065' | '1120',
  input: BusinessIncomeInput,
  options: BuildBusinessWorksheetsOptions = {},
): WorksheetBundle {
  validateBusinessReturn(form, input);
  const pack = getFederalTaxPack(input.taxYear);
  const history = options.overrides ?? [];
  const active = indexActiveOverrides(history);
  const meta = BIZ_LINE_META[form];

  const wsGross = buildGrossProfitWs(form, input, active);
  const wsDed = buildDeductionsWs(form, meta.dedLine, input, active);
  const wsOrd = finalizeWorksheet({
    worksheetId: `${form}:L${meta.ordLine}`,
    formName: `Form ${form}`,
    lineNumber: meta.ordLine,
    lineLabel: meta.ordLabel,
    ircCitation: meta.ordCite,
    dependsOn: [wsGross.worksheetId, wsDed.worksheetId],
    rows: [
      makeWsRow(1, 'Gross Profit (Line 3)', { label: `Form ${form} Line 3`, refType: 'worksheet', targetId: wsGross.worksheetId }, [`${form}!L3`, wsGross.finalReturnTotalCents]),
      makeWsRow(2, `Less: Total Deductions (Line ${meta.dedLine})`, { label: `Form ${form} Line ${meta.dedLine}`, refType: 'worksheet', targetId: wsDed.worksheetId }, [`-${form}!L${meta.dedLine}`, -wsDed.finalReturnTotalCents]),
    ],
    computedTotalCents: wsGross.finalReturnTotalCents - wsDed.finalReturnTotalCents,
    totalExcelFormula: 'SUM(E7:E8)',
  }, active);

  const extra = form === '1120'
    ? buildCorpTaxWorksheets(input, wsOrd, pack.corporateFlatRateBps, active)
    : [buildK1AllocationWorksheet(form, input, wsOrd, active)];

  const rawWorksheets: readonly CalculationWorksheet[] = [wsGross, wsDed, wsOrd, ...extra];
  detectCircularDependencies(rawWorksheets);
  const worksheets = attachDownstreamFlows(rawWorksheets);
  const worksheetMap = new Map<string, CalculationWorksheet>(worksheets.map((w) => [w.worksheetId, w]));
  const overrideReport = buildOverrideReport(worksheets, history, options.generatedAt);
  return {
    returnType: form,
    taxYear: input.taxYear,
    taxPackVersion: `${input.taxYear}-${pack.meta.status}`,
    worksheets,
    worksheetMap,
    overrideHistory: history,
    overrideReport,
    preFileDiagnostics: overrideReport.preFileDiagnostics,
  };
}
