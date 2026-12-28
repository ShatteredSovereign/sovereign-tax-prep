/**
 * Government Form box catalog and workstation assembler.
 * Preparers work in the actual form view; drill-down is 3-tier adaptive.
 */
import { computeForm1040 } from '../federal/form1040.ts';
import { computeForm8582, form8582MagiCents, passiveNetIncludedInAgi } from '../federal/form-8582.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { classifyDrillDown } from './drilldown.ts';
import { crossFootColumns } from './crossfoot.ts';
import { buildForm1116Reconciliation } from './form-1116-table.ts';
import { computeOilGasLos } from './oil-gas.ts';
import { pyVarianceFlags } from './py-compare.ts';
import { buildRolloverWorkpaper, type RolloverSeedRow } from './rollover.ts';
import {
  sampleForm1116Lines,
  sampleFtcCarryforwards,
  sampleOilGasLos,
  samplePriorYearBoxes,
  sampleWorkstation1040,
} from './sample.ts';
import type {
  Form1116SourceLine,
  FtcCarryforwardVintage,
  GlassBoxWorkpaper,
  GovernmentFormBox,
  GovernmentFormId,
  GovernmentFormWorkstation,
  OilGasLosInput,
  OverrideAdjustment,
  PayerTemplate,
  SourceDocumentRef,
  SourceDocumentView,
  WorkpaperAuditEvent,
} from './types.ts';
import type { Cents } from '../core/money.ts';

/** Inputs required to assemble the Government Form workstation. */
export interface WorkstationBuildInput {
  readonly current: Form1040Input;
  readonly priorBoxes: Readonly<Record<string, number>>;
  readonly form1116Lines: readonly Form1116SourceLine[];
  readonly carryforwards: readonly FtcCarryforwardVintage[];
  readonly oilGas: readonly OilGasLosInput[];
  readonly adjustments: readonly OverrideAdjustment[];
  readonly audit: readonly WorkpaperAuditEvent[];
  readonly payerTemplates: readonly PayerTemplate[];
  readonly showPyColumn: boolean;
}

