/**
 * Map working papers into Form 1040 and business-engine inputs.
 */
import { sumCents } from '../core/money.ts';
import { runFifoLots } from '../activity/fifo.ts';
import { currentYearMacrsCents, midQuarterApplies } from '../federal/macrs.ts';
import { sumForm4797OrdinaryCents } from '../federal/form-4797.ts';
import type { BusinessIncomeInput } from '../federal/business-types.ts';
import type { FixedAssetDepreciationInput, Form1040Input, Form1099B } from '../federal/types.ts';
import type { ReturnWorkspace, WorkspaceAsset } from './types.ts';

const BPS_FULL = 10_000;

function assetDepreciation(workspace: ReturnWorkspace, asset: WorkspaceAsset): FixedAssetDepreciationInput | null {
  if (asset.disposed) return null;
  const midQuarter = midQuarterApplies(workspace.assets, workspace.taxYear);
  const computed = currentYearMacrsCents({
    taxYear: workspace.taxYear,
    placedInService: asset.placedInService,
    costCents: asset.costCents,
    recoveryYears: asset.recoveryYears,
    section179Cents: asset.section179Cents,
    electOutOfBonus: asset.electOutOfBonus,
    midQuarter,
  });
  if (asset.activity === 'business') return null;
  return {
    assetDescription: asset.description,
    section179Cents: computed.section179Cents,
    bonusDepreciationCents: computed.bonusCents,
    macrsDepreciationCents: computed.macrsCents,
    activity: asset.activity,
  };
}

function businessDepreciationCents(workspace: ReturnWorkspace): number {
  const midQuarter = midQuarterApplies(workspace.assets, workspace.taxYear);
  let total = 0;
  for (const asset of workspace.assets) {
    if (asset.disposed || asset.activity !== 'business') continue;
    total += currentYearMacrsCents({
      taxYear: workspace.taxYear,
      placedInService: asset.placedInService,
      costCents: asset.costCents,
      recoveryYears: asset.recoveryYears,
      section179Cents: asset.section179Cents,
      electOutOfBonus: asset.electOutOfBonus,
      midQuarter,
    }).totalCents;
  }
  return total;
}

function activityWithRsuBasis(workspace: ReturnWorkspace): ReturnWorkspace['activity'] {
  return workspace.activity.map((row) => {
    if (!row.action.includes('RSU')) return row;
    const vest = workspace.individual.rsuVests.find((item) => item.symbol === row.symbol && item.vestDate === row.date);
    if (vest === undefined) return row;
    return { ...row, costCents: vest.fmvPerShareCents };
  });
}

function mergedLots(workspace: ReturnWorkspace): { readonly forms1099B: readonly Form1099B[]; readonly openLots: Form1040Input['openSecurityLots'] } {
  const seen = new Set<string>();
  const yearEnd = `${String(workspace.taxYear)}-12-31`;
  const washEnd = `${String(workspace.taxYear + 1)}-01-31`;
  const activity = activityWithRsuBasis(workspace).filter((row) => {
    if (seen.has(row.txnId)) return false;
    seen.add(row.txnId);
    if (row.date <= yearEnd) return true;
    return row.date <= washEnd && row.action.includes('BUY');
  });
  const fifo = activity.length > 0 || workspace.lots.length > 0
    ? runFifoLots(workspace.lots, activity)
    : { dispositions: [], openLots: workspace.individual.openSecurityLots, remainingLots: [] };
  const year = String(workspace.taxYear);
  const computed = fifo.dispositions.filter((lot) => lot.dateSold.startsWith(year));
  const forms1099B = workspace.activity.length > 0 ? computed : workspace.individual.forms1099B;
  return { forms1099B, openLots: fifo.openLots };
}

function stakingIncomeCents(workspace: ReturnWorkspace): number {
  return sumCents(workspace.individual.stakingRewards.map((row) => row.fmvCents));
}

function activityInterest(workspace: ReturnWorkspace): NonNullable<Form1040Input['forms1099Int']> {
  const year = String(workspace.taxYear);
  const cents = workspace.activity
    .filter((row) => row.date.startsWith(year) && row.action.includes('INTEREST'))
    .reduce((sum, row) => sum + Math.abs(row.proceedsCents), 0);
  if (cents === 0) return [];
  return [{ payerName: 'Imported interest', taxableInterestCents: cents }];
}

function activityDividends(workspace: ReturnWorkspace): NonNullable<Form1040Input['forms1099Div']> {
  const year = String(workspace.taxYear);
  const cents = workspace.activity
    .filter((row) => row.date.startsWith(year) && row.action.includes('DIVIDEND') && !row.ira)
    .reduce((sum, row) => sum + Math.abs(row.proceedsCents), 0);
  if (cents === 0) return [];
  return [{ payerName: 'Imported dividends', ordinaryDividendsCents: cents, qualifiedDividendsCents: 0 }];
}

