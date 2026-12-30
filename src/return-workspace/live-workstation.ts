/**
 * Build the Government Form workstation from the live working return.
 */
import { computeReturnWorkspace } from './compute.ts';
import { workspaceToForm1040Input } from './map-input.ts';
import { buildBusinessFullFormBoxes } from './full-form-boxes.ts';
import { buildInvestmentFullFormBoxes } from './full-form-invest-boxes.ts';
import { buildGovernmentFormWorkstation } from '../workpapers/government-form.ts';
import { workpaperForBox } from '../workpapers/government-form-views.ts';
import type { GlassBoxWorkpaper } from '../workpapers/types.ts';
import type { GovernmentFormBox, GovernmentFormId, GovernmentFormWorkstation } from '../workpapers/types.ts';
import type { ReturnWorkspace } from './types.ts';
import type { BusinessReturnResult } from '../federal/business-types.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';

const REPLACED_FORMS: ReadonlySet<GovernmentFormId> = new Set([
  'f4562', 'f4797', 'f8582', 'f8949', 'f6781',
]);

function extraBoxes(workspace: ReturnWorkspace, result: unknown): GovernmentFormBox[] {
  if (result === null) return [];
  if (workspace.form === '1040') return buildInvestmentFullFormBoxes(workspace, result as Form1040Result);
  return buildBusinessFullFormBoxes(workspace, result as BusinessReturnResult);
}

/** Assemble the Government Form workstation from a live working return. */
export function buildLiveGovernmentFormWorkstation(workspace: ReturnWorkspace): GovernmentFormWorkstation & {
  readonly liveReturn: true;
  readonly returnForm: ReturnWorkspace['form'];
  readonly tieOut: ReturnType<typeof computeReturnWorkspace>['tieOut'];
  readonly dispositions: Form1040Input['forms1099B'];
} {
  let input;
  try {
    input = workspaceToForm1040Input(workspace);
  } catch {
    // intentional-fallback: incomplete lots stay editable instead of aborting the workstation.
    input = workspaceToForm1040Input({ ...workspace, activity: [], lots: [] });
  }
  const built = buildGovernmentFormWorkstation({
    current: input,
    priorBoxes: {},
    form1116Lines: [],
    carryforwards: [],
    oilGas: [],
    adjustments: [],
    audit: [],
    payerTemplates: [],
    showPyColumn: true,
    allowIncompleteIdentity: true,
  });
  const computed = computeReturnWorkspace(workspace);
  const extra = extraBoxes(workspace, computed.result);
  const extraPapers = extra.map(workpaperForBox).filter((wp): wp is GlassBoxWorkpaper => wp !== null);
  const kept = built.boxes.filter((row) => !REPLACED_FORMS.has(row.formId));
  return {
    ...built,
    boxes: [...kept, ...extra],
    workpapers: [...built.workpapers.filter((wp) => !REPLACED_FORMS.has(wp.formId)), ...extraPapers],
    liveReturn: true,
    returnForm: workspace.form,
    tieOut: computed.tieOut,
    dispositions: input.forms1099B,
  };
}
