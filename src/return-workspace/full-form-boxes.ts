/**
 * Fill every official numbered line on the live business and investment forms.
 * Lines the engine cannot compute are emitted as unsupported.
 */
import { crossFootColumns } from '../workpapers/crossfoot.ts';
import type { GovernmentFormBox, GovernmentFormId } from '../workpapers/types.ts';
import type { BusinessReturnResult, ScheduleLColumnInput } from '../federal/business-types.ts';
import type { Form1040Result } from '../federal/types.ts';
import { workspaceToForm1040Input } from './map-input.ts';
import {
  FORM_1120S_K1_LINES,
  FORM_1120S_K_LINES,
  FORM_1120S_L_LINES,
  FORM_1120S_LINES,
  FORM_1120S_M1_LINES,
  FORM_1120S_M2_LINES,
  type IrsCatalogLine,
} from '../ui/irs-form-lines.ts';
import {
  FORM_1065_K1_LINES,
  FORM_1065_K_LINES,
  FORM_1065_L_LINES,
  FORM_1065_LINES,
  FORM_1065_M1_LINES,
  FORM_1065_M2_LINES,
} from '../ui/irs-form-lines-more.ts';
import {
  FORM_4562_LINES,
  FORM_4797_LINES,
  FORM_6781_LINES,
  FORM_7203_LINES,
  FORM_8582_LINES,
  FORM_8949_LINES,
  PARTNER_BASIS_LINES,
} from '../ui/irs-form-lines-invest.ts';
import type { ReturnWorkspace } from './types.ts';

type AmountMap = ReadonlyMap<string, number>;

function box(
  formId: GovernmentFormId,
  line: string,
  label: string,
  amount: number | null,
  beginning: number | null = null,
): GovernmentFormBox {
  const unsupported = amount === null;
  return {
    formId,
    boxId: `${formId}:${line}`,
    line,
    label,
    irsCitation: unsupported ? `${label} — unsupported` : label,
    columns: crossFootColumns(beginning, amount ?? 0, null),
    drillDown: { kind: 'workpaper', workpaperId: `wp:${formId}:${line}`, sources: [] },
    reviewBadge: false,
    pyFlags: [],
    unsupported,
  };
}

function catalogBoxes(formId: GovernmentFormId, lines: readonly IrsCatalogLine[], amounts: AmountMap): GovernmentFormBox[] {
  return lines.map(([line, label]) => box(formId, line, label, amounts.has(line) ? amounts.get(line) ?? 0 : null));
}

function set(map: Map<string, number>, line: string, amount: number): void {
  map.set(line, amount);
}

function page1_1120s(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const b = workspace.business;
  const map = new Map<string, number>();
  const net = b.grossReceiptsCents - b.returnsAndAllowancesCents;
  const gp = net - b.costOfGoodsSoldCents;
  set(map, '1a', b.grossReceiptsCents);
  set(map, '1b', b.returnsAndAllowancesCents);
  set(map, '1c', net);
  set(map, '2', b.costOfGoodsSoldCents);
  set(map, '3', gp);
  set(map, '4', 0);
  set(map, '5', 0);
  set(map, '6', result.grossProfitCents);
  set(map, '7', b.officerCompensationCents);
  set(map, '8', b.salariesAndWagesCents);
  set(map, '9', n(b.repairsCents));
  set(map, '10', n(b.badDebtsCents));
  set(map, '11', b.rentExpenseCents);
  set(map, '12', n(b.taxesAndLicensesCents));
  set(map, '13', n(b.interestExpenseCents));
  set(map, '14', b.depreciationForm4562Cents);
  set(map, '16', n(b.advertisingCents));
  set(map, '17', n(b.pensionCents));
  set(map, '18', n(b.employeeBenefitsCents));
  set(map, '20', b.otherDeductionsCents + n(b.mealsCents));
  set(map, '21', result.totalDeductionsCents);
  set(map, '22', result.ordinaryBusinessIncomeCents);
  return map;
}

function page1_1065(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const b = workspace.business;
  const map = new Map<string, number>();
  const gpays = b.owners.reduce((sum, owner) => sum + (owner.guaranteedPaymentsCents ?? 0), 0);
  const net = b.grossReceiptsCents - b.returnsAndAllowancesCents;
  set(map, '1a', b.grossReceiptsCents);
  set(map, '1b', b.returnsAndAllowancesCents);
  set(map, '1c', net);
  set(map, '2', b.costOfGoodsSoldCents);
  set(map, '3', net - b.costOfGoodsSoldCents);
  set(map, '8', result.grossProfitCents);
  set(map, '9', b.salariesAndWagesCents);
  set(map, '10', gpays);
  set(map, '11', b.repairsCents ?? 0);
  set(map, '12', b.badDebtsCents ?? 0);
  set(map, '13', b.rentExpenseCents);
  set(map, '14', b.taxesAndLicensesCents ?? 0);
  set(map, '15', b.interestExpenseCents ?? 0);
  set(map, '16a', b.depreciationForm4562Cents);
  set(map, '16c', b.depreciationForm4562Cents);
  set(map, '18', b.pensionCents ?? 0);
  set(map, '19', b.employeeBenefitsCents ?? 0);
  set(map, '21', b.otherDeductionsCents + n(b.mealsCents));
  set(map, '22', result.totalDeductionsCents + gpays);
  set(map, '23', result.ordinaryBusinessIncomeCents);
  return map;
}

