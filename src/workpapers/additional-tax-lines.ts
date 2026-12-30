/** IRS Form 8959 and Schedule 2. The 2026 editions separate employment and income taxes. */
import type { Form1040Result } from '../federal/types.ts';
import { MOVED_4797_LINES } from '../federal/form-4797.ts';
export { equipmentLine } from '../federal/form-4797.ts';
import { BOX_ESTIMATE, BOX_ROLLUP, BOX_UNSUPPORTED, rollupSource, type LineBoxSpec } from './government-form-box-core.ts';

const SPLIT_YEAR = 2026;
type TaxSheet = 'sch2' | 'f8959';
type TaxLine = readonly [string, string, string, boolean?];
type Section = { readonly title: string; readonly rows: readonly TaxLine[] };

const PART_ONE: Section = { title: 'Part I — Tax', rows: [
  ['1z', 'Other tax additions from lines 1a through 1y', 'additions'],
  ['2', 'Alternative minimum tax from Form 6251', 'amt'],
  ['3', 'Total additions and AMT to Form 1040, line 17', 'partOne', true],
] };
const SE_TAX: TaxLine = ['4', 'Self-employment tax from Schedule SE', 'selfEmployment'];
const TOTAL_TAX: TaxLine = ['21', 'Total additional taxes to Form 1040, line 23', 'otherTaxes', true];

function scheduleTwo(split: boolean): Section[] {
  if (!split) return [PART_ONE, { title: 'Part II — Other taxes', rows: [
    SE_TAX, ['11', 'Additional Medicare Tax from Form 8959, line 18', 'total'],
    ['12', 'Net investment income tax from Form 8960', 'niit'], TOTAL_TAX,
  ] }];
  return [PART_ONE, { title: 'Part II · Section A — Additional income taxes', rows: [
    SE_TAX, ['6', 'Net investment income tax from Form 8960', 'niit'],
    ['11', 'Medicare surtax on self-employment from Form 8959, line 18', 'seTax'],
    ['15', 'Total additional income taxes', 'incomeTaxes', true],
  ] }, { title: 'Section B — Additional employment taxes', rows: [
    ['17b', 'Medicare surtax on wages and RRTA from Form 8959, line 12', 'employmentMedicare'],
    ['17d', 'Total of lines 17a through 17c', 'employmentSubtotal', true],
    ['20', 'Total additional employment taxes', 'employmentTotal', true],
  ] }, { title: 'Section C — Total additional taxes', rows: [TOTAL_TAX] }];
}

const WAGES: Section = { title: 'Part I — Medicare wages', rows: [
  ['1', 'Medicare wages and tips from all W-2s, Box 5', 'wages'],
  ['2', 'Tips reported on Form 4137, line 6', 'tips'],
  ['3', 'Employee wages on Form 8919, line 6', 'otherWages'],
  ['4', 'Total Medicare wages', 'wages'],
  ['5', 'Filing status threshold', 'threshold'],
  ['6', 'Medicare wages above the threshold', 'excessWages'],
  ['7', 'Additional tax on wages at 0.9%', 'wageTax', true],
] };
const WITHHELD: Section = { title: 'Part V — Reconcile withholding', rows: [
  ['19', 'Total Medicare tax withheld on all W-2s, Box 6', 'withheld'],
  ['20', 'Medicare wages and tips from line 1', 'wages'],
  ['21', 'Regular Medicare withholding at 1.45%', 'regular'],
  ['22', 'Additional withholding above regular Medicare tax', 'credit'],
  ['23', 'Additional RRTA Medicare withholding', 'rrtaCredit'],
  ['24', 'Additional Medicare withholding to Form 1040, line 25c', 'credit', true],
] };

function selfEmployment(split: boolean): Section {
  return { title: (split ? 'Part IV' : 'Part II') + ' — Self-employment income', rows: [
    [split ? '13' : '8', 'Earnings from Schedule SE, line 6', 'se'],
    [split ? '14' : '9', 'Filing status threshold', 'threshold'],
    [split ? '15' : '10', 'Medicare wages from line 4', 'wages'],
    [split ? '16' : '11', 'Threshold remaining after wages', 'remaining'],
    [split ? '17' : '12', 'Earnings above the remaining threshold', 'excessSe'],
    [split ? '18' : '13', 'Additional tax on self-employment at 0.9%', 'seTax', true],
  ] };
}

