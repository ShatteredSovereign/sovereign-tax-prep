/**
 * Additional working-return edits: owners, Schedule L, 6781, 8582, staking, RSUs, opening lots.
 */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { OwnerShareInput, ScheduleLColumnInput } from '../federal/business-types.ts';
import { readFlag, readText } from './edits.ts';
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

/** Dollar and identity fields for a shareholder or partner. */
export interface OwnerDollarInput {
  readonly name?: unknown;
  readonly tin?: unknown;
  readonly ownershipPercent?: unknown;
  readonly stockBasis?: unknown;
  readonly debtBasis?: unknown;
  readonly outsideBasis?: unknown;
  readonly contributions?: unknown;
  readonly distributions?: unknown;
  readonly guaranteedPayments?: unknown;
  readonly loanAdvances?: unknown;
  readonly loanRepayments?: unknown;
  readonly recourse?: unknown;
  readonly nonrecourse?: unknown;
  readonly qualifiedNonrecourse?: unknown;
  readonly suspendedLoss?: unknown;
}

/** Add a shareholder or partner. */
export function addOwner(workspace: ReturnWorkspace, input: OwnerDollarInput): ReturnWorkspace {
  const owner: OwnerShareInput = {
    name: sanitizeText(readText(input.name, 'Owner')),
    tin: sanitizeText(readText(input.tin)),
    ownershipBps: ownershipBps(input.ownershipPercent),
    beginningStockBasisCents: parseDollarAmountToCents(input.stockBasis, 'stock basis'),
    beginningDebtBasisCents: parseDollarAmountToCents(input.debtBasis, 'debt basis'),
    beginningOutsideBasisCents: parseDollarAmountToCents(input.outsideBasis, 'outside basis'),
    capitalContributionsCents: parseDollarAmountToCents(input.contributions, 'contributions'),
    distributionsCents: parseDollarAmountToCents(input.distributions, 'distributions'),
    guaranteedPaymentsCents: parseDollarAmountToCents(input.guaranteedPayments, 'guaranteed payments'),
    shareholderLoanAdvancesCents: parseDollarAmountToCents(input.loanAdvances, 'loan advances'),
    shareholderLoanRepaymentsCents: parseDollarAmountToCents(input.loanRepayments, 'loan repayments'),
    recourseLiabilitiesShareCents: parseDollarAmountToCents(input.recourse, 'recourse liabilities'),
    nonrecourseLiabilitiesShareCents: parseDollarAmountToCents(input.nonrecourse, 'nonrecourse liabilities'),
    qualifiedNonrecourseLiabilitiesShareCents: parseDollarAmountToCents(input.qualifiedNonrecourse, 'qualified nonrecourse'),
    priorYearSuspendedLossCents: parseDollarAmountToCents(input.suspendedLoss, 'suspended loss'),
  };
  return stamp({ ...workspace, business: { ...workspace.business, owners: [...workspace.business.owners, owner] } }, 'owner');
}

/** Beginning or ending Schedule L amounts entered in dollars. */
export interface ScheduleLDollarInput {
  readonly cash?: unknown;
  readonly receivables?: unknown;
  readonly inventories?: unknown;
  readonly otherCurrentAssets?: unknown;
  readonly otherLiabilities?: unknown;
  readonly loansToOwners?: unknown;
  readonly buildings?: unknown;
  readonly accumDep?: unknown;
  readonly land?: unknown;
  readonly otherAssets?: unknown;
  readonly accountsPayable?: unknown;
  readonly otherCurrentLiabilities?: unknown;
  readonly loansFromOwners?: unknown;
  readonly mortgages?: unknown;
  readonly capitalStock?: unknown;
  readonly apic?: unknown;
  readonly retainedEarnings?: unknown;
  readonly partnersCapital?: unknown;
}

