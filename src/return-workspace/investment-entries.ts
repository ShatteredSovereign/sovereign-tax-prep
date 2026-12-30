/** Validate brokerage workpapers and update the chosen entry without changing its identity. */
import { checkReward } from '../activity/wallet-review.ts';
import { quantityText, units } from '../activity/lot-units.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { isCalendarDate } from '../core/identity.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { section1256Totals } from '../federal/form-6781.ts';
import type { Form6781Input } from '../federal/types.ts';
import { readText } from './edits.ts';
import type { ReturnWorkspace, WorkspaceActivity, WorkspaceLot, WorkspaceRsuVest, WorkspaceStakingReward } from './types.ts';

/** Dollar workpapers. A blank entry selector adds a new event. */
export interface InvestmentIncomeInput {
  readonly section1256?: unknown;
  readonly filing4952?: unknown;
  readonly stakingRewardId?: unknown;
  readonly stakingFmv?: unknown;
  readonly stakingDate?: unknown;
  readonly stakingSymbol?: unknown;
  readonly stakingQty?: unknown;
  readonly stakingAccount?: unknown;
  readonly rsuVestId?: unknown;
  readonly rsuFmv?: unknown;
  readonly rsuSymbol?: unknown;
  readonly rsuDate?: unknown;
  readonly rsuGrossShares?: unknown;
  readonly rsuShares?: unknown;
  readonly rsuInW2?: unknown;
  readonly accountId?: unknown;
}

function field(value: unknown): string {
  return sanitizeText(readText(value));
}

function contractAmount(value: unknown): number {
  const text = typeof value === 'number' ? String(value) : field(value);
  if (!/\d/.test(text)) fail('INVALID_INPUT', 'Enter a signed Section 1256 amount, including 0 for a zero amount.');
  return parseDollarAmountToCents(text, 'Section 1256');
}

function contractEntry(row: unknown) {
  if (!row || typeof row !== 'object' || !('description' in row) || !('gainLoss' in row)) {
    fail('INVALID_INPUT', 'Enter the Form 6781 account or transaction and its gain or loss.');
  }
  return { description: field(row.description), gainLossCents: contractAmount(row.gainLoss) };
}

function brokerAdjustment(raw: object): Form6781Input['adjustment'] {
  const value = 'adjustment' in raw ? raw.adjustment : undefined;
  const explanation = 'explanation' in raw ? field(raw.explanation) : '';
  if (!explanation && (value === undefined || value === '')) return undefined;
  return { amountCents: contractAmount(value), explanation };
}

function distinctContracts(entries: readonly unknown[]) {
  const seen = new Set<string>();
  return entries.map(entry => {
    const row = contractEntry(entry);
    const key = JSON.stringify([row.description.toUpperCase(), row.gainLossCents]);
    if (seen.has(key)) fail('INVALID_INPUT', 'Duplicate Section 1256 entry. Identify separate transactions with distinct labels.');
    seen.add(key);
    return row;
  });
}

function contractDetail(raw: object): Form6781Input {
  const mixed = Object.keys(raw).some(key => !['accounts', 'adjustment', 'explanation'].includes(key));
  if (mixed || !('accounts' in raw) || !Array.isArray(raw.accounts)) {
    fail('INVALID_INPUT', 'Enter either a combined Section 1256 net or account details.');
  }
  const accounts = distinctContracts(raw.accounts);
  const adjustment = brokerAdjustment(raw);
  const section1256GainLossCents = section1256Totals(accounts, adjustment).line7;
  return { accounts, section1256GainLossCents, ...(adjustment ? { adjustment } : {}) };
}

/** A single signed net or a replacement list of sources. Repeated saves never append amounts. */
export function contractInput(raw: unknown, current?: Form6781Input): Form6781Input | undefined {
  if (raw === undefined) return current;
  if (raw === '') return undefined;
  if (raw && typeof raw === 'object') return contractDetail(raw);
  return { section1256GainLossCents: contractAmount(raw) };
}

function supplied(values: readonly unknown[]): boolean {
  return values.some((value) => value !== undefined && value !== '');
}

function selectedId(id: unknown, ids: readonly string[], prefix: string): string {
  if (id !== undefined && typeof id !== 'string') fail('INVALID_INPUT', 'Choose a saved entry to edit.');
  if (id) {
    if (ids.filter((saved) => saved === id).length !== 1) fail('INVALID_INPUT', 'Select the saved entry again.');
    return id;
  }
  const used = new Set(ids);
  let n = ids.length + 1;
  while (used.has(prefix + String(n))) n += 1;
  return prefix + String(n);
}

function shares(raw: string, kind = 'net'): bigint {
  if (!/^\d{1,16}(?:\.\d{1,8})?$/.test(raw) || !/[1-9]/.test(raw)) {
    fail('INVALID_INPUT', `Enter positive ${kind} RSU shares with up to eight decimal places.`);
  }
  return units(raw);
}

function validateDelivery(vest: WorkspaceRsuVest): void {
  if (!vest.symbol) fail('INVALID_INPUT', 'Enter the RSU symbol.');
  const net = shares(vest.shares);
  if (vest.grossShares && shares(vest.grossShares, 'gross') < net) {
    fail('INVALID_INPUT', 'Net shares delivered cannot exceed gross shares vested.');
  }
}

