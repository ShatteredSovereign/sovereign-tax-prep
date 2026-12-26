/**
 * Glass-Box Calculation Worksheet builder for State Individual Income Tax returns,
 * cascading Federal Form 1040 Line 11 AGI overrides directly into state taxable income & tax.
 */
import type { Cents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { getStatePlugin } from '../states/catalog.ts';
import type { StateIndividualInput, StateIndividualResult } from '../states/types.ts';
import { finalizeWorksheet, makeWsRow } from './builders-1040-schedules.ts';
import type { CalculationWorksheet, GovernedOverride } from './types.ts';

/** Parameters for building State Individual Return Glass-Box Worksheets. */
export interface BuildStateWorksheetsParams {
  readonly input: Form1040Input;
  readonly baseResult: Form1040Result;
  readonly wsAgi: CalculationWorksheet;
  readonly stateCode: string;
  readonly stateWithheldCents: Cents;
  readonly active: ReadonlyMap<string, GovernedOverride>;
}

function buildStateBalanceWs(
  st: StateIndividualResult,
  formLabel: string,
  wsStTax: CalculationWorksheet,
  active: ReadonlyMap<string, GovernedOverride>,
): CalculationWorksheet {
  return finalizeWorksheet({
    worksheetId: `State:${st.stateCode}:Balance`,
    formName: formLabel,
    lineNumber: 'Balance',
    lineLabel: `${st.stateCode} Net Tax Due / (Refund)`,
    ircCitation: `${st.stateCode} DOR ${st.formId} Balance Due / Refund`,
    dependsOn: [wsStTax.worksheetId],
    rows: [
      makeWsRow(1, 'State Income Tax', { label: `${formLabel} Tax`, refType: 'worksheet', targetId: wsStTax.worksheetId }, ['State!Tax', wsStTax.finalReturnTotalCents]),
      makeWsRow(2, 'Less: State Withholding & Estimated Payments', { label: 'W-2 Box 17 / State Estimates', refType: 'input' }, ['-StatePayments', -st.stateWithholdingAndPaymentsCents]),
    ],
    computedTotalCents: wsStTax.finalReturnTotalCents - st.stateWithholdingAndPaymentsCents,
    totalExcelFormula: 'SUM(E7:E8)',
  }, active);
}

/** Build State Individual Return worksheets cascading from Federal Form 1040 Line 11 AGI. */
export function buildStateWorksheets(params: BuildStateWorksheetsParams): readonly CalculationWorksheet[] {
  const { input, baseResult, wsAgi, stateCode, stateWithheldCents, active } = params;
  const stateInput: StateIndividualInput = {
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    federal: { ...baseResult, agiCents: wsAgi.finalReturnTotalCents },
    stateWithheldCents,
  };
  const st: StateIndividualResult = getStatePlugin(stateCode).computeIndividual(stateInput);
  const formLabel = `${st.stateCode} ${st.formId}`;

  const wsStTaxable = finalizeWorksheet({
    worksheetId: `State:${st.stateCode}:TaxableIncome`,
    formName: formLabel,
    lineNumber: 'Taxable',
    lineLabel: `${st.stateCode} State Taxable Income`,
    ircCitation: `${st.stateCode} DOR ${st.formId}`,
    dependsOn: ['1040:L11'],
    rows: [
      makeWsRow(1, 'Federal AGI (Cascaded from Form 1040 Line 11)', { label: 'Form 1040 Line 11', refType: 'worksheet', targetId: '1040:L11' }, ['1040!L11', st.stateAgiCents]),
      makeWsRow(2, 'Less: State Standard/Personal Deduction', { label: `${st.stateCode} Tax Pack`, refType: 'tax-pack' }, ['-StateDeduction', -st.stateDeductionCents]),
    ],
    computedTotalCents: st.stateTaxableIncomeCents,
    totalExcelFormula: 'MAX(0,SUM(E7:E8))',
  }, active);

  const wsStTax = finalizeWorksheet({
    worksheetId: `State:${st.stateCode}:Tax`,
    formName: formLabel,
    lineNumber: 'Tax',
    lineLabel: `${st.stateCode} Income Tax`,
    ircCitation: `${st.stateCode} DOR ${st.formId} Tax Schedule`,
    dependsOn: [wsStTaxable.worksheetId],
    rows: [
      makeWsRow(1, 'State Tax Computed on State Taxable Income', { label: `${formLabel} Taxable`, refType: 'worksheet', targetId: wsStTaxable.worksheetId }, ['StateBracketTax(StateTaxableIncome)', st.stateTaxCents]),
    ],
    computedTotalCents: st.stateTaxCents,
    totalExcelFormula: 'SUM(E7:E7)',
  }, active);

  return [wsStTaxable, wsStTax, buildStateBalanceWs(st, formLabel, wsStTax, active)];
}