function scheduleLFromDollars(input: ScheduleLDollarInput): ScheduleLColumnInput {
  return {
    cashCents: parseDollarAmountToCents(input.cash, 'cash'),
    tradeNotesReceivableCents: parseDollarAmountToCents(input.receivables, 'receivables'),
    inventoriesCents: parseDollarAmountToCents(input.inventories, 'inventories'),
    otherCurrentAssetsCents: parseDollarAmountToCents(input.otherCurrentAssets, 'other current assets'),
    otherLiabilitiesCents: parseDollarAmountToCents(input.otherLiabilities, 'other liabilities'),
    loansToOwnersCents: parseDollarAmountToCents(input.loansToOwners, 'loans to owners'),
    buildingsAndDepreciableAssetsCents: parseDollarAmountToCents(input.buildings, 'buildings'),
    accumulatedDepreciationCents: parseDollarAmountToCents(input.accumDep, 'accumulated depreciation'),
    landCents: parseDollarAmountToCents(input.land, 'land'),
    otherAssetsCents: parseDollarAmountToCents(input.otherAssets, 'other assets'),
    accountsPayableCents: parseDollarAmountToCents(input.accountsPayable, 'accounts payable'),
    otherCurrentLiabilitiesCents: parseDollarAmountToCents(input.otherCurrentLiabilities, 'other current liabilities'),
    loansFromOwnersCents: parseDollarAmountToCents(input.loansFromOwners, 'loans from owners'),
    mortgagesNotesBondsCents: parseDollarAmountToCents(input.mortgages, 'mortgages'),
    capitalStockCents: parseDollarAmountToCents(input.capitalStock, 'capital stock'),
    additionalPaidInCapitalCents: parseDollarAmountToCents(input.apic, 'APIC'),
    retainedEarningsCents: parseDollarAmountToCents(input.retainedEarnings, 'retained earnings'),
    partnersCapitalCents: parseDollarAmountToCents(input.partnersCapital, 'partners capital'),
  };
}

function cents(value: number | undefined): number {
  return value ?? 0;
}

function withScheduleLTotals(col: ScheduleLColumnInput, partnership: boolean): ScheduleLColumnInput {
  const assets = cents(col.cashCents) + cents(col.tradeNotesReceivableCents) + cents(col.inventoriesCents)
    + cents(col.otherCurrentAssetsCents) + cents(col.loansToOwnersCents)
    + cents(col.buildingsAndDepreciableAssetsCents) - cents(col.accumulatedDepreciationCents)
    + cents(col.landCents) + cents(col.otherAssetsCents);
  const equity = partnership
    ? cents(col.partnersCapitalCents)
    : cents(col.capitalStockCents) + cents(col.additionalPaidInCapitalCents) + cents(col.retainedEarningsCents);
  const liabilities = cents(col.accountsPayableCents) + cents(col.otherCurrentLiabilitiesCents)
    + cents(col.loansFromOwnersCents) + cents(col.mortgagesNotesBondsCents) + cents(col.otherLiabilitiesCents);
  return { ...col, totalAssetsCents: assets, totalLiabilitiesAndEquityCents: liabilities + equity };
}

/** Save beginning or ending Schedule L from dollar fields. */
export function saveScheduleL(workspace: ReturnWorkspace, column: 'beginning' | 'ending', input: ScheduleLDollarInput): ReturnWorkspace {
  const parsed = scheduleLFromDollars(input);
  const mapped = workspace.form === '1065' && (parsed.partnersCapitalCents ?? 0) === 0
    ? { ...parsed, partnersCapitalCents: parsed.retainedEarningsCents, retainedEarningsCents: 0 }
    : parsed;
  const columnInput = withScheduleLTotals(mapped, workspace.form === '1065');
  const business = column === 'beginning'
    ? { ...workspace.business, scheduleLBeginning: columnInput }
    : { ...workspace.business, scheduleLEnding: columnInput };
  return stamp({ ...workspace, business }, `Schedule L ${column}`);
}

/** Save Form 6781, Form 8582, and Schedule M-2 beginning balances. */
/** Support amounts for Forms 6781 and 8582 and Schedule M-2. */
export interface SupportDollarInput {
  readonly section1256?: unknown;
  readonly suspendedPal?: unknown;
  readonly magi?: unknown;
  readonly otherIncome?: unknown;
  readonly beginningAaa?: unknown;
  readonly aep?: unknown;
  readonly distributions?: unknown;
  readonly nondeductible?: unknown;
}

/** Save Form 6781, Form 8582, and Schedule M-2 beginning balances. */
export function saveSupportAmounts(workspace: ReturnWorkspace, input: SupportDollarInput): ReturnWorkspace {
  const individual = {
    ...workspace.individual,
    form6781: { section1256GainLossCents: parseDollarAmountToCents(input.section1256, 'Section 1256') },
    form8582: {
      priorYearSuspendedLossCents: parseDollarAmountToCents(input.suspendedPal, 'suspended PAL'),
      magiCents: parseDollarAmountToCents(input.magi, 'MAGI'),
    },
    otherIncomeCents: parseDollarAmountToCents(input.otherIncome, 'other income'),
  };
  const business = {
    ...workspace.business,
    scheduleM2: {
      beginningAaaCents: parseDollarAmountToCents(input.beginningAaa, 'beginning AAA'),
      accumulatedEarningsAndProfitsCents: parseDollarAmountToCents(input.aep, 'AE&P'),
    },
    distributionsCents: parseDollarAmountToCents(input.distributions, 'distributions'),
    nondeductibleExpensesCents: parseDollarAmountToCents(input.nondeductible, 'nondeductible'),
  };
  return stamp({ ...workspace, individual, business }, 'support amounts');
}

