/** Wallet receipts stay outside taxable lots until a transfer or a reward is supported. */
import { fail } from '../core/errors.ts';
import { isCalendarDate } from '../core/identity.ts';
import { sumCents, type Cents } from '../core/money.ts';
import type { WalletQuestion, ReturnWorkspace, WorkspaceActivity, WorkspaceLot, WorkspaceStakingReward } from '../return-workspace/types.ts';
import { csvCell, type CsvTable } from './csv.ts';
import { knownBasis, marketValue, units } from './lot-units.ts';

type Activity = WorkspaceActivity;
type Kind = WalletQuestion['kind'];

/** Only retain a transaction reference, never a wallet address or the full note. */
function reference(table: CsvTable, row: readonly string[]): string | undefined {
  const note = row[table.headers.indexOf('notes')] ?? '';
  const hash = row[table.headers.indexOf('tx_hash')];
  if (hash && !/^(?:0x)?[a-f\d]{8,64}$/i.test(hash)) fail('INVALID_INPUT', 'Invalid wallet transaction reference.');
  const id = hash || note.match(/\btx\s+((?:0x)?[a-f\d]{8,64}(?:\.\.\.[a-f\d]{4,32})?)\b/i)?.[1];
  return id?.toLowerCase() || undefined;
}

/** A wallet withdrawal is a potential transfer, never an automatic capital sale. */
export function withdrawal(action: string): boolean {
  return /WITHDRAWAL|OUTBOUND|TRANSFER_OUT/.test(action);
}

function direction(action: string): Kind | undefined {
  if (action.includes('RSU')) return undefined;
  if (action.includes('STAKING_REWARD')) return 'staking';
  if (withdrawal(action)) return 'withdrawal';
  if (/DEPOSIT|INBOUND|TRANSFER_IN/.test(action)) return 'deposit';
  return undefined;
}

function validateWalletRow(table: CsvTable, row: readonly string[]): void {
  if (!csvCell(table, row, 'txn_id') || !isCalendarDate(csvCell(table, row, 'date'))) {
    fail('INVALID_INPUT', 'Wallet activity needs a transaction ID and a valid date.');
  }
  if (!csvCell(table, row, 'asset')) fail('INVALID_INPUT', 'Wallet activity needs an asset symbol.');
}

/** Parse digital-asset classification and valuation metadata from the source row. */
export function walletFields(table: CsvTable, row: readonly string[], source: 'chain' | 'exchange'): Partial<Activity> {
  validateWalletRow(table, row);
  const action = csvCell(table, row, source === 'chain' ? 'onchain_action' : 'txn_type').toUpperCase();
  const kind = direction(action);
  const transferReference = reference(table, row);
  if (source === 'chain' && /_(BUY|SELL)$/.test(action)) {
    if (csvCell(table, row, 'quote_currency').toUpperCase() !== 'USDC') {
      fail('INVALID_INPUT', 'The USDC swap columns require a USDC quote currency.');
    }
    return { digitalAsset: true, swapQuote: 'USDC' };
  }
  if (!kind) return { digitalAsset: true };
  const quantity = csvCell(table, row, 'quantity');
  units(quantity);
  const quote = source === 'chain' ? '' : csvCell(table, row, 'spot_price_usd');
  return { digitalAsset: true, transferReference, marketValueCents: marketValue(quantity, quote) };
}

function valuation(row: Activity): Cents | null {
  if (row.marketValueCents !== undefined) return row.marketValueCents;
  if (/(STAKING|DEPOSIT)/.test(row.action) && row.costCents > 0) return row.costCents;
  if (row.action.includes('INBOUND') && row.proceedsCents > 0) return row.proceedsCents;
  return null;
}

const prompt: Readonly<Record<Kind, string>> = {
  deposit: 'Who sent this deposit, why, and can you provide the original purchase or transfer record?',
  withdrawal: 'Where did this withdrawal go? Please provide the matching receipt or sale record.',
  staking: 'What was the dollar value when you could first use this staking reward? Please provide the reward statement.',
};

function question(row: Activity, kind: Kind): WalletQuestion {
  const { txnId, date, accountId, symbol, quantity } = row;
  return { kind, txnId, date, accountId, symbol, quantity, amountCents: valuation(row), question: prompt[kind] };
}

interface Transfers {
  readonly deposits: Activity[];
  readonly withdrawals: Activity[];
}

function transferKey(row: Activity): string {
  return JSON.stringify([row.date, row.symbol.toUpperCase(), String(units(row.quantity)), row.transferReference]);
}

/** Never pair on amount alone. External deposits require a common transaction reference. */
function canMatch(deposit: Activity, withdrawal: Activity): boolean {
  if (deposit.accountId === withdrawal.accountId) return false;
  if (deposit.transferReference) return true;
  if (deposit.action.includes('EXTERNAL')) return false;
  return /SELF_CUSTODY|INBOUND_TRANSFER|TRANSFER_IN/.test(deposit.action);
}

function only(rows: Activity[]): Activity | undefined {
  return rows.length === 1 ? rows[0] : undefined;
}