function validateVest(vest: WorkspaceRsuVest, year: number): void {
  if (!isCalendarDate(vest.vestDate) || !vest.vestDate.startsWith(String(year))) {
    fail('INVALID_INPUT', 'Enter an RSU vest date in the current tax year.');
  }
  validateDelivery(vest);
}

function legacyNote(input: InvestmentIncomeInput): boolean {
  return input.rsuDate === undefined && input.rsuVestId === undefined
    && input.rsuGrossShares === undefined && input.accountId === undefined;
}

function readVest(input: InvestmentIncomeInput, workspace: ReturnWorkspace): WorkspaceRsuVest {
  const prior = workspace.individual.rsuVests;
  const vestId = selectedId(input.rsuVestId, prior.map((row) => row.vestId), 'rsu-' + String(workspace.taxYear) + '-');
  const vest = {
    vestId, symbol: field(input.rsuSymbol).toUpperCase(), vestDate: field(input.rsuDate),
    shares: field(input.rsuShares), grossShares: field(input.rsuGrossShares),
    accountId: field(input.accountId), wagesIncludedInW2: input.rsuInW2 !== false,
    fmvPerShareCents: parseDollarAmountToCents(input.rsuFmv, 'RSU FMV'),
  };
  if (vest.fmvPerShareCents <= 0) fail('INVALID_INPUT', 'Enter a positive RSU fair market value per share.');
  // An older caller can supply an undated note. Never invent a date for matching it to a deposit.
  if (legacyNote(input)) {
    if (workspace.form === '1040') validateDelivery(vest);
    return vest;
  }
  validateVest(vest, workspace.taxYear);
  if (input.accountId !== undefined && !vest.accountId) fail('INVALID_INPUT', 'Enter the RSU brokerage account.');
  return vest;
}

function eventKey(symbol: string, date: string): string {
  return JSON.stringify([symbol.trim().toUpperCase(), date]);
}

type Deliveries = Map<string, Map<string, bigint>>;

/** A broker may split one delivery over several rows in the receiving account. */
function deliveries(activity: readonly WorkspaceActivity[]): Deliveries {
  const byEvent: Deliveries = new Map();
  for (const row of activity) {
    if (!row.action.includes('RSU')) continue;
    const key = eventKey(row.symbol, row.date);
    const accounts = byEvent.get(key) ?? new Map<string, bigint>();
    accounts.set(row.accountId, (accounts.get(row.accountId) ?? 0n) + shares(row.quantity));
    byEvent.set(key, accounts);
  }
  return byEvent;
}

function deliveryAccount(vest: WorkspaceRsuVest, accounts: ReadonlyMap<string, bigint>): string {
  const account = vest.accountId || (accounts.size === 1 ? accounts.keys().next().value : undefined);
  if (!account || !accounts.has(account)) {
    fail('INVALID_INPUT', `Check the imported brokerage account for ${vest.symbol} on ${vest.vestDate}.`);
  }
  const expected = accounts.get(account);
  if (expected !== undefined && shares(vest.shares) !== expected) {
    fail('INVALID_INPUT', `Enter ${quantityText(expected)} net shares delivered for ${vest.symbol} on ${vest.vestDate} to match the imported deposit.`);
  }
  return account;
}

function sameDelivery(a: WorkspaceRsuVest, b: WorkspaceRsuVest): boolean {
  if (a.vestId === b.vestId || a.vestDate !== b.vestDate) return false;
  if (a.symbol.trim().toUpperCase() !== b.symbol) return false;
  return !a.accountId || !b.accountId || a.accountId === b.accountId;
}

function vestRows(workspace: ReturnWorkspace, input: InvestmentIncomeInput): readonly WorkspaceRsuVest[] {
  const prior = workspace.individual.rsuVests;
  if (!supplied([input.rsuVestId, input.rsuSymbol, input.rsuDate, input.rsuFmv, input.rsuShares, input.rsuGrossShares])) return prior;
  const vest = readVest(input, workspace);
  const key = eventKey(vest.symbol, vest.vestDate);
  const accounts = deliveries(workspace.activity).get(key);
  const accountId = accounts ? deliveryAccount(vest, accounts) : vest.accountId;
  const saved = { ...vest, accountId };
  if (prior.some((v) => sameDelivery(v, saved))) {
    fail('INVALID_INPUT', 'This vest is already saved. Select it to edit the delivery.');
  }
  return input.rsuVestId ? prior.map((r) => r.vestId === vest.vestId ? saved : r) : [...prior, saved];
}

function vestPrices(vests: readonly WorkspaceRsuVest[], imported: Deliveries): Map<string, number> {
  const prices = new Map<string, number>();
  for (const vest of vests) {
    const key = eventKey(vest.symbol, vest.vestDate);
    const accounts = imported.get(key);
    if (!accounts) continue;
    const id = JSON.stringify([key, deliveryAccount(vest, accounts)]);
    if (prices.has(id)) fail('INVALID_INPUT', 'Multiple saved vests match the same RSU delivery. Review the vest entries.');
    prices.set(id, vest.fmvPerShareCents);
  }
  return prices;
}

