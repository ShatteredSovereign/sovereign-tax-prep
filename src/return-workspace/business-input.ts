/** Translate entity workpapers into the inputs shared by business return computations. */
import { sumCents } from '../core/money.ts';
import type { BusinessIncomeInput } from '../federal/business-types.ts';
import { allocateByOwnershipBps, validateOwnershipBps } from '../federal/k1-allocation.ts';
import { SEPARATE_KEYS } from '../federal/separate-items.ts';
import { businessAssetTotals, businessDispositions } from './business-assets.ts';
import { officerDeduction } from './officer-compensation.ts';
import { requireReviewedDistributions, reviewedOwners } from './owner-basis.ts';
import type { ReturnWorkspace } from './types.ts';

export { depreciationMismatch } from './business-assets.ts';
export { partnerDebtChecks } from './partner-liabilities.ts';

/** A confirmed owner zero overrides the aggregate just like a nonzero amount. */
function ownerDistributionTotal(workspace: ReturnWorkspace): number | undefined {
  const { owners } = workspace.business;
  const amounts = owners.map(owner => owner.distributionsCents).filter(value => value !== undefined);
  if (!amounts.length) return undefined;
  return sumCents(amounts);
}

/** Share one source of distributions across K-1, M-2 and the retained earnings bridge. */
export function distributionTotals(workspace: ReturnWorkspace) {
  const actual = ownerDistributionTotal(workspace);
  requireReviewedDistributions(workspace, actual);
  return { actual, total: actual ?? workspace.business.distributionsCents };
}

function ownersWithDistributions(papers: ReturnWorkspace['business'], actual?: number): ReturnWorkspace['business']['owners'] {
  if (actual !== undefined) return papers.owners;
  if (papers.distributionsCents === 0 || papers.owners.length === 0) return papers.owners;
  validateOwnershipBps(papers.owners);
  const shares = allocateByOwnershipBps(papers.distributionsCents, papers.owners);
  return papers.owners.map((owner, index) => ({ ...owner, distributionsCents: shares[index] }));
}

function detailDeductions(papers: ReturnWorkspace['business']): number {
  const parts = [
    papers.repairsCents, papers.badDebtsCents, papers.taxesAndLicensesCents, papers.interestExpenseCents,
    papers.depletionCents, papers.energyBuildingsCents, papers.advertisingCents, papers.pensionCents, papers.employeeBenefitsCents, papers.mealsCents,
  ];
  return parts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

function otherIncome(papers: ReturnWorkspace['business'], partnership: boolean): number {
  const other = papers.businessOtherIncomeCents ?? 0;
  return partnership ? sumCents([other, papers.otherPartnershipIncomeCents ?? 0, papers.farmProfitCents ?? 0]) : other;
}

/** An entered zero is book income. A blank has no supporting amount. */
export function incomePerBooks(papers: ReturnWorkspace['business']) {
  return papers.bookIncomeEntered || papers.bookIncomeCents !== 0 ? papers.bookIncomeCents : undefined;
}

/** Build 1120-S / 1065 / 1120 engine input from the working return. */
export function workspaceToBusinessInput(workspace: ReturnWorkspace): BusinessIncomeInput {
  const papers = workspace.business;
  const { depreciation, section179 } = businessAssetTotals(workspace);
  const { ordinary, remaining } = businessDispositions(workspace);
  const distributions = distributionTotals(workspace);
  const owners = reviewedOwners(ownersWithDistributions(papers, distributions.actual), workspace.form);
  const partnership = workspace.form === '1065';
  return {
    ...Object.fromEntries(SEPARATE_KEYS.map(key => [key, papers[key]])),
    separatelyStatedTaxExemptInterestCents: papers.separatelyStatedTaxExemptInterestCents,
    section1231Cents: (papers.section1231Cents ?? 0) + remaining,
    section179DeductionCents: (papers.section179DeductionCents ?? 0) + section179,
    taxYear: workspace.taxYear,
    entityName: papers.entityName,
    ein: papers.ein,
    grossReceiptsCents: papers.grossReceiptsCents,
    ordinaryDispositionCents: ordinary,
    businessOtherIncomeCents: otherIncome(papers, partnership),
    returnsAndAllowancesCents: papers.returnsAndAllowancesCents,
    costOfGoodsSoldCents: papers.costOfGoodsSoldCents,
    officerCompensationCents: officerDeduction(workspace),
    salariesAndWagesCents: papers.salariesAndWagesCents,
    rentExpenseCents: papers.rentExpenseCents,
    depreciationForm4562Cents: depreciation,
    otherDeductionsCents: papers.otherDeductionsCents + detailDeductions(papers),
    separatelyStatedInterestCents: papers.separatelyStatedInterestCents,
    separatelyStatedDividendsCents: papers.separatelyStatedDividendsCents,
    distributionsCents: distributions.total,
    bookIncomeCents: incomePerBooks(papers),
    nondeductibleExpensesCents: papers.nondeductibleExpensesCents,
    owners,
    ...(papers.scheduleLBeginning !== undefined ? { scheduleLBeginning: papers.scheduleLBeginning } : {}),
    ...(papers.scheduleLEnding !== undefined ? { scheduleLEnding: papers.scheduleLEnding } : {}),
    ...(papers.scheduleM2 !== undefined ? { scheduleM2: papers.scheduleM2 } : {}),
  };
}
