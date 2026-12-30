/**
 * Supplemental IRS form boxes: 1116, 4562, 4797, 6251, 8582, 8949, 8959, 8960, 8995-A.
 */
import { investmentWorksheet } from '../federal/form-8960.ts';
import { dispositionRows } from '../federal/dispositions.ts';
import { sumCents } from '../core/money.ts';
import { additionalTaxSpecs, alignedTaxPrior, equipmentLine } from './additional-tax-lines.ts';
import { INVESTMENT_TAX_SECTIONS } from '../ui/irs-8960.ts';
import {
  BOX_COMPUTED,
  BOX_EDGE_COMPUTED,
  BOX_EDGE_ROLLUP,
  BOX_ROLLUP,
  catalogBoxes,
  lineBox,
  rollupSource,
  src,
  type LineBoxSpec,
} from './government-form-box-core.ts';
import type { WorkstationBoxInput } from './government-form-box-core.ts';
import type { GovernmentFormBox } from './types.ts';

function form1116Specs(input: WorkstationBoxInput): LineBoxSpec[] {
  const z = 0;
  return [
    [['f1116', '1a'], ['Gross income from sources within the country', 'Form 1116 Line 1a'], z, rollupSource('f1116-1a', 'Foreign gross income', 'Line 1a'), BOX_EDGE_ROLLUP],
    [['f1116', '6'], ['Total deductions (foreign)', 'Form 1116 Line 6'], z, rollupSource('f1116-6', 'Foreign deductions', 'Line 6'), BOX_EDGE_ROLLUP],
    [['f1116', '8'], ['Foreign tax paid or accrued', 'Form 1116 Line 8'], z, [src('1099div-vanguard', '1099-div', '1099-DIV foreign tax', 'Box 7')], BOX_EDGE_COMPUTED],
    [['f1116', '14'], ['Total foreign taxes available for credit', 'Form 1116 Line 14'], input.ftcCredit, rollupSource('f1116-14', 'Foreign taxes available', 'Line 14'), BOX_EDGE_ROLLUP],
    [['f1116', '21'], ['Limitation / taxable income from all sources', 'Form 1116 Line 18/21'], input.result.taxableIncomeCents, rollupSource('f1116-21', 'FTC limitation base', 'Line 21'), BOX_EDGE_ROLLUP],
    [['f1116', '24'], ['Credit allowed / foreign tax credit', 'Form 1116 Line 24 / IRC §904'], input.ftcCredit, [src('1099div-vanguard', '1099-div', '1099-DIV foreign tax', 'Box 7')], BOX_EDGE_COMPUTED],
    [['f1116', 'credit'], ['Foreign tax credit allowed', 'Form 1116 Line 24 / IRC §904'], input.ftcCredit, [src('1099div-vanguard', '1099-div', '1099-DIV foreign tax', 'Box 7')], BOX_EDGE_COMPUTED],
  ];
}

function otherFormSpecs(input: WorkstationBoxInput): LineBoxSpec[] {
  const ordinary = equipmentLine(input.result.taxYear, '17');
  const f8582 = input.result.form8582;
  const z = 0;
  return [
    [['f4562', '12'], ['Section 179 expense deduction', 'Form 4562 Line 12'], z, rollupSource('f4562-12', 'Section 179', 'Line 12'), BOX_ROLLUP],
    [['f4562', '14'], ['Special depreciation allowance', 'Form 4562 Line 14'], z, rollupSource('f4562-14', 'Bonus depreciation', 'Line 14'), BOX_ROLLUP],
    [['f4562', '22'], ['Total depreciation', 'Form 4562 Line 22'], input.result.form4562TotalDepreciationCents, [src('f4562', 'manual', 'Form 4562 assets', 'Part III')], BOX_ROLLUP],
    [['f4797', ordinary], ['Ordinary gain or (loss)', 'Form 4797 Line ' + ordinary], input.current.form4797OrdinaryGainLossCents ?? 0, [src('f4797', 'manual', 'Form 4797', 'Part II')], BOX_EDGE_ROLLUP],
    [['f6251', '4'], ['Alternative minimum taxable income', 'Form 6251 Line 4'], input.result.taxableIncomeCents, rollupSource('f6251-4', 'AMTI', 'Line 4'), BOX_EDGE_ROLLUP],
    [['f6251', '11'], ['Tentative minimum tax', 'Form 6251 Line 11'], input.result.amtCents, [src('f6251', 'manual', 'Form 6251 AMT', 'Line 11')], BOX_EDGE_ROLLUP],
    [['f8582', '11'], ['Allowed passive loss', 'Form 8582 Line 11'], f8582?.allowedPassiveLossCents ?? 0, [src('f8582', 'manual', 'Form 8582', 'Part II')], BOX_EDGE_COMPUTED],
    [['f8949', 'gain'], ['Form 8949 net gain or (loss)', 'Form 8949'], sumCents(dispositionRows(input.current).map(row => row.gainOrLossCents)), rollupSource('f8949', 'Form 8949 transactions', 'Parts I and II'), BOX_COMPUTED],
    ...additionalTaxSpecs('f8959', input.result),
    [['f8995A', '39'], ['Qualified business income deduction', 'Form 8995-A / IRC §199A'], input.result.qbiDeductionCents, [src('schC-0', 'manual', 'QBI sources', 'Schedule C/E')], BOX_EDGE_ROLLUP],
  ];
}

/** Build supplemental IRS form boxes for the workstation catalog. */
export function buildSupplementalFormBoxes(input: WorkstationBoxInput): GovernmentFormBox[] {
  const amounts = investmentWorksheet(input.current, input.result);
  const investments = INVESTMENT_TAX_SECTIONS.flatMap(section => section.rows.map(([line, label]) =>
    lineBox([['f8960', line], [label, 'Form 8960 Line ' + line], amounts[line],
      rollupSource('f8960-' + line, label, 'Line ' + line), BOX_ROLLUP])));
  const specs = [...form1116Specs(input), ...otherFormSpecs(input)].map(lineBox).concat(investments);
  return catalogBoxes(alignedTaxPrior(input.prior, input.result.taxYear), input.adjustments, specs);
}
