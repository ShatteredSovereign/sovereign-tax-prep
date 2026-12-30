/**
 * Build the Government Form workstation from the live working return.
 */
import { computeReturnWorkspace } from './compute.ts';
import { workspaceToForm1040Input } from './map-input.ts';
import { buildGovernmentFormWorkstation } from '../workpapers/government-form.ts';
import { workpaperForBox } from '../workpapers/government-form-views.ts';
import { crossFootColumns } from '../workpapers/crossfoot.ts';
import type { GlassBoxWorkpaper } from '../workpapers/types.ts';
import type { GovernmentFormBox, GovernmentFormId, GovernmentFormWorkstation } from '../workpapers/types.ts';
import type { ReturnWorkspace } from './types.ts';
import type { BusinessReturnResult, ScheduleLColumnResult } from '../federal/business-types.ts';
import type { Form1040Result } from '../federal/types.ts';

function box(formId: GovernmentFormId, line: string, label: string, amount: number): GovernmentFormBox {
  return {
    formId,
    boxId: `${formId}:${line}`,
    line,
    label,
    irsCitation: label,
    columns: crossFootColumns(null, amount, null),
    drillDown: { kind: 'workpaper', workpaperId: `wp:${formId}:${line}`, sources: [] },
    reviewBadge: false,
    pyFlags: [],
  };
}

function businessBoxes(workspace: ReturnWorkspace, result: BusinessReturnResult): GovernmentFormBox[] {
  const b = workspace.business;
  const end = result.scheduleL?.ending;
  const boxes: GovernmentFormBox[] = [
    box('f1120s', '1a', 'Gross receipts', b.grossReceiptsCents),
    box('f1120s', '1b', 'Returns and allowances', b.returnsAndAllowancesCents),
    box('f1120s', '7', 'Officer compensation', b.officerCompensationCents),
    box('f1120s', '8', 'Salaries and wages', b.salariesAndWagesCents),
    box('f1120s', '11', 'Rents', b.rentExpenseCents),
    box('f1120s', '14', 'Depreciation', b.depreciationForm4562Cents),
    box('f1120s', '19', 'Other deductions', b.otherDeductionsCents),
    box('f1120s', '21', 'Ordinary business income', result.ordinaryBusinessIncomeCents),
    box('f1120sK', '1', 'Ordinary business income', result.ordinaryBusinessIncomeCents),
    box('f1120sK', '16c', 'Nondeductible expenses', b.nondeductibleExpensesCents),
    box('f1120sK', '16d', 'Distributions', b.distributionsCents),
    box('f1065', '1a', 'Gross receipts', b.grossReceiptsCents),
    box('f1065', '9', 'Salaries and wages', b.salariesAndWagesCents),
    box('f1065', '10', 'Guaranteed payments', b.owners.reduce((sum, o) => sum + (o.guaranteedPaymentsCents ?? 0), 0)),
    box('f1065', '16a', 'Depreciation', b.depreciationForm4562Cents),
    box('f1065', '22', 'Ordinary business income', result.ordinaryBusinessIncomeCents),
    box('f1065K', '1', 'Ordinary business income', result.ordinaryBusinessIncomeCents),
    box('f1065K', '18c', 'Nondeductible expenses', b.nondeductibleExpensesCents),
    box('f1065K', '19a', 'Distributions', b.distributionsCents),
  ];
  boxes.push(...scheduleLBoxes(end));
  boxes.push(...m2Boxes(result));
  boxes.push(...basisBoxes(result));
  return boxes;
}

function scheduleLBoxes(end: ScheduleLColumnResult | null | undefined): GovernmentFormBox[] {
  if (end === null || end === undefined) return [];
  return [
    box('f1120sL', '1b', 'Cash', end.cashCents),
    box('f1120sL', '15', 'Total assets', end.totalAssetsCents),
    box('f1120sL', '27', 'Total liabilities and equity', end.totalLiabilitiesAndEquityCents),
    box('f1065L', '15', 'Total assets', end.totalAssetsCents),
    box('f1065L', '21', 'Partners capital', end.totalEquityCents),
  ];
}

function m2Boxes(result: BusinessReturnResult): GovernmentFormBox[] {
  if (result.scheduleM2 === null) return [];
  return [
    box('f1120sM2', '1', 'Beginning AAA', result.scheduleM2.beginningAaaCents),
    box('f1120sM2', '8', 'Ending AAA', result.scheduleM2.endingAaaCents),
    box('f1120sM2', 'AEP', 'AE&P', result.scheduleM2.accumulatedEarningsAndProfitsCents),
    box('f1120sM2', 'DIV', 'Dividend distributions', result.scheduleM2.dividendDistributionsCents),
  ];
}

function basisBoxes(result: BusinessReturnResult): GovernmentFormBox[] {
  const boxes: GovernmentFormBox[] = [];
  for (const [idx, owner] of result.form7203.entries()) {
    boxes.push(box('f7203', `15-${String(idx + 1)}`, `Ending stock basis ${owner.ownerName}`, owner.endingStockBasisCents));
    boxes.push(box('f7203', `31-${String(idx + 1)}`, `Ending debt basis ${owner.ownerName}`, owner.endingDebtBasisCents));
  }
  if (result.form7203[0] !== undefined && result.form7203.length === 1) {
    boxes.push(box('f7203', '15', 'Ending stock basis', result.form7203[0].endingStockBasisCents));
    boxes.push(box('f7203', '31', 'Ending debt basis', result.form7203[0].endingDebtBasisCents));
    boxes.push(box('f7203', '16d', 'Excess distribution capital gain', result.form7203[0].excessDistributionGainCents));
  }
  if (result.partnerBasis.length === 0) boxes.push(box('partnerBasis', 'END', 'Ending outside basis', 0));
  for (const [idx, partner] of result.partnerBasis.entries()) {
    boxes.push(box('partnerBasis', `END-${String(idx + 1)}`, `Ending outside basis ${partner.ownerName}`, partner.endingOutsideBasisCents));
  }
  return boxes;
}

function extraBoxes(workspace: ReturnWorkspace, result: unknown): GovernmentFormBox[] {
  if (result === null) return [];
  if (workspace.form === '1040') return form6781Boxes(result as Form1040Result);
  return businessBoxes(workspace, result as BusinessReturnResult);
}

function form6781Boxes(result: Form1040Result): GovernmentFormBox[] {
  return [
    box('f6781', '8', 'Section 1256 short-term', result.form6781ShortTermCents),
    box('f6781', '9', 'Section 1256 long-term', result.form6781LongTermCents),
  ];
}

/** Assemble the Government Form workstation from a live working return. */
export function buildLiveGovernmentFormWorkstation(workspace: ReturnWorkspace): GovernmentFormWorkstation & {
  readonly liveReturn: true;
  readonly returnForm: ReturnWorkspace['form'];
  readonly tieOut: ReturnType<typeof computeReturnWorkspace>['tieOut'];
} {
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
    showPyColumn: true,
    allowIncompleteIdentity: true,
  });
  const computed = computeReturnWorkspace(workspace);
  const extra = extraBoxes(workspace, computed.result);
  const extraPapers = extra.map(workpaperForBox).filter((wp): wp is GlassBoxWorkpaper => wp !== null);
  return {
    ...built,
    boxes: [...built.boxes, ...extra],
    workpapers: [...built.workpapers, ...extraPapers],
    liveReturn: true,
    returnForm: workspace.form,
    tieOut: computed.tieOut,
  };
}