function n(value: number | undefined): number {
  return value ?? 0;
}

function scheduleLAssetTotal(col: ScheduleLColumnInput): number {
  return n(col.cashCents) + n(col.tradeNotesReceivableCents) + n(col.inventoriesCents)
    + n(col.otherCurrentAssetsCents) + n(col.loansToOwnersCents)
    + n(col.buildingsAndDepreciableAssetsCents) - n(col.accumulatedDepreciationCents)
    + n(col.landCents) + n(col.otherAssetsCents);
}

function scheduleLAmounts(col: ScheduleLColumnInput | undefined, partnership: boolean): AmountMap {
  const map = new Map<string, number>();
  if (col === undefined) col = {};
  const rows: ReadonlyArray<readonly [string, string, number]> = [
    ['1', '1', n(col.cashCents)],
    ['2a', '2a', n(col.tradeNotesReceivableCents)],
    ['3', '3', n(col.inventoriesCents)],
    ['6', '6', n(col.otherCurrentAssetsCents)],
    ['7', '7a', n(col.loansToOwnersCents)],
    ['10a', '9a', n(col.buildingsAndDepreciableAssetsCents)],
    ['10b', '9b', n(col.accumulatedDepreciationCents)],
    ['12', '11', n(col.landCents)],
    ['14', '13', n(col.otherAssetsCents)],
    ['15', '14', col.totalAssetsCents ?? scheduleLAssetTotal(col)],
    ['16', '15', n(col.accountsPayableCents)],
    ['18', '17', n(col.otherCurrentLiabilitiesCents)],
    ['19', '19a', n(col.loansFromOwnersCents)],
    ['20', '19b', n(col.mortgagesNotesBondsCents)],
    ['21', '20', n(col.otherLiabilitiesCents)],
  ];
  for (const [sLine, pLine, amount] of rows) set(map, partnership ? pLine : sLine, amount);
  if (partnership) {
    set(map, '21', n(col.partnersCapitalCents));
    set(map, '22', col.totalLiabilitiesAndEquityCents ?? (
      n(col.accountsPayableCents) + n(col.otherCurrentLiabilitiesCents) + n(col.loansFromOwnersCents)
      + n(col.mortgagesNotesBondsCents) + n(col.otherLiabilitiesCents) + n(col.partnersCapitalCents)
    ));
  } else {
    set(map, '22', n(col.capitalStockCents));
    set(map, '23', n(col.additionalPaidInCapitalCents));
    set(map, '24', n(col.retainedEarningsCents));
    set(map, '27', col.totalLiabilitiesAndEquityCents ?? (
      n(col.accountsPayableCents) + n(col.otherCurrentLiabilitiesCents) + n(col.loansFromOwnersCents)
      + n(col.mortgagesNotesBondsCents) + n(col.otherLiabilitiesCents) + n(col.capitalStockCents)
      + n(col.additionalPaidInCapitalCents) + n(col.retainedEarningsCents)
    ));
  }
  return map;
}

function scheduleLBoxes(
  formId: GovernmentFormId,
  lines: readonly IrsCatalogLine[],
  beginning: ScheduleLColumnInput | undefined,
  ending: ScheduleLColumnInput | undefined,
  partnership: boolean,
): GovernmentFormBox[] {
  const beg = scheduleLAmounts(beginning, partnership);
  const end = scheduleLAmounts(ending, partnership);
  return lines.map(([line, label]) => box(
    formId,
    line,
    label,
    end.has(line) ? end.get(line) ?? 0 : null,
    beg.has(line) ? beg.get(line) ?? 0 : null,
  ));
}

function k1120s(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  set(map, '1', result.ordinaryBusinessIncomeCents);
  set(map, '4', workspace.business.separatelyStatedInterestCents);
  set(map, '5a', workspace.business.separatelyStatedDividendsCents);
  set(map, '16c', workspace.business.nondeductibleExpensesCents);
  set(map, '16d', workspace.business.distributionsCents);
  set(map, '17c', result.scheduleM2?.dividendDistributionsCents ?? 0);
  set(map, '18', result.ordinaryBusinessIncomeCents - workspace.business.nondeductibleExpensesCents);
  return map;
}

