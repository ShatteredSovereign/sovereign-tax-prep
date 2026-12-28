/**
 * Government Form box catalog: 1040, schedules, and supplemental forms with PY flags and drill-down.
 */
import { computeForm8582, form8582MagiCents, passiveNetIncludedInAgi } from '../federal/form-8582.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type { Cents } from '../core/money.ts';
import { classifyDrillDown } from './drilldown.ts';
import { crossFootColumns } from './crossfoot.ts';
import { pyVarianceFlags } from './py-compare.ts';
import type {
  GovernmentFormBox,
  GovernmentFormId,
  OverrideAdjustment,
  SourceDocumentRef,
} from './types.ts';

const BOX_AGGREGATED = 1;
const BOX_ADJUSTED = 2;
const BOX_EDGE = 4;
const BOX_ROLLUP = BOX_AGGREGATED;
const BOX_COMPUTED = BOX_AGGREGATED | BOX_ADJUSTED;
const BOX_EDGE_ROLLUP = BOX_AGGREGATED | BOX_EDGE;
const BOX_EDGE_COMPUTED = BOX_AGGREGATED | BOX_ADJUSTED | BOX_EDGE;

interface CatalogBoxInput {
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly label: string;
  readonly citation: string;
  readonly amount: Cents;
  readonly sources: readonly SourceDocumentRef[];
  readonly flags: number;
}

type LineBoxSpec = readonly [
  readonly [GovernmentFormId, string],
  readonly [string, string],
  Cents,
  readonly SourceDocumentRef[],
  number,
];

function src(sourceId: string, kind: SourceDocumentRef['kind'], label: string, pageHint: string): SourceDocumentRef {
  return { sourceId, kind, label, pageHint };
}

function box(input: {
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly label: string;
  readonly citation: string;
  readonly amount: Cents;
  readonly py: Cents | null;
  readonly sources: readonly SourceDocumentRef[];
  readonly aggregated: boolean;
  readonly adjusted: boolean;
  readonly edgeCase: boolean;
  readonly reviewBadge: boolean;
}): GovernmentFormBox {
  const boxId = `${input.formId}:${input.line}`;
  const workpaperId = `wp:${boxId}`;
  return {
    formId: input.formId,
    boxId,
    line: input.line,
    label: input.label,
    irsCitation: input.citation,
    columns: crossFootColumns(input.py, input.amount, null),
    drillDown: classifyDrillDown({
      sources: input.sources,
      aggregated: input.aggregated,
      adjusted: input.adjusted,
      edgeCase: input.edgeCase,
      workpaperId,
    }),
    reviewBadge: input.reviewBadge,
    pyFlags: pyVarianceFlags(input.py, input.amount),
  };
}

function pyOf(prior: Readonly<Record<string, number>>, boxId: string): Cents | null {
  const value = prior[boxId];
  return typeof value === 'number' ? value : null;
}

function w2Sources(input: Form1040Input): readonly SourceDocumentRef[] {
  return (input.w2s ?? []).map((w, idx) => src(`w2-${String(idx)}`, 'w2', `W-2 ${w.employerName}`, 'Box 1'));
}

function intSources(input: Form1040Input): readonly SourceDocumentRef[] {
  return (input.forms1099Int ?? []).map((f, idx) => src(`1099int-${String(idx)}`, '1099-int', `1099-INT ${f.payerName}`, 'Box 1'));
}

function divSources(input: Form1040Input): readonly SourceDocumentRef[] {
  return (input.forms1099Div ?? []).map((f, idx) => src(`1099div-${String(idx)}`, '1099-div', `1099-DIV ${f.payerName}`, 'Box 1a'));
}

function reviewed(adjustments: readonly OverrideAdjustment[], formId: GovernmentFormId, line: string): boolean {
  return adjustments.some((adj) => adj.formId === formId && adj.line === line);
}

function catalogBox(
  input: CatalogBoxInput,
  prior: Readonly<Record<string, number>>,
  adjustments: readonly OverrideAdjustment[],
): GovernmentFormBox {
  return box({
    formId: input.formId,
    line: input.line,
    label: input.label,
    citation: input.citation,
    amount: input.amount,
    py: pyOf(prior, `${input.formId}:${input.line}`),
    sources: input.sources,
    aggregated: (input.flags & BOX_AGGREGATED) !== 0,
    adjusted: (input.flags & BOX_ADJUSTED) !== 0,
    edgeCase: (input.flags & BOX_EDGE) !== 0,
    reviewBadge: reviewed(adjustments, input.formId, input.line),
  });
}