const FORM_ORDER: readonly GovernmentFormId[] = [
  '1040', 'sch1', 'sch2', 'sch3', 'schA', 'schB', 'schC', 'schD', 'schE', 'schF', 'schSE',
  'f1116', 'f4562', 'f4797', 'f6251', 'f8582', 'f8949', 'f8959', 'f8960', 'f8995A',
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

function build1040Boxes(result: Form1040Result, input: Form1040Input, prior: Readonly<Record<string, number>>, adjustments: readonly OverrideAdjustment[]): GovernmentFormBox[] {
  const wages = w2Sources(input);
  const ints = intSources(input);
  const divs = divSources(input);
  const py = (line: string): Cents | null => pyOf(prior, `1040:${line}`);
  const badge = (line: string): boolean => reviewed(adjustments, '1040', line);
  return [
    box({ formId: '1040', line: '1a', label: 'Total amount from Form(s) W-2, box 1', citation: 'Form 1040 Line 1a', amount: result.wagesCents, py: py('1a'), sources: wages, aggregated: wages.length !== 1, adjusted: false, edgeCase: false, reviewBadge: badge('1a') }),
    box({ formId: '1040', line: '2b', label: 'Taxable interest', citation: 'Form 1040 Line 2b / Schedule B', amount: result.taxableInterestCents, py: py('2b'), sources: ints, aggregated: ints.length !== 1, adjusted: false, edgeCase: false, reviewBadge: badge('2b') }),
    box({ formId: '1040', line: '3b', label: 'Ordinary dividends', citation: 'Form 1040 Line 3b / Schedule B', amount: result.ordinaryDividendsCents, py: py('3b'), sources: divs, aggregated: divs.length !== 1, adjusted: (input.forms1099Div ?? []).some((d) => (d.foreignTaxPaidCents ?? 0) > 0), edgeCase: false, reviewBadge: badge('3b') }),
    box({ formId: '1040', line: '7', label: 'Capital gain or (loss)', citation: 'Form 1040 Line 7 / Schedule D', amount: result.capitalGainOrLossCents, py: py('7'), sources: [src('8949', '1099-b', 'Form 8949 lots', 'Part II')], aggregated: true, adjusted: true, edgeCase: false, reviewBadge: badge('7') }),
    box({ formId: '1040', line: '8', label: 'Additional income from Schedule 1', citation: 'Form 1040 Line 8', amount: result.schedule1AdditionalIncomeCents, py: py('8'), sources: [src('sch1', 'manual', 'Schedule 1', 'Line 10')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: badge('8') }),
    box({ formId: '1040', line: '11', label: 'Adjusted gross income', citation: 'Form 1040 Line 11', amount: result.agiCents, py: py('11'), sources: [src('1040-agi', 'manual', 'AGI rollup', 'Line 11')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: badge('11') }),
    box({ formId: '1040', line: '15', label: 'Taxable income', citation: 'Form 1040 Line 15', amount: result.taxableIncomeCents, py: py('15'), sources: [src('1040-ti', 'manual', 'Taxable income', 'Line 15')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: badge('15') }),
    box({ formId: '1040', line: '24', label: 'Total tax', citation: 'Form 1040 Line 24', amount: result.totalTaxCents, py: py('24'), sources: [src('1040-tax', 'manual', 'Total tax', 'Line 24')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: badge('24') }),
  ];
}

function scheduleBoxes(result: Form1040Result, input: Form1040Input, prior: Readonly<Record<string, number>>, adjustments: readonly OverrideAdjustment[]): GovernmentFormBox[] {
  const ints = intSources(input);
  const py = (id: string): Cents | null => pyOf(prior, id);
  return [
    box({ formId: 'schB', line: '2', label: 'Taxable interest total', citation: 'Schedule B Line 2', amount: result.taxableInterestCents, py: py('schB:2'), sources: ints, aggregated: ints.length !== 1, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'schB', '2') }),
    box({ formId: 'schB', line: '6', label: 'Ordinary dividends total', citation: 'Schedule B Line 6', amount: result.ordinaryDividendsCents, py: py('schB:6'), sources: divSources(input), aggregated: true, adjusted: true, edgeCase: false, reviewBadge: reviewed(adjustments, 'schB', '6') }),
    box({ formId: 'schC', line: '31', label: 'Net profit or (loss)', citation: 'Schedule C Line 31', amount: result.scheduleCNetProfitCents, py: py('schC:31'), sources: [src('schC-0', 'manual', 'Schedule C books', 'Line 31')], aggregated: true, adjusted: true, edgeCase: false, reviewBadge: reviewed(adjustments, 'schC', '31') }),
    box({ formId: 'schE', line: '26', label: 'Total rental and royalty income or (loss)', citation: 'Schedule E Line 26', amount: result.scheduleENetIncomeCents, py: py('schE:26'), sources: [src('schE-0', 'manual', 'Schedule E properties', 'Part I')], aggregated: true, adjusted: true, edgeCase: false, reviewBadge: reviewed(adjustments, 'schE', '26') }),
    box({ formId: 'schA', line: '17', label: 'Total itemized deductions', citation: 'Schedule A Line 17', amount: result.itemizedDeductionCents, py: py('schA:17'), sources: [src('scha', 'manual', 'Schedule A', 'Line 17')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'schA', '17') }),
    box({ formId: 'schD', line: '16', label: 'Combined gain or (loss)', citation: 'Schedule D Line 16', amount: result.capitalGainOrLossCents, py: py('schD:16'), sources: [src('8949', '1099-b', 'Form 8949', 'Totals')], aggregated: true, adjusted: true, edgeCase: false, reviewBadge: reviewed(adjustments, 'schD', '16') }),
    box({ formId: 'sch1', line: '10', label: 'Additional income', citation: 'Schedule 1 Line 10', amount: result.schedule1AdditionalIncomeCents, py: py('sch1:10'), sources: [src('sch1', 'manual', 'Schedule 1', 'Line 10')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'sch1', '10') }),
    box({ formId: 'sch2', line: '21', label: 'Other taxes', citation: 'Schedule 2 Line 21', amount: result.schedule2OtherTaxesCents, py: py('sch2:21'), sources: [src('sch2', 'manual', 'Schedule 2', 'Line 21')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'sch2', '21') }),
    box({ formId: 'sch3', line: '1', label: 'Foreign tax credit', citation: 'Schedule 3 Line 1 / Form 1116', amount: result.foreignTaxCreditCents, py: py('sch3:1'), sources: [src('f1116', '1099-div', 'Form 1116', 'Line 24')], aggregated: true, adjusted: true, edgeCase: true, reviewBadge: reviewed(adjustments, 'sch3', '1') }),
    box({ formId: 'schSE', line: '12', label: 'Self-employment tax', citation: 'Schedule SE Line 12', amount: result.selfEmploymentTaxCents, py: py('schSE:12'), sources: [src('schSE', 'manual', 'Schedule SE', 'Line 12')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'schSE', '12') }),
    box({ formId: 'schF', line: '34', label: 'Net farm profit or (loss)', citation: 'Schedule F Line 34', amount: 0, py: py('schF:34'), sources: [src('schF', 'manual', 'Schedule F', 'Line 34')], aggregated: true, adjusted: false, edgeCase: true, reviewBadge: reviewed(adjustments, 'schF', '34') }),
  ];
}

function supplementalFormBoxes(result: Form1040Result, input: Form1040Input, prior: Readonly<Record<string, number>>, ftcCredit: Cents, adjustments: readonly OverrideAdjustment[]): GovernmentFormBox[] {
  const magi = form8582MagiCents(result.agiCents, passiveNetIncludedInAgi(input));
  const f8582 = computeForm8582(input, magi);
  const py = (id: string): Cents | null => pyOf(prior, id);
  return [
    box({ formId: 'f1116', line: 'credit', label: 'Foreign tax credit allowed', citation: 'Form 1116 Line 24 / IRC §904', amount: ftcCredit, py: py('f1116:credit'), sources: [src('1099div-vanguard', '1099-div', '1099-DIV foreign tax', 'Box 7')], aggregated: true, adjusted: true, edgeCase: true, reviewBadge: reviewed(adjustments, 'f1116', 'credit') }),
    box({ formId: 'f4562', line: '22', label: 'Total depreciation', citation: 'Form 4562 Line 22', amount: result.form4562TotalDepreciationCents, py: py('f4562:22'), sources: [src('f4562', 'manual', 'Form 4562 assets', 'Part III')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'f4562', '22') }),
    box({ formId: 'f4797', line: '17', label: 'Ordinary gain or (loss)', citation: 'Form 4797 Line 17', amount: input.form4797OrdinaryGainLossCents ?? 0, py: py('f4797:17'), sources: [src('f4797', 'manual', 'Form 4797', 'Part II')], aggregated: true, adjusted: false, edgeCase: true, reviewBadge: reviewed(adjustments, 'f4797', '17') }),
    box({ formId: 'f6251', line: '11', label: 'Tentative minimum tax (glass-box)', citation: 'Form 6251', amount: 0, py: py('f6251:11'), sources: [src('f6251', 'manual', 'Form 6251 AMT', 'Line 11')], aggregated: true, adjusted: false, edgeCase: true, reviewBadge: reviewed(adjustments, 'f6251', '11') }),
    box({ formId: 'f8582', line: '11', label: 'Allowed passive loss', citation: 'Form 8582', amount: f8582?.allowedPassiveLossCents ?? 0, py: py('f8582:11'), sources: [src('f8582', 'manual', 'Form 8582', 'Part II')], aggregated: true, adjusted: true, edgeCase: true, reviewBadge: reviewed(adjustments, 'f8582', '11') }),
    box({ formId: 'f8949', line: 'gain', label: 'Form 8949 net gain or (loss)', citation: 'Form 8949', amount: result.capitalGainOrLossCents, py: py('f8949:gain'), sources: [src('8949', '1099-b', '1099-B lots', 'Box 1d')], aggregated: true, adjusted: true, edgeCase: false, reviewBadge: reviewed(adjustments, 'f8949', 'gain') }),
    box({ formId: 'f8959', line: '18', label: 'Additional Medicare Tax', citation: 'Form 8959 Line 18', amount: result.additionalMedicareTaxCents, py: py('f8959:18'), sources: [src('f8959', 'w2', 'Medicare wages', 'W-2 Box 5')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'f8959', '18') }),
    box({ formId: 'f8960', line: '17', label: 'Net investment income tax', citation: 'Form 8960 Line 17', amount: result.niitCents, py: py('f8960:17'), sources: [src('f8960', '1099-div', 'NII sources', 'Part I')], aggregated: true, adjusted: false, edgeCase: false, reviewBadge: reviewed(adjustments, 'f8960', '17') }),
    box({ formId: 'f8995A', line: '39', label: 'Qualified business income deduction', citation: 'Form 8995-A / IRC §199A', amount: result.qbiDeductionCents, py: py('f8995A:39'), sources: [src('schC-0', 'manual', 'QBI sources', 'Schedule C/E')], aggregated: true, adjusted: false, edgeCase: true, reviewBadge: reviewed(adjustments, 'f8995A', '39') }),
  ];
}

function autoFlowRowsForBox(formBox: GovernmentFormBox): RolloverSeedRow[] {
  if (formBox.drillDown.sources.length === 0) {
    return [{
      rowId: `${formBox.boxId}-auto`,
      label: formBox.label,
      source: null,
      pyCents: formBox.columns.pyCents,
      autoFlowCents: formBox.columns.autoFlowCents,
      origin: 'auto_flow',
    }];
  }
  return formBox.drillDown.sources.map((source, idx) => ({
    rowId: source.sourceId || `row-${String(idx + 1)}`,
    label: source.label,
    source,
    pyCents: idx === 0 ? formBox.columns.pyCents : null,
    autoFlowCents: idx === 0 ? formBox.columns.autoFlowCents : 0,
    origin: 'auto_flow' as const,
  }));
}

function workpaperForBox(formBox: GovernmentFormBox): GlassBoxWorkpaper | null {
  if (formBox.drillDown.kind !== 'workpaper' || formBox.drillDown.workpaperId === null) return null;
  const autoFlowRows = autoFlowRowsForBox(formBox);
  const first = autoFlowRows[0];
  return buildRolloverWorkpaper({
    workpaperId: formBox.drillDown.workpaperId,
    formId: formBox.formId,
    line: formBox.line,
    title: `${formBox.formId} Line ${formBox.line} — ${formBox.label}`,
    priorYearRows: formBox.columns.pyCents === null || first === undefined ? [] : [{
      rowId: first.rowId,
      label: formBox.label,
      source: first.source,
      pyCents: formBox.columns.pyCents,
      autoFlowCents: 0,
      origin: 'prior_year',
    }],
    autoFlowRows,
  });
}

function form1116SourceKind(kind: Form1116SourceLine['sourceKind']): SourceDocumentView['kind'] {
  if (kind === 'K-3') return 'k3';
  if (kind === 'K-1') return 'k1';
  if (kind === '1099-INT') return '1099-int';
  return '1099-div';
}

function sourceViews(input: Form1040Input, oilGas: readonly OilGasLosInput[], lines: readonly Form1116SourceLine[]): SourceDocumentView[] {
  const views: SourceDocumentView[] = [];
  (input.w2s ?? []).forEach((w, idx) => {
    views.push({
      sourceId: `w2-${String(idx)}`,
      kind: 'w2',
      title: `Form W-2 — ${w.employerName}`,
      fields: [
        { label: 'Employer EIN', value: w.employerEin },
        { label: 'Box 1 Wages', value: String(w.wagesCents) },
        { label: 'Box 2 Federal withheld', value: String(w.federalWithheldCents) },
      ],
    });
  });
  (input.forms1099Int ?? []).forEach((f, idx) => {
    views.push({
      sourceId: `1099int-${String(idx)}`,
      kind: '1099-int',
      title: `Form 1099-INT — ${f.payerName}`,
      fields: [{ label: 'Box 1 Interest', value: String(f.taxableInterestCents) }],
    });
  });
  (input.forms1099Div ?? []).forEach((f, idx) => {
    views.push({
      sourceId: idx === 0 ? '1099div-vanguard' : `1099div-${String(idx)}`,
      kind: '1099-div',
      title: `Form 1099-DIV — ${f.payerName}`,
      fields: [
        { label: 'Box 1a Ordinary dividends', value: String(f.ordinaryDividendsCents) },
        { label: 'Box 7 Foreign tax paid', value: String(f.foreignTaxPaidCents ?? 0) },
      ],
    });
  });
  for (const line of lines) {
    views.push({
      sourceId: line.sourceId,
      kind: form1116SourceKind(line.sourceKind),
      title: line.sourceLabel,
      fields: [
        { label: 'Country', value: line.countryCode },
        { label: 'Foreign tax paid (cents)', value: String(line.foreignTaxPaidCents) },
      ],
    });
  }
  for (const los of oilGas) {
    views.push({
      sourceId: los.losId,
      kind: 'los',
      title: `LOS — ${los.propertyName}`,
      fields: [
        { label: 'Interest', value: los.interestKind },
        { label: 'Gross (cents)', value: String(los.grossRoyaltyOrWorkingCents) },
      ],
    });
  }
  return views;
}

/** Assemble the full Government Form workstation from deterministic local inputs. */
export function buildGovernmentFormWorkstation(input: WorkstationBuildInput): GovernmentFormWorkstation {
  const result = computeForm1040(input.current);
  const oilGas = input.oilGas.map(computeOilGasLos);
  const form1116 = buildForm1116Reconciliation({
    taxYear: input.current.taxYear,
    usTaxCents: result.regularAndLtcgTaxCents,
    worldwideTaxableIncomeCents: result.taxableIncomeCents,
    lines: input.form1116Lines,
    carryforwards: input.carryforwards,
  });
  const boxes = [
    ...build1040Boxes(result, input.current, input.priorBoxes, input.adjustments),
    ...scheduleBoxes(result, input.current, input.priorBoxes, input.adjustments),
    ...supplementalFormBoxes(result, input.current, input.priorBoxes, form1116.creditAllowedCents, input.adjustments),
  ];
  const workpapers = boxes.map(workpaperForBox).filter((wp): wp is GlassBoxWorkpaper => wp !== null);
  return {
    taxYear: input.current.taxYear,
    priorTaxYear: input.current.taxYear - 1,
    forms: FORM_ORDER,
    boxes,
    workpapers,
    sources: sourceViews(input.current, input.oilGas, input.form1116Lines),
    form1116,
    oilGas,
    adjustments: input.adjustments,
    audit: input.audit,
    reviewQueue: input.adjustments.filter((adj) => adj.deltaCents !== 0),
    payerTemplates: input.payerTemplates,
    showPyColumn: input.showPyColumn,
  };
}

/** Default sample workstation used by the local UI when no saved return exists. */
export function buildSampleGovernmentFormWorkstation(): GovernmentFormWorkstation {
  return buildGovernmentFormWorkstation({
    current: sampleWorkstation1040(),
    priorBoxes: samplePriorYearBoxes(),
    form1116Lines: sampleForm1116Lines(),
    carryforwards: sampleFtcCarryforwards(),
    oilGas: sampleOilGasLos(),
    adjustments: [],
    audit: [],
    payerTemplates: [],
    showPyColumn: true,
  });
}