/** Add an opening tax lot. */
/** Opening lot fields entered in dollars. */
export interface OpeningLotInput {
  readonly accountId?: unknown;
  readonly symbol?: unknown;
  readonly quantity?: unknown;
  readonly dateAcquired?: unknown;
  readonly cost?: unknown;
  readonly ira?: unknown;
}

/** Add an opening tax lot. */
export function addOpeningLot(workspace: ReturnWorkspace, input: OpeningLotInput): ReturnWorkspace {
  const lot: WorkspaceLot = {
    lotId: `lot-${String(workspace.lots.length + 1)}`,
    accountId: sanitizeText(readText(input.accountId, 'taxable')),
    symbol: sanitizeText(readText(input.symbol)),
    quantity: sanitizeText(readText(input.quantity, '0')),
    dateAcquired: sanitizeText(readText(input.dateAcquired, `${String(workspace.taxYear)}-01-01`)),
    costCents: parseDollarAmountToCents(input.cost, 'lot cost'),
    ira: readFlag(input.ira),
  };
  return stamp({ ...workspace, lots: [...workspace.lots, lot] }, 'opening lot');
}

/** Staking and RSU fields entered in dollars. */
export interface InvestmentIncomeInput {
  readonly stakingFmv?: unknown;
  readonly stakingDate?: unknown;
  readonly stakingSymbol?: unknown;
  readonly stakingQty?: unknown;
  readonly stakingAccount?: unknown;
  readonly rsuFmv?: unknown;
  readonly rsuSymbol?: unknown;
  readonly rsuDate?: unknown;
  readonly rsuShares?: unknown;
  readonly rsuInW2?: unknown;
  readonly accountId?: unknown;
}

function stakingRows(workspace: ReturnWorkspace, input: InvestmentIncomeInput): ReturnWorkspace['individual']['stakingRewards'] {
  if (input.stakingFmv === undefined) return workspace.individual.stakingRewards;
  return [...workspace.individual.stakingRewards, {
    rewardId: `stake-${String(workspace.individual.stakingRewards.length + 1)}`,
    date: sanitizeText(readText(input.stakingDate, `${String(workspace.taxYear)}-12-31`)),
    symbol: sanitizeText(readText(input.stakingSymbol, 'TOKEN')),
    quantity: sanitizeText(readText(input.stakingQty, '0')),
    fmvCents: parseDollarAmountToCents(input.stakingFmv, 'staking FMV'),
    accountId: sanitizeText(readText(input.stakingAccount, 'crypto')),
  }];
}

function rsuRows(workspace: ReturnWorkspace, input: InvestmentIncomeInput): ReturnWorkspace['individual']['rsuVests'] {
  if (input.rsuFmv === undefined) return workspace.individual.rsuVests;
  return [...workspace.individual.rsuVests, {
    vestId: `rsu-${String(workspace.individual.rsuVests.length + 1)}`,
    symbol: sanitizeText(readText(input.rsuSymbol)),
    vestDate: sanitizeText(readText(input.rsuDate, `${String(workspace.taxYear)}-01-01`)),
    shares: sanitizeText(readText(input.rsuShares, '0')),
    fmvPerShareCents: parseDollarAmountToCents(input.rsuFmv, 'RSU FMV'),
    wagesIncludedInW2: input.rsuInW2 !== false,
  }];
}

function incomeLots(workspace: ReturnWorkspace, input: InvestmentIncomeInput): ReturnWorkspace['lots'] {
  const lots = [...workspace.lots];
  if (input.stakingFmv !== undefined && readText(input.stakingSymbol) !== '') {
    lots.push({
      lotId: `stake-lot-${String(lots.length + 1)}`,
      accountId: sanitizeText(readText(input.stakingAccount, 'crypto')),
      symbol: sanitizeText(readText(input.stakingSymbol)),
      quantity: sanitizeText(readText(input.stakingQty, '0')),
      dateAcquired: sanitizeText(readText(input.stakingDate, `${String(workspace.taxYear)}-12-31`)),
      costCents: parseDollarAmountToCents(input.stakingFmv, 'staking FMV'),
      ira: false,
    });
  }
  return lots;
}

/** Add staking income and an RSU vest. */
export function addInvestmentIncome(workspace: ReturnWorkspace, input: InvestmentIncomeInput): ReturnWorkspace {
  return stamp({
    ...workspace,
    lots: incomeLots(workspace, input),
    individual: {
      ...workspace.individual,
      stakingRewards: stakingRows(workspace, input),
      rsuVests: rsuRows(workspace, input),
    },
  }, 'investment income');
}