function catalogBoxes(
  prior: Readonly<Record<string, number>>,
  adjustments: readonly OverrideAdjustment[],
  specs: readonly CatalogBoxInput[],
): GovernmentFormBox[] {
  return specs.map((spec) => catalogBox(spec, prior, adjustments));
}

function lineBox(spec: LineBoxSpec): CatalogBoxInput {
  return {
    formId: spec[0][0],
    line: spec[0][1],
    label: spec[1][0],
    citation: spec[1][1],
    amount: spec[2],
    sources: spec[3],
    flags: spec[4],
  };
}

function sourceCountFlags(count: number, extra: number): number {
  return (count === 1 ? 0 : BOX_AGGREGATED) | extra;
}

function build1040Boxes(result: Form1040Result, input: Form1040Input, prior: Readonly<Record<string, number>>, adjustments: readonly OverrideAdjustment[]): GovernmentFormBox[] {
  const wages = w2Sources(input);
  const ints = intSources(input);
  const divs = divSources(input);
  const foreignDiv = (input.forms1099Div ?? []).some((d) => (d.foreignTaxPaidCents ?? 0) > 0) ? BOX_ADJUSTED : 0;
  return catalogBoxes(prior, adjustments, [
    lineBox([['1040', '1a'], ['Total amount from Form(s) W-2, box 1', 'Form 1040 Line 1a'], result.wagesCents, wages, sourceCountFlags(wages.length, 0)]),
    lineBox([['1040', '2b'], ['Taxable interest', 'Form 1040 Line 2b / Schedule B'], result.taxableInterestCents, ints, sourceCountFlags(ints.length, 0)]),
    lineBox([['1040', '3b'], ['Ordinary dividends', 'Form 1040 Line 3b / Schedule B'], result.ordinaryDividendsCents, divs, sourceCountFlags(divs.length, foreignDiv)]),
    lineBox([['1040', '7'], ['Capital gain or (loss)', 'Form 1040 Line 7 / Schedule D'], result.capitalGainOrLossCents, [src('8949', '1099-b', 'Form 8949 lots', 'Part II')], BOX_COMPUTED]),
    lineBox([['1040', '8'], ['Additional income from Schedule 1', 'Form 1040 Line 8'], result.schedule1AdditionalIncomeCents, [src('sch1', 'manual', 'Schedule 1', 'Line 10')], BOX_ROLLUP]),
    lineBox([['1040', '11'], ['Adjusted gross income', 'Form 1040 Line 11'], result.agiCents, [src('1040-agi', 'manual', 'AGI rollup', 'Line 11')], BOX_ROLLUP]),
    lineBox([['1040', '15'], ['Taxable income', 'Form 1040 Line 15'], result.taxableIncomeCents, [src('1040-ti', 'manual', 'Taxable income', 'Line 15')], BOX_ROLLUP]),
    lineBox([['1040', '24'], ['Total tax', 'Form 1040 Line 24'], result.totalTaxCents, [src('1040-tax', 'manual', 'Total tax', 'Line 24')], BOX_ROLLUP]),
  ]);
}

function scheduleBoxes(result: Form1040Result, input: Form1040Input, prior: Readonly<Record<string, number>>, adjustments: readonly OverrideAdjustment[]): GovernmentFormBox[] {
  const ints = intSources(input);
  return catalogBoxes(prior, adjustments, [
    lineBox([['schB', '2'], ['Taxable interest total', 'Schedule B Line 2'], result.taxableInterestCents, ints, sourceCountFlags(ints.length, 0)]),
    lineBox([['schB', '6'], ['Ordinary dividends total', 'Schedule B Line 6'], result.ordinaryDividendsCents, divSources(input), BOX_COMPUTED]),
    lineBox([['schC', '31'], ['Net profit or (loss)', 'Schedule C Line 31'], result.scheduleCNetProfitCents, [src('schC-0', 'manual', 'Schedule C books', 'Line 31')], BOX_COMPUTED]),
    lineBox([['schE', '26'], ['Total rental and royalty income or (loss)', 'Schedule E Line 26'], result.scheduleENetIncomeCents, [src('schE-0', 'manual', 'Schedule E properties', 'Part I')], BOX_COMPUTED]),
    lineBox([['schA', '17'], ['Total itemized deductions', 'Schedule A Line 17'], result.itemizedDeductionCents, [src('scha', 'manual', 'Schedule A', 'Line 17')], BOX_ROLLUP]),
    lineBox([['schD', '16'], ['Combined gain or (loss)', 'Schedule D Line 16'], result.capitalGainOrLossCents, [src('8949', '1099-b', 'Form 8949', 'Totals')], BOX_COMPUTED]),
    lineBox([['sch1', '10'], ['Additional income', 'Schedule 1 Line 10'], result.schedule1AdditionalIncomeCents, [src('sch1', 'manual', 'Schedule 1', 'Line 10')], BOX_ROLLUP]),
    lineBox([['sch2', '21'], ['Other taxes', 'Schedule 2 Line 21'], result.schedule2OtherTaxesCents, [src('sch2', 'manual', 'Schedule 2', 'Line 21')], BOX_ROLLUP]),
    lineBox([['sch3', '1'], ['Foreign tax credit', 'Schedule 3 Line 1 / Form 1116'], result.foreignTaxCreditCents, [src('f1116', '1099-div', 'Form 1116', 'Line 24')], BOX_EDGE_COMPUTED]),
    lineBox([['schSE', '12'], ['Self-employment tax', 'Schedule SE Line 12'], result.selfEmploymentTaxCents, [src('schSE', 'manual', 'Schedule SE', 'Line 12')], BOX_ROLLUP]),
    lineBox([['schF', '34'], ['Net farm profit or (loss)', 'Schedule F Line 34'], result.scheduleFNetProfitCents, [src('schF', 'manual', 'Schedule F', 'Line 34')], BOX_EDGE_ROLLUP]),
  ]);
}

