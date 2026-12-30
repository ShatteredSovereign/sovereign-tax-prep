/**
 * Additional working-return edits: owners, Schedule L, 6781, 8582, staking, RSUs, opening lots.
 */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { OwnerShareInput, ScheduleLColumnInput } from '../federal/business-types.ts';
import { readFlag, readText } from './read.ts';
import type { ReturnWorkspace, WorkspaceLot } from './types.ts';

function stamp(workspace: ReturnWorkspace, detail: string): ReturnWorkspace {
  return {
    ...workspace,
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail }],
  };
}

function ownershipBps(raw: unknown): number {
  const pct = Number(raw);
  if (!Number.isFinite(pct) || pct < 0) return 0;
  return Math.round(pct * 100);
}

/** Add a shareholder or partner. */
export function addOwner(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace {
  const owner: OwnerShareInput = {
    name: sanitizeText(readText(input['name'], 'Owner')),
    tin: sanitizeText(readText(input['tin'])),
    ownershipBps: ownershipBps(input['ownershipPercent']),
    beginningStockBasisCents: parseDollarAmountToCents(input['stockBasis'], 'stock basis'),
    beginningDebtBasisCents: parseDollarAmountToCents(input['debtBasis'], 'debt basis'),
    beginningOutsideBasisCents: parseDollarAmountToCents(input['outsideBasis'], 'outside basis'),
    capitalContributionsCents: parseDollarAmountToCents(input['contributions'], 'contributions'),
    distributionsCents: parseDollarAmountToCents(input['distributions'], 'distributions'),
    guaranteedPaymentsCents: parseDollarAmountToCents(input['guaranteedPayments'], 'guaranteed payments'),
    shareholderLoanAdvancesCents: parseDollarAmountToCents(input['loanAdvances'], 'loan advances'),
    shareholderLoanRepaymentsCents: parseDollarAmountToCents(input['loanRepayments'], 'loan repayments'),
    recourseLiabilitiesShareCents: parseDollarAmountToCents(input['recourse'], 'recourse liabilities'),
    nonrecourseLiabilitiesShareCents: parseDollarAmountToCents(input['nonrecourse'], 'nonrecourse liabilities'),
    qualifiedNonrecourseLiabilitiesShareCents: parseDollarAmountToCents(input['qualifiedNonrecourse'], 'qualified nonrecourse'),
    priorYearSuspendedLossCents: parseDollarAmountToCents(input['suspendedLoss'], 'suspended loss'),
  };
  return stamp({ ...workspace, business: { ...workspace.business, owners: [...workspace.business.owners, owner] } }, 'owner');
}

function scheduleLFromDollars(input: Record<string, unknown>): ScheduleLColumnInput {
  return {
    cashCents: parseDollarAmountToCents(input['cash'], 'cash'),
    otherCurrentAssetsCents: parseDollarAmountToCents(input['otherCurrentAssets'], 'other current assets'),
    loansToOwnersCents: parseDollarAmountToCents(input['loansToOwners'], 'loans to owners'),
    buildingsAndDepreciableAssetsCents: parseDollarAmountToCents(input['buildings'], 'buildings'),
    accumulatedDepreciationCents: parseDollarAmountToCents(input['accumDep'], 'accumulated depreciation'),
    landCents: parseDollarAmountToCents(input['land'], 'land'),
    otherAssetsCents: parseDollarAmountToCents(input['otherAssets'], 'other assets'),
    accountsPayableCents: parseDollarAmountToCents(input['accountsPayable'], 'accounts payable'),
    otherCurrentLiabilitiesCents: parseDollarAmountToCents(input['otherCurrentLiabilities'], 'other current liabilities'),
    loansFromOwnersCents: parseDollarAmountToCents(input['loansFromOwners'], 'loans from owners'),
    mortgagesNotesBondsCents: parseDollarAmountToCents(input['mortgages'], 'mortgages'),
    capitalStockCents: parseDollarAmountToCents(input['capitalStock'], 'capital stock'),
    additionalPaidInCapitalCents: parseDollarAmountToCents(input['apic'], 'APIC'),
    retainedEarningsCents: parseDollarAmountToCents(input['retainedEarnings'], 'retained earnings'),
    partnersCapitalCents: parseDollarAmountToCents(input['partnersCapital'], 'partners capital'),
  };
}

/** Save beginning or ending Schedule L from dollar fields. */
export function saveScheduleL(workspace: ReturnWorkspace, column: 'beginning' | 'ending', input: Record<string, unknown>): ReturnWorkspace {
  const parsed = scheduleLFromDollars(input);
  const columnInput = workspace.form === '1065' && (parsed.partnersCapitalCents ?? 0) === 0
    ? { ...parsed, partnersCapitalCents: parsed.retainedEarningsCents, retainedEarningsCents: 0 }
    : parsed;
  const business = column === 'beginning'
    ? { ...workspace.business, scheduleLBeginning: columnInput }
    : { ...workspace.business, scheduleLEnding: columnInput };
  return stamp({ ...workspace, business }, `Schedule L ${column}`);
}

/** Save Form 6781, Form 8582, and Schedule M-2 beginning balances. */
export function saveSupportAmounts(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace {
  const individual = {
    ...workspace.individual,
    form6781: { section1256GainLossCents: parseDollarAmountToCents(input['section1256'], 'Section 1256') },
    form8582: {
      priorYearSuspendedLossCents: parseDollarAmountToCents(input['suspendedPal'], 'suspended PAL'),
      magiCents: parseDollarAmountToCents(input['magi'], 'MAGI'),
    },
    otherIncomeCents: parseDollarAmountToCents(input['otherIncome'], 'other income'),
  };
  const business = {
    ...workspace.business,
    scheduleM2: {
      beginningAaaCents: parseDollarAmountToCents(input['beginningAaa'], 'beginning AAA'),
      accumulatedEarningsAndProfitsCents: parseDollarAmountToCents(input['aep'], 'AE&P'),
    },
    distributionsCents: parseDollarAmountToCents(input['distributions'], 'distributions'),
    nondeductibleExpensesCents: parseDollarAmountToCents(input['nondeductible'], 'nondeductible'),
  };
  return stamp({ ...workspace, individual, business }, 'support amounts');
}

/** Add an opening tax lot. */
export function addOpeningLot(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace {
  const lot: WorkspaceLot = {
    lotId: `lot-${String(workspace.lots.length + 1)}`,
    accountId: sanitizeText(readText(input['accountId'], 'taxable')),
    symbol: sanitizeText(readText(input['symbol'])),
    quantity: sanitizeText(readText(input['quantity'], '0')),
    dateAcquired: sanitizeText(readText(input['dateAcquired'], `${String(workspace.taxYear)}-01-01`)),
    costCents: parseDollarAmountToCents(input['cost'], 'lot cost'),
    ira: readFlag(input['ira']),
  };
  return stamp({ ...workspace, lots: [...workspace.lots, lot] }, 'opening lot');
}

function stakingRows(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace['individual']['stakingRewards'] {
  if (input['stakingFmv'] === undefined) return workspace.individual.stakingRewards;
  return [...workspace.individual.stakingRewards, {
    rewardId: `stake-${String(workspace.individual.stakingRewards.length + 1)}`,
    date: sanitizeText(readText(input['stakingDate'], `${String(workspace.taxYear)}-12-31`)),
    symbol: sanitizeText(readText(input['stakingSymbol'], 'TOKEN')),
    quantity: sanitizeText(readText(input['stakingQty'], '0')),
    fmvCents: parseDollarAmountToCents(input['stakingFmv'], 'staking FMV'),
    accountId: sanitizeText(readText(input['stakingAccount'], 'crypto')),
  }];
}

function rsuRows(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace['individual']['rsuVests'] {
  if (input['rsuFmv'] === undefined) return workspace.individual.rsuVests;
  return [...workspace.individual.rsuVests, {
    vestId: `rsu-${String(workspace.individual.rsuVests.length + 1)}`,
    symbol: sanitizeText(readText(input['rsuSymbol'])),
    vestDate: sanitizeText(readText(input['rsuDate'], `${String(workspace.taxYear)}-01-01`)),
    shares: sanitizeText(readText(input['rsuShares'], '0')),
    fmvPerShareCents: parseDollarAmountToCents(input['rsuFmv'], 'RSU FMV'),
    wagesIncludedInW2: input['rsuInW2'] !== false,
  }];
}

/** Add staking income and an RSU vest. */
export function addInvestmentIncome(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace {
  return stamp({
    ...workspace,
    individual: {
      ...workspace.individual,
      stakingRewards: stakingRows(workspace, input),
      rsuVests: rsuRows(workspace, input),
    },
  }, 'investment income');
}
