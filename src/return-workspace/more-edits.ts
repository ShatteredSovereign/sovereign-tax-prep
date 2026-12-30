/**
 * Additional working-return edits: owners, Schedule L, 6781, 8582, staking, RSUs, opening lots.
 */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { checkReward } from '../activity/wallet-review.ts';
import { BALANCE_SHEET } from '../federal/schedule-l-lines.ts';
import { computeScheduleLColumn } from '../federal/schedule-l.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { saveOwner, type OwnerDollarInput } from './owner-fields.ts';
import type { ScheduleLColumnInput } from '../federal/business-types.ts';
import { readFlag, readText } from './edits.ts';
import type { ReturnWorkspace, WorkspaceLot, WorkspaceStakingReward } from './types.ts';

function stamp(workspace: ReturnWorkspace, detail: string): ReturnWorkspace {
  return {
    ...workspace,
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail }],
  };
}

/** Save a new or edited shareholder or partner. */
export function addOwner(workspace: ReturnWorkspace, input: OwnerDollarInput): ReturnWorkspace {
  return stamp(saveOwner(workspace, input), 'owner');
}

/** Beginning or ending Schedule L amounts entered in dollars. */
export type ScheduleLDollarInput = Readonly<Record<string, unknown>>;

/** Accept the older combined equity input only when a separate capital amount is absent. */
function scheduleLFromDollars(input: ScheduleLDollarInput, partnership: boolean): ScheduleLColumnInput {
  const values: Partial<Record<keyof ScheduleLColumnInput, number>> = {};
  for (const [corporate, partner, key, name] of BALANCE_SHEET) {
    const line = partnership ? partner : corporate;
    if (!line) continue;
    const value = name === 'partnersCapital' ? input[name] ?? input['retainedEarnings'] : input[name];
    values[key] = parseDollarAmountToCents(value, `Schedule L line ${line}`);
  }
  const totals = computeScheduleLColumn(values, 'Schedule L');
  return {
    ...values,
    totalAssetsCents: totals.totalAssetsCents,
    totalLiabilitiesAndEquityCents: totals.totalLiabilitiesAndEquityCents,
  };
}

/** Save beginning or ending Schedule L from dollar fields. */
export function saveScheduleL(workspace: ReturnWorkspace, column: 'beginning' | 'ending', input: ScheduleLDollarInput): ReturnWorkspace {
  const columnInput = scheduleLFromDollars(input, workspace.form === '1065');
  const business = column === 'beginning'
    ? { ...workspace.business, scheduleLBeginning: columnInput }
    : { ...workspace.business, scheduleLEnding: columnInput };
  return stamp({ ...workspace, business }, `Schedule L ${column}`);
}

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

function passiveAmounts(workspace: ReturnWorkspace, input: SupportDollarInput) {
  if (input.suspendedPal === undefined && input.magi === undefined) return {};
  const priorYearSuspendedLossCents = input.suspendedPal === undefined || input.suspendedPal === ''
    ? workspace.individual.passiveActivityLossCarryforwardCents : parseDollarAmountToCents(input.suspendedPal, 'suspended PAL');
  const magiCents = input.magi === undefined || input.magi === '' ? undefined : parseDollarAmountToCents(input.magi, 'MAGI');
  return { passiveActivityLossCarryforwardCents: priorYearSuspendedLossCents, form8582: { priorYearSuspendedLossCents, magiCents } };
}

/** Save Form 6781, Form 8582, and Schedule M-2 beginning balances. */
export function saveSupportAmounts(workspace: ReturnWorkspace, input: SupportDollarInput): ReturnWorkspace {
  const individual = {
    ...workspace.individual,
    form6781: input.section1256 === undefined ? workspace.individual.form6781 : { section1256GainLossCents: parseDollarAmountToCents(input.section1256, 'Section 1256') },
    ...passiveAmounts(workspace, input),
    otherIncomeCents: input.otherIncome === undefined ? workspace.individual.otherIncomeCents : parseDollarAmountToCents(input.otherIncome, 'other income'),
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
  readonly section1256?: unknown;
  readonly filing4952?: unknown;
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

function stakingReward(workspace: ReturnWorkspace, input: InvestmentIncomeInput): WorkspaceStakingReward | undefined {
  if (input.stakingFmv === undefined || input.stakingFmv === '') return undefined;
  const quantity = sanitizeText(readText(input.stakingQty));
  if (input.stakingQty !== undefined && !quantity) fail('INVALID_INPUT', 'Enter the staking reward quantity.');
  const reward = {
    rewardId: `stake-${String(workspace.taxYear)}-${String(workspace.individual.stakingRewards.length + 1)}`,
    date: sanitizeText(readText(input.stakingDate, String(workspace.taxYear))),
    symbol: sanitizeText(readText(input.stakingSymbol)),
    quantity,
    fmvCents: parseDollarAmountToCents(input.stakingFmv, 'staking FMV'),
    accountId: sanitizeText(readText(input.stakingAccount, 'crypto')),
  };
  checkReward(workspace, reward);
  return reward;
}

function rsuRows(workspace: ReturnWorkspace, input: InvestmentIncomeInput): ReturnWorkspace['individual']['rsuVests'] {
  if (input.rsuFmv === undefined || input.rsuFmv === '') return workspace.individual.rsuVests;
  return [...workspace.individual.rsuVests, {
    vestId: `rsu-${String(workspace.individual.rsuVests.length + 1)}`,
    symbol: sanitizeText(readText(input.rsuSymbol)),
    vestDate: sanitizeText(readText(input.rsuDate, `${String(workspace.taxYear)}-01-01`)),
    shares: sanitizeText(readText(input.rsuShares, '0')),
    fmvPerShareCents: parseDollarAmountToCents(input.rsuFmv, 'RSU FMV'),
    wagesIncludedInW2: input.rsuInW2 !== false,
  }];
}

function incomeLots(workspace: ReturnWorkspace, reward: WorkspaceStakingReward | undefined): ReturnWorkspace['lots'] {
  if (!reward?.quantity) return workspace.lots;
  return [...workspace.lots, {
    digitalAsset: true,
    lotId: 'stake-lot-' + reward.rewardId,
    accountId: reward.accountId,
    symbol: reward.symbol,
    quantity: reward.quantity,
    dateAcquired: reward.date,
    costCents: reward.fmvCents,
    ira: false,
  }];
}

/** Add staking income and an RSU vest. */
export function addInvestmentIncome(workspace: ReturnWorkspace, input: InvestmentIncomeInput): ReturnWorkspace {
  const reward = stakingReward(workspace, input);
  const prior = workspace.individual.stakingRewards;
  return stamp({
    ...workspace,
    lots: incomeLots(workspace, reward),
    individual: {
      ...workspace.individual,
      form6781: input.section1256 === undefined ? workspace.individual.form6781 : {
        section1256GainLossCents: parseDollarAmountToCents(input.section1256, 'Section 1256'),
      },
      filing4952: input.filing4952 === undefined ? workspace.individual.filing4952 : input.filing4952 === true,
      stakingRewards: reward ? [...prior, reward] : prior,
      rsuVests: rsuRows(workspace, input),
    },
  }, 'investment income');
}
