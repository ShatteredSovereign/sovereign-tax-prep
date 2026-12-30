/**
 * Government Form box catalog and workstation assembler.
 * Preparers work in the actual form view; drill-down is 3-tier adaptive.
 */
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input } from '../federal/types.ts';
import { buildForm1116Reconciliation } from './form-1116-table.ts';
import { buildWorkstationBoxes } from './government-form-boxes.ts';
import { scheduleEDisplay } from './schedule-e-activity.ts';
import { sourceViews, workpaperForBox } from './government-form-views.ts';
import { computeOilGasLos } from './oil-gas.ts';
import { buildReturnFace } from './return-face.ts';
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
  GovernmentFormId,
  GovernmentFormWorkstation,
  OilGasLosInput,
  OverrideAdjustment,
  PayerTemplate,
  WorkpaperAuditEvent,
} from './types.ts';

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
  readonly allowIncompleteIdentity?: boolean;
}

const FORM_ORDER: readonly GovernmentFormId[] = [
  '1040', 'sch1', 'sch2', 'sch3', 'schA', 'schB', 'schC', 'schD', 'schE', 'schF', 'schSE',
  'f1116', 'f4562', 'f4797', 'f6251', 'f8582', 'f8949', 'f8959', 'f8960', 'f8995A',
];

/** Assemble the full Government Form workstation from deterministic local inputs. */
export function buildGovernmentFormWorkstation(input: WorkstationBuildInput): GovernmentFormWorkstation {
  const result = computeForm1040(input.current, { allowIncompleteIdentity: input.allowIncompleteIdentity === true });
  const oilGas = input.oilGas.map(computeOilGasLos);
  const form1116 = buildForm1116Reconciliation({
    taxYear: input.current.taxYear,
    usTaxCents: result.regularAndLtcgTaxCents,
    worldwideTaxableIncomeCents: result.taxableIncomeCents,
    lines: input.form1116Lines,
    carryforwards: input.carryforwards,
  });
  const boxes = buildWorkstationBoxes({
    result,
    current: input.current,
    prior: input.priorBoxes,
    ftcCredit: form1116.creditAllowedCents,
    adjustments: input.adjustments,
  });
  const workpapers = boxes.filter(box => !box.unsupported).map(workpaperForBox).filter((wp): wp is GlassBoxWorkpaper => wp !== null);
  return {
    taxYear: input.current.taxYear,
    priorTaxYear: input.current.taxYear - 1,
    forms: FORM_ORDER,
    scheduleE: scheduleEDisplay(input.current, result),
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
    returnFace: buildReturnFace(input.current),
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