function pairTransfers(groups: Map<string, Transfers>, questions: WalletQuestion[]): Map<string, Activity> {
  const pairs = new Map<string, Activity>();
  for (const { deposits, withdrawals } of groups.values()) {
    const deposit = only(deposits);
    const debit = only(withdrawals);
    if (deposit && debit && canMatch(deposit, debit)) {
      pairs.set(debit.txnId, deposit);
      continue;
    }
    for (const row of deposits) questions.push(question(row, 'deposit'));
    for (const row of withdrawals) questions.push(question(row, 'withdrawal'));
  }
  return pairs;
}

function rewardKey(item: Activity | WorkspaceLot | WorkspaceStakingReward): string {
  const date = 'date' in item ? item.date : item.dateAcquired;
  return JSON.stringify([date, item.accountId, item.symbol.toUpperCase(), String(units(item.quantity))]);
}

function validateRewardLot(workspace: ReturnWorkspace, reward: WorkspaceStakingReward): void {
  if (!isCalendarDate(reward.date) || !reward.date.startsWith(String(workspace.taxYear))) {
    fail('INVALID_INPUT', 'Enter the reward date in the current tax year.');
  }
  if (!reward.accountId || !reward.symbol || reward.quantity.startsWith('-')) {
    fail('INVALID_INPUT', 'Enter an account, asset and positive quantity for the staking reward.');
  }
}

/** Allow repeated credits with different transaction IDs. Reject accidental repeat saves. */
export function checkReward(workspace: ReturnWorkspace, reward: WorkspaceStakingReward): void {
  if (reward.fmvCents <= 0) fail('INVALID_INPUT', 'Enter a positive value for the staking reward.');
  if (reward.quantity === '') return; // Older callers can enter annual income without creating a lot.
  validateRewardLot(workspace, reward);
  const key = rewardKey(reward);
  const saved = workspace.individual.stakingRewards.filter((r) => r.quantity && r.quantity !== '0' && rewardKey(r) === key);
  const credits = workspace.activity.filter((r) => direction(r.action) === 'staking' && rewardKey(r) === key);
  if (saved.length >= Math.max(credits.length, 1)) fail('INVALID_INPUT', 'This staking reward already has a value.');
}

function manualRewards(lots: readonly WorkspaceLot[]): Map<string, Cents[]> {
  const manual = new Map<string, Cents[]>();
  for (const lot of lots) {
    if (lot.ira || !lot.lotId.startsWith('stake-lot-')) continue;
    const key = rewardKey(lot);
    const values = manual.get(key) ?? [];
    values.push(knownBasis(lot.costCents));
    manual.set(key, values);
  }
  return manual;
}

function groupTransfer(groups: Map<string, Transfers>, kind: Kind, row: Activity): void {
  const key = transferKey(row);
  const group = groups.get(key) ?? { deposits: [], withdrawals: [] };
  if (kind === 'deposit') group.deposits.push(row);
  else group.withdrawals.push(row);
  groups.set(key, group);
}

interface WalletPlan {
  readonly transfers: Map<string, Activity>;
  readonly rewards: Map<string, Cents>;
  readonly questions: WalletQuestion[];
}

/** A workpaper FMV supplies the basis for one matching reward, never an extra acquisition. */
function valueReward(row: Activity, manual: Map<string, Cents[]>, rewards: Map<string, Cents>, questions: WalletQuestion[]): void {
  if (manual.get(rewardKey(row))?.pop() !== undefined) return;
  const amount = valuation(row);
  if (amount === null) questions.push(question(row, 'staking'));
  else rewards.set(row.txnId, amount);
}

/** Pair transfers and identify reward lots before FIFO processes trades. */
export function planWallet(lots: readonly WorkspaceLot[], activity: readonly Activity[]): WalletPlan {
  const manual = manualRewards(lots);
  const groups = new Map<string, Transfers>();
  const rewards = new Map<string, Cents>();
  const questions: WalletQuestion[] = [];
  for (const row of activity) {
    const kind = direction(row.action);
    if (kind === 'staking') valueReward(row, manual, rewards, questions);
    else if (kind) groupTransfer(groups, kind, row);
  }
  return { transfers: pairTransfers(groups, questions), questions, rewards };
}

/** The suspense balance is cumulative. Staking is ordinary income for the return year only. */
export function walletReview(workspace: ReturnWorkspace): {
  readonly suspenseCents: Cents | null;
  readonly stakingCents: Cents;
  readonly questions: readonly WalletQuestion[];
} {
  const year = String(workspace.taxYear);
  const rows = workspace.activity.filter((row) => row.date <= year + '-12-31');
  const { questions, rewards } = planWallet(workspace.lots, rows);
  const deposits = questions.filter((q) => q.kind === 'deposit');
  const manual = workspace.individual.stakingRewards.filter((r) => r.date.startsWith(year)).map((r) => r.fmvCents);
  const imported = rows.filter((row) => row.date.startsWith(year)).map((row) => rewards.get(row.txnId) ?? 0);
  return {
    suspenseCents: deposits.some((q) => q.amountCents === null) ? null : sumCents(deposits.map((q) => q.amountCents ?? 0)),
    stakingCents: sumCents([...manual, ...imported]),
    questions: questions.sort((a, b) => a.date.localeCompare(b.date)),
  };
}
