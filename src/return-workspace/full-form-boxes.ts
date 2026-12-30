/**
 * Fill every official numbered line on the live business and investment forms.
 * Lines the engine cannot compute are emitted as unsupported.
 */
import type { GovernmentFormBox } from '../workpapers/types.ts';
import { catalogBoxes, type AmountMap } from './full-form-box-core.ts';
import type { BusinessIncomeInput, BusinessReturnResult } from '../federal/business-types.ts';
import { scheduleLBoxes } from './full-form-l-boxes.ts';
import {
  FORM_1120S_L_LINES,
  FORM_1120S_LINES,
  FORM_1120S_M1_LINES,
  FORM_1120S_M2_LINES,
} from '../ui/irs-form-lines.ts';
import {
  FORM_1065_L_LINES,
  FORM_1065_LINES,
  FORM_1065_M1_LINES,
  FORM_1065_M2_LINES,
} from '../ui/irs-form-lines-more.ts';
import { guaranteedPayments, ownerBoxes, scheduleKBoxes } from './business-k-boxes.ts';
import { businessAssetTotals, businessDispositions } from './business-assets.ts';
import { FORM_4562_LINES, FORM_4797_LINES } from '../ui/irs-form-lines-invest.ts';
import type { ReturnWorkspace } from './types.ts';

function n(value: number | undefined): number {
  return value ?? 0;
}

function commonLines(workspace: ReturnWorkspace, result: BusinessReturnResult, input: BusinessIncomeInput): Map<string, number> {
  const b = workspace.business;
  const map = new Map<string, number>();
  const partnership = result.form === '1065';
  map.set('1a', b.grossReceiptsCents);
  map.set('1b', b.returnsAndAllowancesCents);
  map.set('1c', b.grossReceiptsCents - b.returnsAndAllowancesCents);
  map.set('2', b.costOfGoodsSoldCents);
  map.set('3', result.grossProfitCents);
  map.set(partnership ? '6' : '4', n(input.ordinaryDispositionCents));
  map.set(partnership ? '7' : '5', n(b.businessOtherIncomeCents));
  map.set(partnership ? '8' : '6', result.ordinaryBusinessIncomeCents + result.totalDeductionsCents);
  map.set(partnership ? '22' : '21', result.totalDeductionsCents);
  map.set(partnership ? '23' : '22', result.ordinaryBusinessIncomeCents);
  return map;
}

function page1(workspace: ReturnWorkspace, result: BusinessReturnResult, input: BusinessIncomeInput): AmountMap {
  const b = workspace.business;
  const map = commonLines(workspace, result, input);
  const partnership = result.form === '1065';
  const pairs: [string, string, number][] = [
    ['9', '11', n(b.repairsCents)], ['10', '12', n(b.badDebtsCents)], ['11', '13', b.rentExpenseCents],
    ['12', '14', n(b.taxesAndLicensesCents)], ['13', '15', n(b.interestExpenseCents)],
    ['14', '16c', n(input.depreciationForm4562Cents)], ['15', '17', n(b.depletionCents)],
    ['17', '18', n(b.pensionCents)], ['18', '19', n(b.employeeBenefitsCents)], ['19', '20', n(b.energyBuildingsCents)],
  ];
  for (const [corp, partner, amount] of pairs) map.set(partnership ? partner : corp, amount);
  const other = b.otherDeductionsCents + n(b.mealsCents);
  if (partnership) {
    map.set('4', n(b.otherPartnershipIncomeCents));
    map.set('5', n(b.farmProfitCents));
    map.set('9', b.salariesAndWagesCents + b.officerCompensationCents);
    map.set('10', guaranteedPayments(result));
    map.set('16a', n(input.depreciationForm4562Cents) + n(b.depreciationElsewhereCents));
    map.set('16b', n(b.depreciationElsewhereCents));
    map.set('21', other + n(b.advertisingCents));
  } else {
    map.set('7', b.officerCompensationCents);
    map.set('8', b.salariesAndWagesCents);
    map.set('16', n(b.advertisingCents));
    map.set('20', other);
  }
  return map;
}

function m2Amounts(result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const m2 = result.scheduleM2;
  if (m2 === null) return map;
  map.set('1', m2.beginningAaaCents);
  map.set('2', m2.ordinaryIncomeCents);
  map.set('3', m2.separatelyStatedIncomeCents + m2.otherAdditionsCents);
  map.set('4', m2.ordinaryLossCents);
  map.set('5', m2.separatelyStatedLossCents + m2.nondeductibleExpensesCents + m2.otherReductionsCents);
  map.set('6', m2.aaaBeforeDistributionsCents);
  map.set('7', m2.distributionsFromAaaCents);
  map.set('8', m2.endingAaaCents);
  return map;
}

function assetBoxes(workspace: ReturnWorkspace): GovernmentFormBox[] {
  const dep = businessAssetTotals(workspace);
  const sales = businessDispositions(workspace);
  const deduction = new Map<string, number>([['6', dep.section179], ['14', dep.bonus]]);
  const gains = new Map<string, number>([
    ['13', sales.recapture], ['17', sales.ordinary], ['31', sales.recapture], ['32', sales.remaining],
  ]);
  return [...catalogBoxes('f4562', FORM_4562_LINES, deduction), ...catalogBoxes('f4797', FORM_4797_LINES, gains)];
}

/** Boxes for a live 1120-S or 1065 return, including unsupported official lines. */
export function buildBusinessFullFormBoxes(
  workspace: ReturnWorkspace, result: BusinessReturnResult, input: BusinessIncomeInput,
): GovernmentFormBox[] {
  const index = workspace.business.selectedOwner ?? 0;
  const assets = assetBoxes(workspace);
  if (workspace.form === '1065') {
    return [
      ...catalogBoxes('f1065', FORM_1065_LINES, page1(workspace, result, input)),
      ...scheduleKBoxes(input, result),
      ...scheduleLBoxes('f1065L', FORM_1065_L_LINES, { beginning: workspace.business.scheduleLBeginning, ending: workspace.business.scheduleLEnding }, true),
      ...catalogBoxes('f1065M1', FORM_1065_M1_LINES, new Map([['1', workspace.business.bookIncomeCents]])),
      ...catalogBoxes('f1065M2', FORM_1065_M2_LINES, new Map()),
      ...ownerBoxes(result, index),
      ...assets,
    ];
  }
  return [
    ...catalogBoxes('f1120s', FORM_1120S_LINES, page1(workspace, result, input)),
    ...scheduleKBoxes(input, result),
    ...scheduleLBoxes('f1120sL', FORM_1120S_L_LINES, { beginning: workspace.business.scheduleLBeginning, ending: workspace.business.scheduleLEnding }, false),
    ...catalogBoxes('f1120sM1', FORM_1120S_M1_LINES, new Map([['1', workspace.business.bookIncomeCents]])),
    ...catalogBoxes('f1120sM2', FORM_1120S_M2_LINES, m2Amounts(result)),
    ...ownerBoxes(result, index),
    ...assets,
  ];
}
