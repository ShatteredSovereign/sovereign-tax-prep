/**
 * Build the Government Form workstation from the live working return.
 */
import { computeReturnWorkspace } from './compute.ts';
import { hasDigitalAssetActivity, workspaceToBusinessInput, workspaceToForm1040Input } from './map-input.ts';
import { buildBusinessFullFormBoxes } from './full-form-boxes.ts';
import { buildInvestmentFullFormBoxes } from './full-form-invest-boxes.ts';
import {
  buildForm1116Reconciliation,
  buildGovernmentFormWorkstation,
  buildReturnFace,
  type GovernmentFormBox,
  type GovernmentFormId,
  type GovernmentFormWorkstation,
} from '../workpapers/index.ts';
import { workpaperForBox } from '../workpapers/government-form-views.ts';
import type { ReturnWorkspace } from './types.ts';
import type { BusinessReturnResult } from '../federal/business-types.ts';
import { dispositionRows, type DispositionRow } from '../federal/dispositions.ts';
import type { Form1040Result } from '../federal/types.ts';

const REPLACED_FORMS: ReadonlySet<GovernmentFormId> = new Set([
  'f4562', 'f4797', 'f8582', 'f8949', 'f6781',
]);

type Sheets = GovernmentFormWorkstation & {
  readonly dispositions: readonly DispositionRow[];
  readonly itemizedReview?: Pick<Form1040Result, 'itemizedDetails' | 'standardDeductionCents' | 'deductionUsed'>;
};

function papersForSupportedLines(boxes: readonly GovernmentFormBox[]) {
  return boxes.filter((box) => !box.unsupported).map(workpaperForBox).filter((wp) => wp !== null);
}

/**
 * A draft retains the return header and validation detail. Dropping the offending
 * transactions and computing again would create a different return. Business
 * returns also use this shell so they never inherit an unrelated 1040.
 */
function sheetsWithout1040(workspace: ReturnWorkspace, result: unknown): Sheets {
  const business = workspace.form === '1120-S' || workspace.form === '1065';
  const boxes = business && result !== null
    ? buildBusinessFullFormBoxes(workspace, result as BusinessReturnResult, workspaceToBusinessInput(workspace))
    : [];
  const taxYear = workspace.taxYear;
  return {
    taxYear,
    priorTaxYear: taxYear - 1,
    forms: [...new Set(boxes.map((box) => box.formId))],
    boxes,
    workpapers: papersForSupportedLines(boxes),
    dispositions: [],
    sources: [],
    form1116: buildForm1116Reconciliation({
      taxYear, usTaxCents: 0, worldwideTaxableIncomeCents: 0, lines: [], carryforwards: [],
    }),
    oilGas: [],
    adjustments: [],
    audit: [],
    reviewQueue: [],
    payerTemplates: [],
    showPyColumn: false,
    returnFace: buildReturnFace({
      ...workspace.individual, taxYear, w2s: [],
      reportableDigitalAssetActivity: workspace.form === '1040' && hasDigitalAssetActivity(workspace),
    }),
  };
}

function sourceVersions(papers: Sheets['workpapers'], versions: ReturnWorkspace['individual']['wageEdits']) {
  if (!versions) return papers;
  return papers.map(paper => ({
    ...paper,
    rows: paper.rows.map(row => {
      if (row.source?.kind !== 'w2') return row;
      const version = versions[row.source.sourceId + ':' + row.source.pageHint];
      return version ? { ...row, sourceVersion: version } : row;
    }),
  }));
}

function individualSheets(workspace: ReturnWorkspace, result: Form1040Result): Sheets {
  const input = workspaceToForm1040Input(workspace);
  const built = buildGovernmentFormWorkstation({
    current: input,
    priorBoxes: {},
    form1116Lines: [],
    carryforwards: [],
    oilGas: [],
    adjustments: [],
    audit: [],
    payerTemplates: [],
    showPyColumn: false,
    allowIncompleteIdentity: true,
  });
  const extra = buildInvestmentFullFormBoxes(workspace, result);
  return {
    ...built,
    boxes: [...built.boxes.filter((row) => !REPLACED_FORMS.has(row.formId)), ...extra],
    workpapers: sourceVersions(
      [...built.workpapers.filter((wp) => !REPLACED_FORMS.has(wp.formId)), ...papersForSupportedLines(extra)],
      workspace.individual.wageEdits,
    ),
    dispositions: dispositionRows(input),
    itemizedReview: {
      ...(result.itemizedDetails ? { itemizedDetails: result.itemizedDetails } : {}),
      standardDeductionCents: result.standardDeductionCents, deductionUsed: result.deductionUsed,
    },
  };
}

/** Assemble the Government Form workstation from a live working return. */
export function buildLiveGovernmentFormWorkstation(workspace: ReturnWorkspace): Sheets & {
  readonly liveReturn: true;
  readonly returnForm: ReturnWorkspace['form'];
  readonly tieOut: ReturnType<typeof computeReturnWorkspace>['tieOut'];
} {
  const { result, tieOut } = computeReturnWorkspace(workspace);
  const sheets = workspace.form === '1040' && result !== null
    ? individualSheets(workspace, result as Form1040Result)
    : sheetsWithout1040(workspace, result);
  return { ...sheets, liveReturn: true, returnForm: workspace.form, tieOut };
}