function railroad(split: boolean): Section {
  return { title: (split ? 'Part II' : 'Part III') + ' — Railroad retirement compensation', rows: [
    [split ? '8' : '14', 'RRTA compensation and tips from W-2, Box ' + (split ? '14a' : '14'), 'rrta'],
    [split ? '9' : '15', 'Filing status threshold', 'threshold'],
    [split ? '10' : '16', 'RRTA compensation above the threshold', 'excessRrta'],
    [split ? '11' : '17', 'Additional tax on RRTA at 0.9%', 'rrtaTax', true],
  ] };
}

/** Render the same line numbers and captions used to assemble each year's boxes. */
export function additionalTaxSections(form: TaxSheet, year: number): Section[] {
  const split = year >= SPLIT_YEAR;
  if (form === 'sch2') return scheduleTwo(split);
  if (split) return [WAGES, railroad(split), {
    title: 'Part III — Wage and RRTA tax', rows: [['12', 'Tax on wages and RRTA to Schedule 2, line 17b', 'employmentMedicare', true]],
  }, selfEmployment(split), WITHHELD];
  return [WAGES, selfEmployment(split), railroad(split), {
    title: 'Part IV — Total tax', rows: [['18', 'Total Additional Medicare Tax to Schedule 2, line 11', 'total', true]],
  }, WITHHELD];
}

function amounts(result: Form1040Result): Readonly<Record<string, number | boolean | undefined>> {
  const medicare = result.form8959;
  const wageTax = medicare?.wageTax;
  return {
    ...medicare, amt: result.amtCents, partOne: result.amtCents, selfEmployment: result.selfEmploymentTaxCents,
    niit: result.niitCents, total: result.additionalMedicareTaxCents,
    employmentMedicare: wageTax, employmentSubtotal: wageTax, employmentTotal: wageTax,
    incomeTaxes: medicare && result.selfEmploymentTaxCents + result.niitCents + medicare.seTax,
    otherTaxes: result.schedule2OtherTaxesCents,
  };
}

function pendingWages(key: string): string | undefined {
  if (key === 'withheld') return 'Box 6 needed';
  return key === 'credit' ? 'Review W-2' : undefined;
}

/** Absent figures have no workpaper or inferred zero, including a missing W-2 Box 6. */
export function additionalTaxSpecs(form: TaxSheet, result: Form1040Result): LineBoxSpec[] {
  const rows = additionalTaxSections(form, result.taxYear).flatMap(section => section.rows);
  const values = amounts(result);
  const title = form === 'sch2' ? 'Schedule 2' : 'Form 8959';
  const specs: LineBoxSpec[] = [];
  for (const [line, label, key, total] of rows) {
    const cents = values[key];
    if (typeof cents !== 'number') {
      specs.push([[form, line], [label, title + ' Line ' + line], 0, [], BOX_UNSUPPORTED, pendingWages(key)]);
      continue;
    }
    specs.push([[form, line], [label, title + ' Line ' + line], cents,
      rollupSource(form + '-' + line, label, 'Line ' + line), total ? BOX_ESTIMATE : BOX_ROLLUP]);
  }
  return specs;
}

/** Match equivalent prior-year amounts across the 2026 redesign. New totals have no direct prior line. */
export function alignedTaxPrior<T>(prior: Readonly<Record<string, T>>, year: number): Readonly<Record<string, T>> {
  if (year !== SPLIT_YEAR) return prior;
  const moved: Record<string, string> = {
    'schA:18': 'schA:17', 'schA:15': 'schA:14',
    'sch2:6': 'sch2:12', 'sch2:11': 'f8959:13',
    'f8959:8': 'f8959:14', 'f8959:9': 'f8959:15', 'f8959:10': 'f8959:16', 'f8959:11': 'f8959:17',
    'f8959:13': 'f8959:8', 'f8959:14': 'f8959:9', 'f8959:15': 'f8959:10',
    'f8959:16': 'f8959:11', 'f8959:17': 'f8959:12', 'f8959:18': 'f8959:13',
  };
  const changed = new Set([...Object.keys(moved), 'schA:14', 'schA:17', 'f8959:12', 'sch2:15', 'sch2:17b', 'sch2:17d', 'sch2:20']);
  const aligned = new Map(Object.entries(prior).filter(([key]) => !changed.has(key)));
  for (const [current, previous] of MOVED_4797_LINES) {
    if (previous) moved['f4797:' + current] = 'f4797:' + previous;
    aligned.delete('f4797:' + current);
  }
  for (const [to, from] of Object.entries(moved)) {
    const previous = prior[from];
    if (Object.hasOwn(prior, from) && previous !== undefined) aligned.set(to, previous);
  }
  return Object.fromEntries(aligned);
}
