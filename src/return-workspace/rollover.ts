/**
 * Roll a computed working return forward, and apply a prior-year takeover.
 */
import { computeReturnWorkspace } from './compute.ts';
import { emptyReturnWorkspace } from './empty.ts';
import type { PriorYearTakeover, ReturnWorkspace } from './types.ts';
import type { TaxYear } from '../tax-packs/types.ts';
import type { BusinessReturnResult } from '../federal/business-types.ts';
import type { Form1040Result } from '../federal/types.ts';

const YEAR_2024 = 2024;
const YEAR_2025 = 2025;
const YEAR_2026 = 2026;

function nextYear(year: number): TaxYear {
  const next = year + 1;
  if (next !== YEAR_2025 && next !== YEAR_2026 && next !== YEAR_2024) {
    return YEAR_2026;
  }
  return next;
}

function roll1040(workspace: ReturnWorkspace, result: Form1040Result): ReturnWorkspace {
  const next = emptyReturnWorkspace('1040', nextYear(workspace.taxYear));
  return {
    ...next,
    individual: {
      ...next.individual,
      filingStatus: workspace.individual.filingStatus,
      taxpayer: workspace.individual.taxpayer,
      ...(workspace.individual.spouse !== undefined ? { spouse: workspace.individual.spouse } : {}),
      shortTermCapitalLossCarryforwardCents: result.salyCarryforwards.shortTermCapitalLossCents,
      longTermCapitalLossCarryforwardCents: result.salyCarryforwards.longTermCapitalLossCents,
      passiveActivityLossCarryforwardCents: result.salyCarryforwards.passiveActivityLossCents,
      form8582: { priorYearSuspendedLossCents: result.salyCarryforwards.passiveActivityLossCents },
    },
    assets: workspace.assets.map((asset) => ({
      ...asset,
      priorAccumulatedCents: asset.priorAccumulatedCents,
    })),
    lots: workspace.lots,
    accounts: workspace.accounts,
    audit: [{ at: new Date().toISOString(), actor: 'rollover', action: 'roll-forward', detail: `Rolled Form 1040 from ${String(workspace.taxYear)}.` }],
  };
}

function firstDefined(primary: number | undefined, fallback: number | undefined): number | undefined {
  return primary ?? fallback;
}

function rollOwner(owner: ReturnWorkspace['business']['owners'][number], result: BusinessReturnResult): ReturnWorkspace['business']['owners'][number] {
  const stock = result.form7203.find((row) => row.ownerTin === owner.tin);
  const partner = result.partnerBasis.find((row) => row.ownerTin === owner.tin);
  return {
    ...owner,
    beginningStockBasisCents: firstDefined(stock?.endingStockBasisCents, owner.beginningStockBasisCents),
    beginningDebtBasisCents: firstDefined(stock?.endingDebtBasisCents, owner.beginningDebtBasisCents),
    priorYearSuspendedLossCents: firstDefined(stock?.suspendedLossCarryforwardCents, partner?.suspendedLossCarryforwardCents) ?? 0,
    beginningOutsideBasisCents: firstDefined(partner?.endingOutsideBasisCents, owner.beginningOutsideBasisCents),
    beginningRecourseLiabilitiesShareCents: owner.recourseLiabilitiesShareCents,
    beginningNonrecourseLiabilitiesShareCents: owner.nonrecourseLiabilitiesShareCents,
    beginningQualifiedNonrecourseLiabilitiesShareCents: owner.qualifiedNonrecourseLiabilitiesShareCents,
  };
}

function rollBusiness(workspace: ReturnWorkspace, result: BusinessReturnResult): ReturnWorkspace {
  const next = emptyReturnWorkspace(workspace.form, nextYear(workspace.taxYear));
  const owners = workspace.business.owners.map((owner) => rollOwner(owner, result));
  return {
    ...next,
    business: {
      ...workspace.business,
      owners,
      scheduleLBeginning: workspace.business.scheduleLEnding,
      scheduleLEnding: undefined,
      scheduleM2: result.scheduleM2 === null ? workspace.business.scheduleM2 : {
        beginningAaaCents: result.scheduleM2.endingAaaCents,
        beginningOaaCents: result.scheduleM2.endingOaaCents,
        beginningPtiCents: result.scheduleM2.endingPtiCents,
        accumulatedEarningsAndProfitsCents: result.scheduleM2.accumulatedEarningsAndProfitsCents,
      },
      grossReceiptsCents: 0,
      returnsAndAllowancesCents: 0,
      officerCompensationCents: 0,
      salariesAndWagesCents: 0,
      rentExpenseCents: 0,
      depreciationForm4562Cents: 0,
      otherDeductionsCents: 0,
      distributionsCents: 0,
      nondeductibleExpensesCents: 0,
    },
    assets: workspace.assets.filter((asset) => !asset.disposed),
    audit: [{ at: new Date().toISOString(), actor: 'rollover', action: 'roll-forward', detail: `Rolled Form ${workspace.form} from ${String(workspace.taxYear)}.` }],
  };
}

/** Compute the current year, then open the next year with carried balances. */
export function rollForwardWorkspace(workspace: ReturnWorkspace): ReturnWorkspace {
  const computed = computeReturnWorkspace(workspace);
  if (workspace.form === '1040') return roll1040(workspace, computed.result as Form1040Result);
  return rollBusiness(workspace, computed.result as BusinessReturnResult);
}

/** Apply prior-year takeover balances onto the current working return. */
export function applyPriorYearTakeover(workspace: ReturnWorkspace, takeover: PriorYearTakeover): ReturnWorkspace {
  if (workspace.form === '1040') {
    return {
      ...workspace,
      takeover,
      individual: {
        ...workspace.individual,
        shortTermCapitalLossCarryforwardCents: takeover.shortTermCapitalLossCarryforwardCents,
        longTermCapitalLossCarryforwardCents: takeover.longTermCapitalLossCarryforwardCents,
        passiveActivityLossCarryforwardCents: takeover.passiveActivityLossCarryforwardCents,
        form8582: { priorYearSuspendedLossCents: takeover.passiveActivityLossCarryforwardCents },
      },
      assets: takeover.assets.length > 0 ? takeover.assets : workspace.assets,
      audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'takeover', action: 'prior-year', detail: `Entered ${String(takeover.sourceYear)} takeover balances.` }],
    };
  }
  return {
    ...workspace,
    takeover,
    business: {
      ...workspace.business,
      owners: takeover.owners.length > 0 ? takeover.owners : workspace.business.owners,
      ...(takeover.scheduleL !== undefined ? { scheduleLBeginning: takeover.scheduleL } : {}),
      ...(takeover.scheduleM2 !== undefined ? { scheduleM2: takeover.scheduleM2 } : {}),
    },
    assets: takeover.assets.length > 0 ? takeover.assets : workspace.assets,
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'takeover', action: 'prior-year', detail: `Entered ${String(takeover.sourceYear)} takeover balances.` }],
  };
}
