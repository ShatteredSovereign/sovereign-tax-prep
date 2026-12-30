/**
 * Fill every official numbered line on the live business and investment forms.
 * Lines the engine cannot compute are emitted as unsupported.
 */
import type { GovernmentFormBox } from '../workpapers/types.ts';
import { catalogBoxes, type AmountMap } from './full-form-box-core.ts';
import type { BusinessReturnResult } from '../federal/business-types.ts';
import { scheduleLBoxes } from './full-form-l-boxes.ts';
import {
  FORM_1120S_K1_LINES,
  FORM_1120S_K_LINES,
  FORM_1120S_L_LINES,
  FORM_1120S_LINES,
  FORM_1120S_M1_LINES,
  FORM_1120S_M2_LINES,
} from '../ui/irs-form-lines.ts';
import {
  FORM_1065_K1_LINES,
  FORM_1065_K_LINES,
  FORM_1065_L_LINES,
  FORM_1065_LINES,
  FORM_1065_M1_LINES,
  FORM_1065_M2_LINES,
} from '../ui/irs-form-lines-more.ts';
import { FORM_7203_LINES, PARTNER_BASIS_LINES } from '../ui/irs-form-lines-invest.ts';
import type { ReturnWorkspace } from './types.ts';

function n(value: number | undefined): number {
  return value ?? 0;
}

function page1_1120s(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const b = workspace.business;
  const map = new Map<string, number>();
  const net = b.grossReceiptsCents - b.returnsAndAllowancesCents;
  const gp = net - b.costOfGoodsSoldCents;
  map.set( '1a', b.grossReceiptsCents);
  map.set( '1b', b.returnsAndAllowancesCents);
  map.set( '1c', net);
  map.set( '2', b.costOfGoodsSoldCents);
  map.set( '3', gp);
  map.set( '4', 0);
  map.set( '5', 0);
  map.set( '6', result.grossProfitCents);
  map.set( '7', b.officerCompensationCents);
  map.set( '8', b.salariesAndWagesCents);
  map.set( '9', n(b.repairsCents));
  map.set( '10', n(b.badDebtsCents));
  map.set( '11', b.rentExpenseCents);
  map.set( '12', n(b.taxesAndLicensesCents));
  map.set( '13', n(b.interestExpenseCents));
  map.set( '14', b.depreciationForm4562Cents);
  map.set( '16', n(b.advertisingCents));
  map.set( '17', n(b.pensionCents));
  map.set( '18', n(b.employeeBenefitsCents));
  map.set( '20', b.otherDeductionsCents + n(b.mealsCents));
  map.set( '21', result.totalDeductionsCents);
  map.set( '22', result.ordinaryBusinessIncomeCents);
  return map;
}

function page1_1065(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const b = workspace.business;
  const map = new Map<string, number>();
  const gpays = b.owners.reduce((sum, owner) => sum + (owner.guaranteedPaymentsCents ?? 0), 0);
  const net = b.grossReceiptsCents - b.returnsAndAllowancesCents;
  map.set( '1a', b.grossReceiptsCents);
  map.set( '1b', b.returnsAndAllowancesCents);
  map.set( '1c', net);
  map.set( '2', b.costOfGoodsSoldCents);
  map.set( '3', net - b.costOfGoodsSoldCents);
  map.set( '8', result.grossProfitCents);
  map.set( '9', b.salariesAndWagesCents);
  map.set( '10', gpays);
  map.set( '11', b.repairsCents ?? 0);
  map.set( '12', b.badDebtsCents ?? 0);
  map.set( '13', b.rentExpenseCents);
  map.set( '14', b.taxesAndLicensesCents ?? 0);
  map.set( '15', b.interestExpenseCents ?? 0);
  map.set( '16a', b.depreciationForm4562Cents);
  map.set( '16c', b.depreciationForm4562Cents);
  map.set( '18', b.pensionCents ?? 0);
  map.set( '19', b.employeeBenefitsCents ?? 0);
  map.set( '21', b.otherDeductionsCents + n(b.mealsCents));
  map.set( '22', result.totalDeductionsCents + gpays);
  map.set( '23', result.ordinaryBusinessIncomeCents);
  return map;
}

function k1120s(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  map.set( '1', result.ordinaryBusinessIncomeCents);
  map.set( '4', workspace.business.separatelyStatedInterestCents);
  map.set( '5a', workspace.business.separatelyStatedDividendsCents);
  map.set( '16c', workspace.business.nondeductibleExpensesCents);
  map.set( '16d', workspace.business.distributionsCents);
  map.set( '17c', result.scheduleM2?.dividendDistributionsCents ?? 0);
  map.set( '18', result.ordinaryBusinessIncomeCents - workspace.business.nondeductibleExpensesCents);
  return map;
}

function k1065(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const gpays = workspace.business.owners.reduce((sum, owner) => sum + (owner.guaranteedPaymentsCents ?? 0), 0);
  map.set( '1', result.ordinaryBusinessIncomeCents);
  map.set( '4a', gpays);
  map.set( '4c', gpays);
  map.set( '5', workspace.business.separatelyStatedInterestCents);
  map.set( '6a', workspace.business.separatelyStatedDividendsCents);
  map.set( '18c', workspace.business.nondeductibleExpensesCents);
  map.set( '19a', workspace.business.distributionsCents);
  return map;
}