function k1065(workspace: ReturnWorkspace, result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const gpays = workspace.business.owners.reduce((sum, owner) => sum + (owner.guaranteedPaymentsCents ?? 0), 0);
  set(map, '1', result.ordinaryBusinessIncomeCents);
  set(map, '4a', gpays);
  set(map, '4c', gpays);
  set(map, '5', workspace.business.separatelyStatedInterestCents);
  set(map, '6a', workspace.business.separatelyStatedDividendsCents);
  set(map, '18c', workspace.business.nondeductibleExpensesCents);
  set(map, '19a', workspace.business.distributionsCents);
  return map;
}

function m2Amounts(result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const m2 = result.scheduleM2;
  if (m2 === null) return map;
  set(map, '1', m2.beginningAaaCents);
  set(map, '2', m2.ordinaryIncomeCents);
  set(map, '3', m2.separatelyStatedIncomeCents + m2.otherAdditionsCents);
  set(map, '4', m2.ordinaryLossCents);
  set(map, '5', m2.separatelyStatedLossCents + m2.nondeductibleExpensesCents + m2.otherReductionsCents);
  set(map, '6', m2.aaaBeforeDistributionsCents);
  set(map, '7', m2.distributionsFromAaaCents);
  set(map, '8', m2.endingAaaCents);
  return map;
}

function form7203Amounts(result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const row = result.form7203[0];
  if (row === undefined) {
    for (const line of ['1', '2', '3a', '4', '5', '6', '7', '8a', '9', '10', '11', '12', '14', '15', '16', '21', '31', '47']) set(map, line, 0);
    return map;
  }
  set(map, '1', row.beginningStockBasisCents);
  set(map, '2', row.capitalContributionsCents);
  set(map, '3a', Math.max(0, row.incomeIncreasesCents));
  set(map, '4', row.incomeIncreasesCents);
  set(map, '5', row.stockBasisBeforeDistributionsCents);
  set(map, '6', row.nontaxableDistributionsCents);
  set(map, '7', Math.max(0, row.stockBasisBeforeDistributionsCents - row.nontaxableDistributionsCents));
  set(map, '8a', row.nondeductibleExpensesCents);
  set(map, '11', row.allowableLossCents);
  set(map, '12', row.debtBasisRestorationCents);
  set(map, '15', row.endingStockBasisCents);
  set(map, '21', row.beginningDebtBasisCents);
  set(map, '23', row.debtBasisRestorationCents);
  set(map, '31', row.endingDebtBasisCents);
  set(map, '47', row.allowableLossCents);
  return map;
}

function partnerAmounts(result: BusinessReturnResult): AmountMap {
  const map = new Map<string, number>();
  const row = result.partnerBasis[0];
  if (row === undefined) return map;
  set(map, '1', row.beginningOutsideBasisCents);
  set(map, '2', row.capitalContributionsCents);
  set(map, '3', row.liabilityShareIncreaseCents);
  set(map, '4', row.incomeIncreasesCents);
  set(map, '5', row.distributionsCents);
  set(map, '6', row.nondeductibleExpensesCents);
  set(map, '7', row.allowableLossCents);
  set(map, '8', row.liabilityShareDecreaseCents);
  set(map, '9', row.endingOutsideBasisCents);
  set(map, '10', row.suspendedLossCarryforwardCents);
  return map;
}

function k1Amounts(result: BusinessReturnResult, partnership: boolean): AmountMap {
  const map = new Map<string, number>();
  const k1 = result.k1s[0];
  if (k1 === undefined) return map;
  set(map, '1', k1.ordinaryBusinessIncomeCents);
  set(map, partnership ? '5' : '4', k1.interestIncomeCents);
  set(map, partnership ? '6a' : '5a', k1.dividendsCents);
  if (partnership) {
    set(map, '4c', k1.guaranteedPaymentsCents);
    set(map, '14', k1.selfEmploymentEarningsCents);
    set(map, '19', k1.distributionsCents);
  } else {
    set(map, '16', k1.distributionsCents);
  }
  return map;
}

