/**
 * Form 1120-S Schedule L rollup from a tax-handoff trial balance.
 * Contra-equity reduces shareholders' equity; unclosed P&L closes into Line 24.
 */
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import { parseMoneyStringToCents } from './seal.ts';

/** Trial-balance row consumed by the Schedule L builder. */
export interface ScheduleLTrialBalanceRow {
  readonly account: string;
  readonly name: string;
  readonly class: string;
  readonly tax: string;
}

/** Schedule L totals derived from asset, liability, equity, and P&L rows. */
export interface HandoffScheduleL {
  readonly cashCents: Cents;
  readonly totalAssetsCents: Cents;
  readonly totalLiabilitiesCents: Cents;
  readonly totalEquityCents: Cents;
  readonly liabilitiesAndEquityCents: Cents;
  readonly retainedEarningsCents: Cents;
  readonly distributionsCents: Cents;
  readonly currentYearNetIncomeCents: Cents;
  readonly balanced: boolean;
}

interface ScheduleLAccumulator {
  cashCents: number;
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  equityBeforeCloseCents: number;
  retainedEarningsBeforeCloseCents: number;
  distributionsCents: number;
  hasBalanceSheetRows: boolean;
  hasUnclosedPnl: boolean;
}

const CONTRA_EQUITY_RE = /distribution|draws?\b|treasury stock|owner.?draw|shareholder.?dist/i;
const RETAINED_EARNINGS_RE = /retained earnings|accumulated adjustments|\bAAA\b/i;

function emptyScheduleL(): ScheduleLAccumulator {
  return {
    cashCents: 0,
    totalAssetsCents: 0,
    totalLiabilitiesCents: 0,
    equityBeforeCloseCents: 0,
    retainedEarningsBeforeCloseCents: 0,
    distributionsCents: 0,
    hasBalanceSheetRows: false,
    hasUnclosedPnl: false,
  };
}

function absCents(taxCents: Cents): Cents {
  return taxCents < 0 ? -taxCents : taxCents;
}

function normalizeClass(raw: string): string {
  return raw.trim().toUpperCase();
}

function isAssetClass(cls: string): boolean {
  return cls === 'A' || cls === 'ASSET' || cls === 'ASSETS';
}

function isLiabilityClass(cls: string): boolean {
  return cls === 'L' || cls === 'LIABILITY' || cls === 'LIABILITIES';
}

function isEquityClass(cls: string): boolean {
  return cls === 'Q' || cls === 'E' || cls === 'EQ' || cls === 'EQUITY';
}

function isRevenueClass(cls: string): boolean {
  return cls === 'R' || cls === 'REVENUE' || cls === 'INCOME';
}

function isExpenseClass(cls: string): boolean {
  return cls === 'X' || cls === 'EXPENSE' || cls === 'EXPENSES';
}

function isContraEquity(row: ScheduleLTrialBalanceRow): boolean {
  return CONTRA_EQUITY_RE.test(row.name);
}

function isRetainedEarnings(row: ScheduleLTrialBalanceRow): boolean {
  return RETAINED_EARNINGS_RE.test(row.name);
}

function accumulateAsset(row: ScheduleLTrialBalanceRow, taxCents: Cents, acc: ScheduleLAccumulator): void {
  acc.hasBalanceSheetRows = true;
  acc.totalAssetsCents += taxCents;
  if (/cash/i.test(row.name) || row.account.startsWith('10')) acc.cashCents += taxCents;
}

function accumulateEquity(row: ScheduleLTrialBalanceRow, taxCents: Cents, acc: ScheduleLAccumulator): void {
  acc.hasBalanceSheetRows = true;
  const creditCents = isContraEquity(row) ? -absCents(taxCents) : -taxCents;
  acc.equityBeforeCloseCents += creditCents;
  if (isContraEquity(row)) acc.distributionsCents += absCents(taxCents);
  else if (isRetainedEarnings(row)) acc.retainedEarningsBeforeCloseCents += creditCents;
}

function accumulatePnl(taxCents: Cents, acc: ScheduleLAccumulator): void {
  if (taxCents !== 0) acc.hasUnclosedPnl = true;
}

function accumulateScheduleLRow(row: ScheduleLTrialBalanceRow, acc: ScheduleLAccumulator): void {
  const taxCents = parseMoneyStringToCents(row.tax, `row.${row.account}.tax`);
  const cls = normalizeClass(row.class);
  if (isAssetClass(cls)) accumulateAsset(row, taxCents, acc);
  else if (isLiabilityClass(cls)) {
    acc.hasBalanceSheetRows = true;
    acc.totalLiabilitiesCents += -taxCents;
  } else if (isEquityClass(cls) || isContraEquity(row)) accumulateEquity(row, taxCents, acc);
  else if (isRevenueClass(cls) || isExpenseClass(cls)) accumulatePnl(taxCents, acc);
}

function closeCurrentYearIncome(acc: ScheduleLAccumulator, currentYearNetIncomeCents: Cents): Cents {
  return acc.hasUnclosedPnl ? currentYearNetIncomeCents : 0;
}

function assertScheduleLBalanced(scheduleL: HandoffScheduleL, hasBalanceSheetRows: boolean): void {
  if (!hasBalanceSheetRows) return;
  if (scheduleL.totalAssetsCents === scheduleL.liabilitiesAndEquityCents) return;
  fail(
    'INVALID_INPUT',
    `Schedule L is out of balance: assets ${String(scheduleL.totalAssetsCents)} !== liabilities and equity ${String(scheduleL.liabilitiesAndEquityCents)}`,
  );
}

/** Build Schedule L from trial-balance rows and close unclosed current-year net income. */
export function buildHandoffScheduleL(
  rows: readonly ScheduleLTrialBalanceRow[],
  currentYearNetIncomeCents: Cents,
): HandoffScheduleL {
  const acc = emptyScheduleL();
  for (const row of rows) accumulateScheduleLRow(row, acc);
  const closedIncomeCents = closeCurrentYearIncome(acc, currentYearNetIncomeCents);
  const totalEquityCents = acc.equityBeforeCloseCents + closedIncomeCents;
  const scheduleL: HandoffScheduleL = {
    cashCents: acc.cashCents,
    totalAssetsCents: acc.totalAssetsCents,
    totalLiabilitiesCents: acc.totalLiabilitiesCents,
    totalEquityCents,
    liabilitiesAndEquityCents: acc.totalLiabilitiesCents + totalEquityCents,
    retainedEarningsCents: acc.retainedEarningsBeforeCloseCents + closedIncomeCents,
    distributionsCents: acc.distributionsCents,
    currentYearNetIncomeCents: closedIncomeCents,
    balanced: acc.totalAssetsCents === acc.totalLiabilitiesCents + totalEquityCents,
  };
  assertScheduleLBalanced(scheduleL, acc.hasBalanceSheetRows);
  return scheduleL;
}
