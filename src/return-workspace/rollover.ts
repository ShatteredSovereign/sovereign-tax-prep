/**
 * Roll a computed working return forward, and apply a prior-year takeover.
 */
import { fail } from '../core/errors.ts';
import { rollInvestments } from './roll-investments.ts';
import { rollCash } from './custodial-cash.ts';
import { businessOpening, rollDepreciableAssets } from './business-opening.ts';
import { openingBaseline } from './opening-baseline.ts';
import { computeReturnWorkspace } from './compute.ts';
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

function rolledRentals(ws: ReturnWorkspace, result: Form1040Result) {
  const active = new Map(result.form8582?.rentalCarryovers.map(row => [row.propertyAddress, row.activeLossCents]));
  return ws.individual.scheduleEProperties.map(p => {
    const priorActiveRentalLossCents = active.get(p.propertyAddress);
    return {
      propertyAddress: p.propertyAddress, rentsReceivedCents: 0, expensesCents: 0,
      passiveActivity: p.passiveActivity,
      // The prior year's participation supports origin only. Confirm this year before releasing the loss.
      activeParticipation: priorActiveRentalLossCents ? false : p.activeParticipation,
      priorActiveRentalLossCents,
    };
  });
}

function roll1040(workspace: ReturnWorkspace, result: Form1040Result): ReturnWorkspace {
  const next = emptyReturnWorkspace('1040', nextYear(workspace.taxYear));
  return {
    ...next,
    individual: {
      ...next.individual,
      filingStatus: workspace.individual.filingStatus,
      scheduleC: workspace.individual.scheduleC.map(({ businessName, principalBusinessCode }) => ({
        businessName, principalBusinessCode, grossReceiptsCents: 0, operatingExpensesCents: 0,
      })),
      scheduleEProperties: rolledRentals(workspace, result),
      forms1099B: workspace.individual.forms1099B.filter((lot) => lot.dateSold.startsWith(String(next.taxYear))),
      stakingRewards: workspace.individual.stakingRewards.filter((reward) => reward.date.startsWith(String(next.taxYear))),
      rsuVests: workspace.individual.rsuVests.filter((vest) => vest.vestDate.startsWith(String(next.taxYear))),
      taxpayer: workspace.individual.taxpayer,
      ...(workspace.individual.spouse !== undefined ? { spouse: workspace.individual.spouse } : {}),
      shortTermCapitalLossCarryforwardCents: result.salyCarryforwards.shortTermCapitalLossCents,
      longTermCapitalLossCarryforwardCents: result.salyCarryforwards.longTermCapitalLossCents,
      qbiLossCarryforwardCents: result.salyCarryforwards.qbiLossCents || undefined,
      passiveActivityLossCarryforwardCents: result.salyCarryforwards.passiveActivityLossCents,
      form8582: {
        priorYearSuspendedLossCents: result.salyCarryforwards.passiveActivityLossCents,
        priorK1LossCents: result.form8582?.k1CarryforwardCents || undefined,
      },
    },
    assets: rollDepreciableAssets(workspace),
    ...rollInvestments(workspace),
    accounts: rollCash(workspace),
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
  const k1 = result.k1s.find((row) => row.ownerTin === owner.tin && row.ownerName === owner.name);
  return {
    name: owner.name, tin: owner.tin, ownershipBps: owner.ownershipBps, generalPartner: owner.generalPartner,
    beginningTaxCapitalCents: k1?.taxCapital?.endingCents,
    ...carryShareholder(owner, stock),
    recourseLiabilitiesShareCents: owner.recourseLiabilitiesShareCents,
    nonrecourseLiabilitiesShareCents: owner.nonrecourseLiabilitiesShareCents,
    qualifiedNonrecourseLiabilitiesShareCents: owner.qualifiedNonrecourseLiabilitiesShareCents,
    priorYearSuspendedLossCents: firstDefined(stock?.suspendedLossCarryforwardCents, partner?.suspendedLossCarryforwardCents) ?? 0,
    priorNondeductibleCents: partner?.suspendedNondeductibleCents,
    beginningOutsideBasisCents: firstDefined(partner?.endingOutsideBasisCents, owner.beginningOutsideBasisCents),
    beginningRecourseLiabilitiesShareCents: owner.recourseLiabilitiesShareCents,
    beginningNonrecourseLiabilitiesShareCents: owner.nonrecourseLiabilitiesShareCents,
    beginningQualifiedNonrecourseLiabilitiesShareCents: owner.qualifiedNonrecourseLiabilitiesShareCents,
  };
}

function rollBusiness(workspace: ReturnWorkspace, result: BusinessReturnResult): ReturnWorkspace {
  if (workspace.business.owners.some(owner => owner.basisPending)) {
    fail('INVALID_INPUT', 'Complete the owner opening basis before rolling forward.');
  }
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
  if (workspace.form === '1040') {
    const next = roll1040(workspace, computed.result as Form1040Result);
    return { ...next, investmentOpening: openingBaseline(next) };
  }
  const next = rollBusiness(workspace, computed.result as BusinessReturnResult);
  return { ...next, businessOpening: businessOpening(next) };
}

function openingBalances(current: PriorYearTakeover['scheduleL'], edits: PriorYearTakeover['scheduleL']) {
  if (!edits) return current;
  // A saved Schedule L can include totals calculated from the previous detail.
  // Changing cash or capital invalidates those totals without changing the other lines.
  const balances = { ...current };
  if (edits.cashCents !== undefined) delete balances.totalAssetsCents;
  if (edits.retainedEarningsCents !== undefined || edits.partnersCapitalCents !== undefined) {
    delete balances.totalEquityCents;
    delete balances.totalLiabilitiesAndEquityCents;
  }
  return { ...balances, ...edits };
}

/** Apply prior-year takeover balances onto the current working return. */
export function applyPriorYearTakeover(workspace: ReturnWorkspace, takeover: PriorYearTakeover): ReturnWorkspace {
  if (takeover.sourceYear !== workspace.taxYear - 1) {
    fail('INVALID_INPUT', `Use the ${workspace.taxYear - 1} ending balances for a ${workspace.taxYear} return.`);
  }
  if (workspace.form === '1040') {
    return {
      ...workspace,
      takeover,
      individual: {
        ...workspace.individual,
        shortTermCapitalLossCarryforwardCents: takeover.shortTermCapitalLossCarryforwardCents,
        longTermCapitalLossCarryforwardCents: takeover.longTermCapitalLossCarryforwardCents,
        passiveActivityLossCarryforwardCents: takeover.passiveActivityLossCarryforwardCents,
        form8582: { ...workspace.individual.form8582, priorYearSuspendedLossCents: takeover.passiveActivityLossCarryforwardCents },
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
      scheduleLBeginning: openingBalances(workspace.business.scheduleLBeginning, takeover.scheduleL),
      ...(takeover.scheduleM2 ? { scheduleM2: { ...workspace.business.scheduleM2, ...takeover.scheduleM2 } } : {}),
    },
    assets: takeover.assets.length > 0 ? takeover.assets : workspace.assets,
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'takeover', action: 'prior-year', detail: `Entered ${String(takeover.sourceYear)} takeover balances.` }],
  };
}