/** Inputs for the Government Form box catalog. */
export interface WorkstationBoxInput {
  readonly result: Form1040Result;
  readonly current: Form1040Input;
  readonly prior: Readonly<Record<string, number>>;
  readonly ftcCredit: Cents;
  readonly adjustments: readonly OverrideAdjustment[];
}

function supplementalFormBoxes(input: WorkstationBoxInput): GovernmentFormBox[] {
  const magi = form8582MagiCents(input.result.agiCents, passiveNetIncludedInAgi(input.current));
  const f8582 = computeForm8582(input.current, magi);
  return catalogBoxes(input.prior, input.adjustments, [
    lineBox([['f1116', 'credit'], ['Foreign tax credit allowed', 'Form 1116 Line 24 / IRC §904'], input.ftcCredit, [src('1099div-vanguard', '1099-div', '1099-DIV foreign tax', 'Box 7')], BOX_EDGE_COMPUTED]),
    lineBox([['f4562', '22'], ['Total depreciation', 'Form 4562 Line 22'], input.result.form4562TotalDepreciationCents, [src('f4562', 'manual', 'Form 4562 assets', 'Part III')], BOX_ROLLUP]),
    lineBox([['f4797', '17'], ['Ordinary gain or (loss)', 'Form 4797 Line 17'], input.current.form4797OrdinaryGainLossCents ?? 0, [src('f4797', 'manual', 'Form 4797', 'Part II')], BOX_EDGE_ROLLUP]),
    lineBox([['f6251', '11'], ['Alternative minimum tax', 'Form 6251 Line 11'], input.result.amtCents, [src('f6251', 'manual', 'Form 6251 AMT', 'Line 11')], BOX_EDGE_ROLLUP]),
    lineBox([['f8582', '11'], ['Allowed passive loss', 'Form 8582'], f8582?.allowedPassiveLossCents ?? 0, [src('f8582', 'manual', 'Form 8582', 'Part II')], BOX_EDGE_COMPUTED]),
    lineBox([['f8949', 'gain'], ['Form 8949 net gain or (loss)', 'Form 8949'], input.result.capitalGainOrLossCents, [src('8949', '1099-b', '1099-B lots', 'Box 1d')], BOX_COMPUTED]),
    lineBox([['f8959', '18'], ['Additional Medicare Tax', 'Form 8959 Line 18'], input.result.additionalMedicareTaxCents, [src('f8959', 'w2', 'Medicare wages', 'W-2 Box 5')], BOX_ROLLUP]),
    lineBox([['f8960', '17'], ['Net investment income tax', 'Form 8960 Line 17'], input.result.niitCents, [src('f8960', '1099-div', 'NII sources', 'Part I')], BOX_ROLLUP]),
    lineBox([['f8995A', '39'], ['Qualified business income deduction', 'Form 8995-A / IRC §199A'], input.result.qbiDeductionCents, [src('schC-0', 'manual', 'QBI sources', 'Schedule C/E')], BOX_EDGE_ROLLUP]),
  ]);
}

/** Build the Government Form box catalog for 1040, schedules, and supplemental forms. */
export function buildWorkstationBoxes(input: WorkstationBoxInput): GovernmentFormBox[] {
  return [
    ...build1040Boxes(input.result, input.current, input.prior, input.adjustments),
    ...scheduleBoxes(input.result, input.current, input.prior, input.adjustments),
    ...supplementalFormBoxes(input),
  ];
}
