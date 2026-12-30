/**
 * Roll a computed working return forward, and apply a prior-year takeover.
 */
import { fail } from '../core/errors.ts';
import { walletReview } from '../activity/wallet-review.ts';
import { detectWashSales } from '../federal/wash-sales.ts';
import { mergedLots } from './map-input.ts';
import { computeReturnWorkspace } from './compute.ts';
import { rollDepreciableAssets } from './business-assets.ts';
import { emptyReturnWorkspace } from './empty.ts';
import type { PriorYearTakeover, ReturnWorkspace } from './types.ts';
import type { BusinessReturnResult } from '../federal/business-types.ts';
import type { Form1040Result } from '../federal/types.ts';

const YEAR_2024 = 2024;
const YEAR_2025 = 2025;
const YEAR_2026 = 2026;
const OPEN_ACCOUNT_DEBT_LIMIT_CENTS = 2_500_000;

function nextYear(year: number): ReturnWorkspace['taxYear'] {
  const next = year + 1;
  if (next !== YEAR_2025 && next !== YEAR_2026 && next !== YEAR_2024) {
    return YEAR_2026;
  }
  return next;
}

/** January purchases help identify washes, but are not December assets. */
function rollInvestments(workspace: ReturnWorkspace) {
  const yearEnd = String(workspace.taxYear) + '-12-31';
  const { forms1099B, openLots, remainingLots } = mergedLots(workspace);
  const washed = detectWashSales(forms1099B, openLots);
  const adjusted = remainingLots.map((lot, index) => {
    const row = washed.openLots[index];
    if (!row || row.lotId !== lot.lotId || row.description !== lot.symbol || row.quantity !== Math.abs(Number(lot.quantity))) {
      fail('INVALID_INPUT', 'Check unsold lots before rolling forward.');
    }
    return { lot, basis: row.costBasisCents };
  });
  const lots = adjusted.filter(({ lot }) => lot.dateAcquired <= yearEnd)
    .map(({ lot, basis }) => ({ ...lot, costCents: basis }));
  const replacementBasis = adjusted.filter(({ lot }) => lot.dateAcquired > yearEnd)
    .map(({ lot, basis }) => ({ txnId: lot.lotId, extraCents: basis - lot.costCents }))
    .filter((item) => item.extraCents > 0);
  const unresolved = new Set(walletReview(workspace).questions.filter((q) => q.kind === 'deposit').map((q) => q.txnId));
  const activity = workspace.activity.filter((row) => row.date > yearEnd || unresolved.has(row.txnId));
  const future = workspace.lots.filter((lot) => lot.dateAcquired > yearEnd);
  return { lots: [...lots, ...future], replacementBasis, activity };
}

function roll1040(workspace: ReturnWorkspace, result: Form1040Result): ReturnWorkspace {
  const next = emptyReturnWorkspace('1040', nextYear(workspace.taxYear));
  return {
    ...next,
    individual: {
      ...next.individual,
      filingStatus: workspace.individual.filingStatus,
      scheduleEProperties: workspace.individual.scheduleEProperties.map((p) => ({
        propertyAddress: p.propertyAddress, rentsReceivedCents: 0, expensesCents: 0,
        passiveActivity: p.passiveActivity, activeParticipation: p.activeParticipation,
      })),
      forms1099B: workspace.individual.forms1099B.filter((lot) => lot.dateSold.startsWith(String(next.taxYear))),
      stakingRewards: workspace.individual.stakingRewards.filter((reward) => reward.date.startsWith(String(next.taxYear))),
      rsuVests: workspace.individual.rsuVests.filter((vest) => vest.vestDate.startsWith(String(next.taxYear))),
      taxpayer: workspace.individual.taxpayer,
      ...(workspace.individual.spouse !== undefined ? { spouse: workspace.individual.spouse } : {}),
      shortTermCapitalLossCarryforwardCents: result.salyCarryforwards.shortTermCapitalLossCents,
      longTermCapitalLossCarryforwardCents: result.salyCarryforwards.longTermCapitalLossCents,
      passiveActivityLossCarryforwardCents: result.salyCarryforwards.passiveActivityLossCents,
      form8582: { priorYearSuspendedLossCents: result.salyCarryforwards.passiveActivityLossCents },
    },
    assets: rollDepreciableAssets(workspace),
    ...rollInvestments(workspace),
    accounts: workspace.accounts,
    audit: [{ at: new Date().toISOString(), actor: 'rollover', action: 'roll-forward', detail: `Rolled Form 1040 from ${String(workspace.taxYear)}.` }],
  };
}

function firstDefined(primary: number | undefined, fallback: number | undefined): number | undefined {
  return primary ?? fallback;
}

type Owner = ReturnWorkspace['business']['owners'][number];

function carryShareholder(owner: Owner, stock: BusinessReturnResult['form7203'][number] | undefined) {
  return {
    openAccountDebt: owner.openAccountDebt && (stock?.endingLoanBalanceCents ?? 0) <= OPEN_ACCOUNT_DEBT_LIMIT_CENTS,
    beginningLoanBalanceCents: stock?.endingLoanBalanceCents,
    suspendedLossesByLine: stock?.losses.slice(0, -1).map(row => row.carry),
    beginningStockBasisCents: firstDefined(stock?.endingStockBasisCents, owner.beginningStockBasisCents),
    beginningDebtBasisCents: firstDefined(stock?.endingDebtBasisCents, owner.beginningDebtBasisCents),
  };
}

function rollOwner(owner: Owner, result: BusinessReturnResult): Owner {
  const stock = result.form7203.find((row) => row.ownerTin === owner.tin && row.ownerName === owner.name);
  const partner = result.partnerBasis.find((row) => row.ownerTin === owner.tin && row.ownerName === owner.name);
  return {
    name: owner.name, tin: owner.tin, ownershipBps: owner.ownershipBps, generalPartner: owner.generalPartner,
    ...carryShareholder(owner, stock),
    recourseLiabilitiesShareCents: owner.recourseLiabilitiesShareCents,
    nonrecourseLiabilitiesShareCents: owner.nonrecourseLiabilitiesShareCents,
    qualifiedNonrecourseLiabilitiesShareCents: owner.qualifiedNonrecourseLiabilitiesShareCents,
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
      ...next.business,
      entityName: workspace.business.entityName,
      ein: workspace.business.ein,
      owners,
      scheduleLBeginning: workspace.business.scheduleLEnding,
      scheduleLEnding: undefined,
      scheduleM2: result.scheduleM2 === null ? workspace.business.scheduleM2 : {
        beginningAaaCents: result.scheduleM2.endingAaaCents,
        beginningOaaCents: result.scheduleM2.endingOaaCents,
        beginningPtiCents: result.scheduleM2.endingPtiCents,
        accumulatedEarningsAndProfitsCents: result.scheduleM2.accumulatedEarningsAndProfitsCents - result.scheduleM2.dividendDistributionsCents,
      },
    },
    assets: rollDepreciableAssets(workspace),
    audit: [{ at: new Date().toISOString(), actor: 'rollover', action: 'roll-forward', detail: `Rolled Form ${workspace.form} from ${String(workspace.taxYear)}.` }],
  };
}

/** Compute the current year, then open the next year with carried balances. */
export function rollForwardWorkspace(workspace: ReturnWorkspace): ReturnWorkspace {
  if (workspace.taxYear >= YEAR_2026) fail('INVALID_INPUT', 'The next tax year is not available yet.');
  const computed = computeReturnWorkspace(workspace);
  if (!computed.result) fail('INVALID_INPUT', 'Resolve the incomplete return before rolling forward.');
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