/** Boxes for a live 1120-S or 1065 return, including unsupported official lines. */
export function buildBusinessFullFormBoxes(workspace: ReturnWorkspace, result: BusinessReturnResult): GovernmentFormBox[] {
  if (workspace.form === '1065') {
    return [
      ...catalogBoxes('f1065', FORM_1065_LINES, page1_1065(workspace, result)),
      ...catalogBoxes('f1065K', FORM_1065_K_LINES, k1065(workspace, result)),
      ...scheduleLBoxes('f1065L', FORM_1065_L_LINES, workspace.business.scheduleLBeginning, workspace.business.scheduleLEnding, true),
      ...catalogBoxes('f1065M1', FORM_1065_M1_LINES, new Map([['1', workspace.business.bookIncomeCents]])),
      ...catalogBoxes('f1065M2', FORM_1065_M2_LINES, new Map()),
      ...catalogBoxes('f1065K1', FORM_1065_K1_LINES, k1Amounts(result, true)),
      ...catalogBoxes('partnerBasis', PARTNER_BASIS_LINES, partnerAmounts(result)),
    ];
  }
  return [
    ...catalogBoxes('f1120s', FORM_1120S_LINES, page1_1120s(workspace, result)),
    ...catalogBoxes('f1120sK', FORM_1120S_K_LINES, k1120s(workspace, result)),
    ...scheduleLBoxes('f1120sL', FORM_1120S_L_LINES, workspace.business.scheduleLBeginning, workspace.business.scheduleLEnding, false),
    ...catalogBoxes('f1120sM1', FORM_1120S_M1_LINES, new Map([['1', workspace.business.bookIncomeCents]])),
    ...catalogBoxes('f1120sM2', FORM_1120S_M2_LINES, m2Amounts(result)),
    ...catalogBoxes('f1120sK1', FORM_1120S_K1_LINES, k1Amounts(result, false)),
    ...catalogBoxes('f7203', FORM_7203_LINES, form7203Amounts(result)),
  ];
}

function investmentAmounts(workspace: ReturnWorkspace, result: Form1040Result): {
  readonly f4562: AmountMap;
  readonly f4797: AmountMap;
  readonly f8582: AmountMap;
  readonly f6781: AmountMap;
  readonly f8949: AmountMap;
} {
  const dep = result.form4562TotalDepreciationCents;
  const gain = workspace.dispositions.reduce(
    (sum, row) => sum + (row.proceedsCents - (row.costCents - row.accumulatedDepreciationCents)),
    0,
  );
  const section1256 = workspace.individual.form6781?.section1256GainLossCents ?? 0;
  return {
    f4562: new Map([['12', 0], ['14', 0], ['22', dep]]),
    f4797: new Map([['17', gain], ['18b', gain]]),
    f8582: new Map([['6', workspace.individual.form8582?.magiCents ?? 0], ['11', 0]]),
    f6781: new Map([
      ['3', section1256],
      ['5', section1256],
      ['7', section1256],
      ['8', result.form6781ShortTermCents],
      ['9', result.form6781LongTermCents],
    ]),
    f8949: form8949Totals(workspace),
  };
}

function form8949Totals(workspace: ReturnWorkspace): AmountMap {
  const map = new Map<string, number>();
  const lots = workspaceToForm1040Input(workspace).forms1099B ?? [];
  const short = lots.filter((lot) => lot.term !== 'long');
  const long = lots.filter((lot) => lot.term === 'long');
  const sum = (rows: typeof lots, pick: (lot: (typeof lots)[number]) => number): number => rows.reduce((total, lot) => total + pick(lot), 0);
  set(map, 'I-2d', sum(short, (lot) => lot.proceedsCents));
  set(map, 'I-2e', sum(short, (lot) => lot.costBasisCents));
  set(map, 'I-2g', sum(short, (lot) => lot.washSaleDisallowedCents ?? 0));
  set(map, 'I-2h', sum(short, (lot) => lot.proceedsCents - lot.costBasisCents + (lot.washSaleDisallowedCents ?? 0)));
  set(map, 'II-2d', sum(long, (lot) => lot.proceedsCents));
  set(map, 'II-2e', sum(long, (lot) => lot.costBasisCents));
  set(map, 'II-2g', sum(long, (lot) => lot.washSaleDisallowedCents ?? 0));
  set(map, 'II-2h', sum(long, (lot) => lot.proceedsCents - lot.costBasisCents + (lot.washSaleDisallowedCents ?? 0)));
  set(map, 'gain', sum(lots, (lot) => lot.proceedsCents - lot.costBasisCents + (lot.washSaleDisallowedCents ?? 0)));
  return map;
}

/** Boxes for Forms 4562, 4797, 8582, 6781, and 8949 on a live 1040. */
export function buildInvestmentFullFormBoxes(workspace: ReturnWorkspace, result: Form1040Result): GovernmentFormBox[] {
  const amounts = investmentAmounts(workspace, result);
  return [
    ...catalogBoxes('f4562', FORM_4562_LINES, amounts.f4562),
    ...catalogBoxes('f4797', FORM_4797_LINES, amounts.f4797),
    ...catalogBoxes('f8582', FORM_8582_LINES, amounts.f8582),
    ...catalogBoxes('f6781', FORM_6781_LINES, amounts.f6781),
    ...catalogBoxes('f8949', FORM_8949_LINES, amounts.f8949),
  ];
}