function m2Amounts(result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const m2 = result.scheduleM2;
  if (m2 === null) return map;
  map.set( '1', m2.beginningAaaCents);
  map.set( '2', m2.ordinaryIncomeCents);
  map.set( '3', m2.separatelyStatedIncomeCents + m2.otherAdditionsCents);
  map.set( '4', m2.ordinaryLossCents);
  map.set( '5', m2.separatelyStatedLossCents + m2.nondeductibleExpensesCents + m2.otherReductionsCents);
  map.set( '6', m2.aaaBeforeDistributionsCents);
  map.set( '7', m2.distributionsFromAaaCents);
  map.set( '8', m2.endingAaaCents);
  return map;
}

function form7203Amounts(result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const row = result.form7203[0];
  if (row === undefined) {
    for (const line of ['1', '2', '3a', '4', '5', '6', '7', '8a', '9', '10', '11', '12', '14', '15', '16', '21', '31', '47']) map.set( line, 0);
    return map;
  }
  map.set( '1', row.beginningStockBasisCents);
  map.set( '2', row.capitalContributionsCents);
  map.set( '3a', Math.max(0, row.incomeIncreasesCents));
  map.set( '4', row.incomeIncreasesCents);
  map.set( '5', row.stockBasisBeforeDistributionsCents);
  map.set( '6', row.nontaxableDistributionsCents);
  map.set( '7', Math.max(0, row.stockBasisBeforeDistributionsCents - row.nontaxableDistributionsCents));
  map.set( '8a', row.nondeductibleExpensesCents);
  map.set( '11', row.allowableLossCents);
  map.set( '12', row.debtBasisRestorationCents);
  map.set( '15', row.endingStockBasisCents);
  map.set( '21', row.beginningDebtBasisCents);
  map.set( '23', row.debtBasisRestorationCents);
  map.set( '31', row.endingDebtBasisCents);
  map.set( '47', row.allowableLossCents);
  return map;
}

function partnerAmounts(result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const row = result.partnerBasis[0];
  if (row === undefined) return map;
  map.set( '1', row.beginningOutsideBasisCents);
  map.set( '2', row.capitalContributionsCents);
  map.set( '3', row.liabilityShareIncreaseCents);
  map.set( '4', row.incomeIncreasesCents);
  map.set( '5', row.distributionsCents);
  map.set( '6', row.nondeductibleExpensesCents);
  map.set( '7', row.allowableLossCents);
  map.set( '8', row.liabilityShareDecreaseCents);
  map.set( '9', row.endingOutsideBasisCents);
  map.set( '10', row.suspendedLossCarryforwardCents);
  return map;
}

function k1Amounts(result: BusinessReturnResult, partnership: boolean): AmountMap {
  const map = new Map<string, number>();
  const k1 = result.k1s[0];
  if (k1 === undefined) return map;
  map.set( '1', k1.ordinaryBusinessIncomeCents);
  map.set( partnership ? '5' : '4', k1.interestIncomeCents);
  map.set( partnership ? '6a' : '5a', k1.dividendsCents);
  if (partnership) {
    map.set( '4c', k1.guaranteedPaymentsCents);
    map.set( '14', k1.selfEmploymentEarningsCents);
    map.set( '19', k1.distributionsCents);
  } else {
    map.set( '16', k1.distributionsCents);
  }
  return map;
}

/** Boxes for a live 1120-S or 1065 return, including unsupported official lines. */
export function buildBusinessFullFormBoxes(workspace: ReturnWorkspace, result: BusinessReturnResult): GovernmentFormBox[] {
  if (workspace.form === '1065') {
    return [
      ...catalogBoxes('f1065', FORM_1065_LINES, page1_1065(workspace, result)),
      ...catalogBoxes('f1065K', FORM_1065_K_LINES, k1065(workspace, result)),
      ...scheduleLBoxes('f1065L', FORM_1065_L_LINES, { beginning: workspace.business.scheduleLBeginning, ending: workspace.business.scheduleLEnding }, true),
      ...catalogBoxes('f1065M1', FORM_1065_M1_LINES, new Map([['1', workspace.business.bookIncomeCents]])),
      ...catalogBoxes('f1065M2', FORM_1065_M2_LINES, new Map()),
      ...catalogBoxes('f1065K1', FORM_1065_K1_LINES, k1Amounts(result, true)),
      ...catalogBoxes('partnerBasis', PARTNER_BASIS_LINES, partnerAmounts(result)),
    ];
  }
  return [
    ...catalogBoxes('f1120s', FORM_1120S_LINES, page1_1120s(workspace, result)),
    ...catalogBoxes('f1120sK', FORM_1120S_K_LINES, k1120s(workspace, result)),
    ...scheduleLBoxes('f1120sL', FORM_1120S_L_LINES, { beginning: workspace.business.scheduleLBeginning, ending: workspace.business.scheduleLEnding }, false),
    ...catalogBoxes('f1120sM1', FORM_1120S_M1_LINES, new Map([['1', workspace.business.bookIncomeCents]])),
    ...catalogBoxes('f1120sM2', FORM_1120S_M2_LINES, m2Amounts(result)),
    ...catalogBoxes('f1120sK1', FORM_1120S_K1_LINES, k1Amounts(result, false)),
    ...catalogBoxes('f7203', FORM_7203_LINES, form7203Amounts(result)),
  ];
}