/** Recheck deposits on every calculation, including files imported after a vest was saved. */
export function rsuBasis(workspace: ReturnWorkspace, activity: readonly WorkspaceActivity[]): ReadonlyMap<string, number> {
  const prices = vestPrices(workspace.individual.rsuVests, deliveries(activity));
  const basis = new Map<string, number>();
  for (const row of activity) {
    if (!row.action.includes('RSU')) continue;
    const price = prices.get(JSON.stringify([eventKey(row.symbol, row.date), row.accountId]));
    if (price !== undefined) basis.set(row.txnId, price);
  }
  return basis;
}

function readReward(workspace: ReturnWorkspace, input: InvestmentIncomeInput): WorkspaceStakingReward {
  const prior = workspace.individual.stakingRewards;
  const prefix = 'stake-' + String(workspace.taxYear) + '-';
  const rewardId = selectedId(input.stakingRewardId, prior.map((row) => row.rewardId), prefix);
  const quantity = field(input.stakingQty);
  if (!quantity && (input.stakingQty !== undefined || input.stakingRewardId !== undefined)) {
    fail('INVALID_INPUT', 'Enter the staking reward quantity.');
  }
  return {
    rewardId, quantity,
    date: sanitizeText(readText(input.stakingDate, String(workspace.taxYear))),
    symbol: field(input.stakingSymbol).toUpperCase(),
    fmvCents: parseDollarAmountToCents(input.stakingFmv, 'staking FMV'),
    accountId: sanitizeText(readText(input.stakingAccount, 'crypto')),
  };
}

function sameCredit(a: WorkspaceStakingReward, b: WorkspaceStakingReward | WorkspaceActivity): boolean {
  return a.date === b.date && a.accountId === b.accountId && a.symbol.toUpperCase() === b.symbol.toUpperCase()
    && units(a.quantity) === units(b.quantity);
}

// Detaching a valued manual lot from its imported credit would add both amounts to income.
function guardLinkedCredit(workspace: ReturnWorkspace, reward: WorkspaceStakingReward): void {
  const prior = workspace.individual.stakingRewards.find((r) => r.rewardId === reward.rewardId);
  if (!prior?.quantity || sameCredit(prior, reward)) return;
  if (workspace.activity.some((row) => row.action.includes('STAKING_REWARD') && sameCredit(prior, row))) {
    fail('INVALID_INPUT', 'This reward matches an imported credit. Keep its account, date, symbol and units when editing the receipt value.');
  }
}

function validateReward(workspace: ReturnWorkspace, reward: WorkspaceStakingReward): void {
  // Exclude the selected receipt itself, while still checking all other matching credits.
  const stakingRewards = workspace.individual.stakingRewards.filter((r) => r.rewardId !== reward.rewardId);
  checkReward({ ...workspace, individual: { ...workspace.individual, stakingRewards } }, reward);
  if (reward.quantity) {
    guardLinkedCredit(workspace, reward);
    return;
  }
  const repeated = stakingRewards.some((r) => !r.quantity && r.date === reward.date && r.accountId === reward.accountId
    && r.symbol.toUpperCase() === reward.symbol);
  if (repeated) fail('INVALID_INPUT', 'This annual staking amount already has a value. Select it to edit.');
}

function updateLot(workspace: ReturnWorkspace, reward: WorkspaceStakingReward): readonly WorkspaceLot[] {
  const lotId = 'stake-lot-' + reward.rewardId;
  const previous = workspace.individual.stakingRewards.find((r) => r.rewardId === reward.rewardId);
  const matching = workspace.lots.filter((lot) => lot.lotId === lotId);
  if (matching.length !== (previous?.quantity ? 1 : 0)) fail('INVALID_INPUT', 'Review the saved lot for this staking reward.');
  if (!reward.quantity) return workspace.lots.filter((lot) => lot.lotId !== lotId);
  const next = {
    digitalAsset: true, lotId, accountId: reward.accountId, symbol: reward.symbol,
    quantity: reward.quantity, dateAcquired: reward.date, costCents: reward.fmvCents, ira: false,
  };
  if (!matching.length) return [...workspace.lots, next];
  return workspace.lots.map((lot) => lot.lotId === lotId ? next : lot);
}

/** Update each manual receipt and its acquisition lot together, preserving FIFO order when edited. */
export function investmentEntries(workspace: ReturnWorkspace, input: InvestmentIncomeInput) {
  const rsuVests = vestRows(workspace, input);
  const prior = workspace.individual.stakingRewards;
  if (!supplied([input.stakingRewardId, input.stakingFmv, input.stakingDate, input.stakingSymbol, input.stakingQty])) {
    return { rsuVests, stakingRewards: prior, lots: workspace.lots };
  }
  const reward = readReward(workspace, input);
  validateReward(workspace, reward);
  const stakingRewards = input.stakingRewardId
    ? prior.map((r) => r.rewardId === reward.rewardId ? reward : r) : [...prior, reward];
  return { rsuVests, stakingRewards, lots: updateLot(workspace, reward) };
}
