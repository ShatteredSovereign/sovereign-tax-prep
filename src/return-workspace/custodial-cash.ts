/** Reconcile signed net USD by account. Tax basis, token units and statement proceeds are separate. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { tokenOnly } from '../activity/parse.ts';
import { fail } from '../core/errors.ts';
import { sumCents, type Cents } from '../core/money.ts';
import type { ReturnWorkspace, WorkspaceAccount, WorkspaceActivity } from './types.ts';

type Source = { account: WorkspaceAccount; rows: WorkspaceActivity[] };
interface CashEntry {
  readonly accountId?: unknown;
  readonly opening?: unknown;
  readonly statement?: unknown;
}

function sourceAccount(row: WorkspaceActivity): WorkspaceAccount {
  const kind = row.ira ? 'ira' : row.digitalAsset ? 'crypto' : 'taxable';
  return { accountId: row.accountId, label: row.accountId, kind };
}

function sources(ws: ReturnWorkspace): Map<string, Source> {
  const result = new Map<string, Source>();
  const year = String(ws.taxYear) + '-';
  for (const account of ws.accounts) result.set(account.accountId, { account, rows: [] });
  for (const row of ws.activity) {
    if (!row.date.startsWith(year) || tokenOnly(row)) continue;
    const item = result.get(row.accountId) ?? { account: sourceAccount(row), rows: [] };
    item.rows.push(row);
    result.set(row.accountId, item);
  }
  return result;
}

function activityProblem({ account, rows }: Source): string {
  const missing = rows.some(row => row.cashSource === 'unreported');
  const mixed = rows.some(row => sourceAccount(row).kind !== account.kind);
  if (mixed) return 'Review inconsistent account types.';
  return missing ? 'Missing net USD in source activity.' : '';
}

function summarize(source: Source, statementCents?: Cents) {
  const { account, rows } = source;
  const problem = activityProblem(source);
  const inflowCents = problem ? undefined : sumCents(rows.map(row => Math.max(0, row.proceedsCents)));
  const outflowCents = problem ? undefined : sumCents(rows.map(row => Math.max(0, -row.proceedsCents)));
  const opening = account.openingCashCents;
  const endingCents = opening === undefined || problem ? undefined : sumCents([opening, ...rows.map(row => row.proceedsCents)]);
  const differenceCents = endingCents === undefined || statementCents === undefined
    ? undefined : sumCents([endingCents, -statementCents]);
  return { ...account, statementCents, count: rows.length, problem, inflowCents, outflowCents, endingCents, differenceCents };
}

/** Keep unknown openings distinct from zero. A statement is comparison evidence only. */
export function custodialCash(ws: ReturnWorkspace) {
  const statements = new Map(ws.cashStatements?.map(row => [row.accountId, row.closingCents]));
  return [...sources(ws).values()].filter(item => item.account.kind !== 'wallet')
    .map(item => summarize(item, statements.get(item.account.accountId)));
}

function amount(raw: unknown, previous: Cents | undefined, label: string): Cents | undefined {
  if (raw === undefined) return previous;
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Enter the ' + label + ' in dollars.');
  if (!raw.trim()) return undefined;
  if (!/\d/.test(raw)) fail('INVALID_INPUT', 'Enter a number or clear the ' + label + '.');
  return parseDollarAmountToCents(raw, label);
}

function selectedAccount(ws: ReturnWorkspace, id: unknown): WorkspaceAccount {
  if (ws.form !== '1040') fail('INVALID_INPUT', 'Open a Form 1040 to reconcile investment cash.');
  const item = typeof id === 'string' && sources(ws).get(id);
  if (!item || item.account.kind === 'wallet') fail('INVALID_INPUT', 'Choose a brokerage or exchange account.');
  return item.account;
}

/** Apply only the selected account's supplied evidence. Empty fields deliberately clear it. */
export function saveCustodialCash(ws: ReturnWorkspace, body: CashEntry): ReturnWorkspace {
  const old = selectedAccount(ws, body.accountId);
  const id = old.accountId;
  const openingCashCents = amount(body.opening, old.openingCashCents, 'opening cash');
  const previous = ws.cashStatements?.find(row => row.accountId === id);
  const closingCents = amount(body.statement, previous?.closingCents, 'statement cash');
  const cashStatements = ws.cashStatements?.filter(row => row.accountId !== id) ?? [];
  if (closingCents !== undefined) cashStatements.push({ accountId: old.accountId, closingCents });
  const accounts = new Map(ws.accounts.map(account => [account.accountId, account]));
  accounts.set(old.accountId, { ...old, openingCashCents });
  const event = { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Custodial cash in USD' };
  return { ...ws, accounts: [...accounts.values()], cashStatements, audit: [...ws.audit, event] };
}

function reviewedClosing(row: ReturnType<typeof summarize>): Cents | undefined {
  if (row.differenceCents || (row.statementCents !== undefined && row.endingCents === undefined)) {
    fail('INVALID_INPUT', 'Reconcile the USD statement for ' + row.label + ' before rolling forward.');
  }
  if (row.problem && row.openingCashCents !== undefined) {
    fail('INVALID_INPUT', row.label + ' · ' + row.problem);
  }
  return row.endingCents;
}

/** Never substitute a statement value or silently carry an unreconciled closing balance. */
export function rollCash(ws: ReturnWorkspace): readonly WorkspaceAccount[] {
  const review = new Map(custodialCash(ws).map(row => [row.accountId, row]));
  return ws.accounts.map(account => {
    const row = review.get(account.accountId);
    return row ? { ...account, openingCashCents: reviewedClosing(row) } : account;
  });
}
