/** The Schedule A sheet and its drill-down use the same year-specific lines. */
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { medicalFloor } from '../federal/schedule-a.ts';
import { BOX_COMPUTED, BOX_ROLLUP, rollupSource, type LineBoxSpec } from './government-form-box-core.ts';

const REVISED_YEAR = 2026;

type Row = readonly [line: string, label: string, total?: boolean];
type Section = { title: string; rows: readonly Row[] };

/** The draft TY2026 form moves the gifts subtotal to 15 and the deduction to 18. */
export function itemizedSections(year: number): Section[] {
  const revised = year >= REVISED_YEAR;
  return [
    { title: 'Medical and Dental Expenses', rows: [
      ['1', 'Unreimbursed medical and dental expenses'],
      ['2', 'Adjusted gross income from Form 1040'],
      ['3', 'Multiply line 2 by 7.5%'],
      ['4', 'Excess of line 1 over line 3, if positive', true],
    ] },
    { title: 'Taxes You Paid', rows: [
      ['5a', 'State and local income taxes or general sales taxes'],
      ['5b', 'State and local real estate taxes'],
      ['5c', 'State and local personal property taxes'],
      ['5d', 'Add lines 5a through 5c'],
      ['5e', 'Smaller of line 5d and the applicable state and local tax limit'],
      ['7', 'Taxes deducted. Other taxes on line 6 excluded', true],
    ] },
    { title: 'Interest You Paid', rows: [
      ['8a', 'Deductible home mortgage interest and points on Form 1098'],
      ['8e', 'Deductible mortgage interest and points'],
      ['10', 'Interest deducted. Investment interest excluded', true],
    ] },
    { title: 'Gifts to Charity', rows: [
      ['11', 'Gifts by cash or check'],
      revised ? ['15', 'Gifts after the 0.5% AGI floor'] : ['14', 'Add lines 11 through 13'],
    ] },
    { title: 'Total Itemized Deductions', rows: [
      revised ? ['18', 'Itemized deductions after the high-income limit', true] : ['17', 'Total itemized deductions', true],
    ] },
  ];
}

function amounts(result: Form1040Result, { scheduleA: a }: Form1040Input): Record<string, number | undefined> {
  const d = result.itemizedDetails;
  const base = { '2': result.agiCents, '3': medicalFloor(result.agiCents) };
  if (!a || !d) return base;
  const taxes = [a.stateAndLocalTaxesCents, a.incomeOrSalesTaxCents, a.realEstateTaxCents, a.personalPropertyTaxCents];
  const hasTax = taxes.some(value => value !== undefined);
  const interest = a.mortgageInterestCents ?? a.deductible1098InterestCents;
  const gifts = a.charitableContributionsCents ?? a.eligibleCashGiftsCents;
  return {
    ...base, '1': a.medicalExpensesCents,
    '4': a.medicalExpensesCents === undefined ? undefined : d.medicalDeductionCents,
    '5a': a.incomeOrSalesTaxCents, '5b': a.realEstateTaxCents, '5c': a.personalPropertyTaxCents,
    ...(hasTax ? { '5d': d.taxesPaidCents, '5e': d.taxesDeductedCents, '7': d.taxesDeductedCents } : {}),
    '8a': a.deductible1098InterestCents, '8e': interest, '10': interest,
    '11': a.eligibleCashGiftsCents,
    ...(gifts === undefined ? {} : { '14': d.charitableDeductionCents, '15': d.charitableDeductionCents }),
    '17': d.totalCents, '18': d.totalCents,
  };
}

/** Omit missing items from the catalog. Only user-supplied zero amounts produce zero source lines. */
export function schASpecs(result: Form1040Result, input: Form1040Input): LineBoxSpec[] {
  const values = amounts(result, input);
  const lines: LineBoxSpec[] = [];
  for (const [line, label, total] of itemizedSections(result.taxYear).flatMap(group => group.rows)) {
    const cents = values[line];
    if (cents === undefined) continue;
    lines.push([['schA', line], [label, 'Schedule A Line ' + line], cents,
      rollupSource('scha-' + line, label, 'Line ' + line), total ? BOX_COMPUTED : BOX_ROLLUP]);
  }
  return lines;
}