/** Build Form 1040 engine input from the working return. */
export function workspaceToForm1040Input(workspace: ReturnWorkspace): Form1040Input {
  const lots = mergedLots(workspace);
  const assets = workspace.assets
    .map((asset) => assetDepreciation(workspace, asset))
    .filter((row): row is FixedAssetDepreciationInput => row !== null);
  const papers = workspace.individual;
  return {
    taxYear: workspace.taxYear,
    filingStatus: papers.filingStatus,
    filingMode: papers.filingMode,
    taxpayer: papers.taxpayer,
    ...(papers.spouse !== undefined ? { spouse: papers.spouse } : {}),
    w2s: papers.w2s,
    forms1099Int: [...papers.forms1099Int, ...activityInterest(workspace)],
    forms1099Div: [...papers.forms1099Div, ...activityDividends(workspace)],
    forms1099Nec: papers.forms1099Nec,
    forms1099B: lots.forms1099B,
    openSecurityLots: lots.openLots,
    scheduleC: papers.scheduleC,
    scheduleEProperties: papers.scheduleEProperties,
    ...(papers.form8582 !== undefined ? { form8582: papers.form8582 } : {
      form8582: { priorYearSuspendedLossCents: papers.passiveActivityLossCarryforwardCents },
    }),
    ...(papers.form6781 !== undefined ? { form6781: papers.form6781 } : {}),
    ...(assets.length > 0 ? { fixedAssets: assets } : {}),
    otherIncomeCents: papers.otherIncomeCents + stakingIncomeCents(workspace),
    estimatedTaxPaymentsCents: papers.estimatedTaxPaymentsCents,
    form4797OrdinaryGainLossCents: sumForm4797OrdinaryCents(workspace.dispositions),
    priorYearSaly: {
      shortTermCapitalLossCarryforwardCents: papers.shortTermCapitalLossCarryforwardCents,
      longTermCapitalLossCarryforwardCents: papers.longTermCapitalLossCarryforwardCents,
      passiveActivityLossCarryforwardCents: papers.passiveActivityLossCarryforwardCents,
    },
  };
}

function ownersWithDistributions(papers: ReturnWorkspace['business']): ReturnWorkspace['business']['owners'] {
  if (papers.owners.some((owner) => owner.distributionsCents !== undefined && owner.distributionsCents !== 0)) {
    return papers.owners;
  }
  if (papers.distributionsCents === 0 || papers.owners.length === 0) return papers.owners;
  return papers.owners.map((owner) => ({
    ...owner,
    distributionsCents: Math.round((papers.distributionsCents * owner.ownershipBps) / BPS_FULL),
  }));
}

function detailDeductions(papers: ReturnWorkspace['business']): number {
  const parts = [
    papers.repairsCents, papers.badDebtsCents, papers.taxesAndLicensesCents, papers.interestExpenseCents,
    papers.advertisingCents, papers.pensionCents, papers.employeeBenefitsCents, papers.mealsCents,
  ];
  return parts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

/** Build 1120-S / 1065 / 1120 engine input from the working return. */
export function workspaceToBusinessInput(workspace: ReturnWorkspace): BusinessIncomeInput {
  const papers = workspace.business;
  const dep = papers.depreciationForm4562Cents !== 0 ? papers.depreciationForm4562Cents : businessDepreciationCents(workspace);
  const gain = sumForm4797OrdinaryCents(workspace.dispositions);
  return {
    taxYear: workspace.taxYear,
    entityName: papers.entityName,
    ein: papers.ein,
    grossReceiptsCents: papers.grossReceiptsCents + (gain > 0 ? gain : 0),
    returnsAndAllowancesCents: papers.returnsAndAllowancesCents,
    costOfGoodsSoldCents: papers.costOfGoodsSoldCents,
    officerCompensationCents: papers.officerCompensationCents,
    salariesAndWagesCents: papers.salariesAndWagesCents,
    rentExpenseCents: papers.rentExpenseCents,
    depreciationForm4562Cents: dep,
    otherDeductionsCents: papers.otherDeductionsCents + detailDeductions(papers) + (gain < 0 ? -gain : 0),
    separatelyStatedInterestCents: papers.separatelyStatedInterestCents,
    separatelyStatedDividendsCents: papers.separatelyStatedDividendsCents,
    distributionsCents: papers.distributionsCents,
    bookIncomeCents: papers.bookIncomeCents,
    nondeductibleExpensesCents: papers.nondeductibleExpensesCents,
    owners: ownersWithDistributions(papers),
    ...(papers.scheduleLBeginning !== undefined ? { scheduleLBeginning: papers.scheduleLBeginning } : {}),
    ...(papers.scheduleLEnding !== undefined ? { scheduleLEnding: papers.scheduleLEnding } : {}),
    ...(papers.scheduleM2 !== undefined ? { scheduleM2: papers.scheduleM2 } : {}),
  };
}
