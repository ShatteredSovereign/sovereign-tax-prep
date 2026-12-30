/**
 * Map working papers into Form 1040 and business-engine inputs.
 */
import { reconcileSales } from '../activity/statements.ts';
import { walletReview } from '../activity/wallet-review.ts';
import { runFifoLots } from '../activity/fifo.ts';
import { sumForm4797OrdinaryCents } from '../federal/form-4797.ts';
import type { Form1040Input } from '../federal/types.ts';
import { individualAssets } from './individual-summary.ts';
import { currentYearSales } from './business-assets.ts';
import { rsuBasis } from './investment-entries.ts';
import type { ReturnWorkspace, WorkspaceActivity } from './types.ts';

export { workspaceToBusinessInput } from './business-input.ts';

function activityWithBasis(workspace: ReturnWorkspace, activity: ReturnWorkspace['activity']): ReturnWorkspace['activity'] {
  const carry = new Map(workspace.replacementBasis?.map((item) => [item.txnId, item.extraCents]));
  const prices = rsuBasis(workspace, activity);
  return activity.map((row) => {
    const deferred = carry.get(row.txnId);
    if (deferred) return { ...row, proceedsCents: -(Math.abs(row.proceedsCents) + deferred) };
    const costCents = prices.get(row.txnId);
    return costCents === undefined ? row : { ...row, costCents, proceedsCents: 0 };
  });
}

/** Reconcile this year's sales while keeping January replacement purchases for wash-sale matching. */
export function mergedLots(workspace: ReturnWorkspace) {
  const seen = new Set<string>();
  const yearEnd = `${String(workspace.taxYear)}-12-31`;
  const washEnd = `${String(workspace.taxYear + 1)}-01-31`;
  const activity = workspace.activity.filter((row) => {
    if (seen.has(row.txnId)) return false;
    seen.add(row.txnId);
    if (row.date <= yearEnd) return true;
    return row.date <= washEnd && !row.digitalAsset && row.action.includes('BUY');
  });
  const fifo = activity.length > 0 || workspace.lots.length > 0
    ? runFifoLots(workspace.lots.filter((lot) => lot.dateAcquired <= yearEnd), activityWithBasis(workspace, activity))
    : { dispositions: [], retirementSales: [], openLots: workspace.individual.openSecurityLots, remainingLots: [] };
  const year = String(workspace.taxYear);
  const computed = fifo.dispositions.filter((lot) => lot.dateSold.startsWith(year));
  const reports = workspace.individual.forms1099B.filter((row) => row.dateSold.startsWith(year));
  const forms1099B = reconcileSales(computed, reports);
  const retirementSales = fifo.retirementSales.filter((lot) => lot.dateSold.startsWith(year));
  return { forms1099B, retirementSales, openLots: fifo.openLots, remainingLots: fifo.remainingLots };
}

function activityInterest(workspace: ReturnWorkspace): NonNullable<Form1040Input['forms1099Int']> {
  const year = String(workspace.taxYear);
  const cents = workspace.activity
    .filter((row) => row.date.startsWith(year) && row.action.includes('INTEREST') && !row.ira)
    .reduce((sum, row) => sum + row.proceedsCents, 0);
  if (cents === 0) return [];
  return [{ payerName: 'Imported interest', taxableInterestCents: cents }];
}

function activityDividends(workspace: ReturnWorkspace): NonNullable<Form1040Input['forms1099Div']> {
  const year = String(workspace.taxYear);
  const cents = workspace.activity
    .filter((row) => row.date.startsWith(year) && row.action.includes('DIVIDEND') && !row.ira)
    .reduce((sum, row) => sum + row.proceedsCents, 0);
  if (cents === 0) return [];
  return [{ payerName: 'Imported dividends', ordinaryDividendsCents: cents, qualifiedDividendsCents: 0 }];
}

function reportableDigitalEvent(row: WorkspaceActivity): boolean {
  if (row.ira) return false;
  if (row.action.includes('STAKING_REWARD') || row.swapQuote) return true;
  return row.digitalAsset === true && /(?:^|_)(?:SELL|REDEEM)(?:_|$)/.test(row.action);
}

/** Form 1040 asks about rewards and dispositions, including swaps paid for in
 * another token. Holdings, purchases for currency and transfers alone do not qualify.
 * Read source events directly so the answer survives missing values or basis. */
export function hasDigitalAssetActivity(workspace: ReturnWorkspace): boolean {
  const year = String(workspace.taxYear);
  const prefix = year + '-';
  if (workspace.individual.stakingRewards.some((r) => r.date === year || r.date.startsWith(prefix))) return true;
  return workspace.activity.some((row) => row.date.startsWith(prefix) && reportableDigitalEvent(row));
}

/** Build Form 1040 engine input from the working return. */
export function workspaceToForm1040Input(workspace: ReturnWorkspace): Form1040Input {
  const lots = mergedLots(workspace);
  const assets = individualAssets(workspace);
  const papers = workspace.individual;
  const { stakingCents } = walletReview(workspace);
  return {
    taxYear: workspace.taxYear,
    filingStatus: papers.filingStatus,
    filingMode: papers.filingMode,
    taxpayer: papers.taxpayer,
    ...(papers.spouse !== undefined ? { spouse: papers.spouse } : {}),
    w2s: papers.w2s,
    forms1099Int: [...papers.forms1099Int, ...activityInterest(workspace)],
    forms1099Div: [...papers.forms1099Div, ...activityDividends(workspace)],
    forms1099Nec: papers.forms1099Nec,
    forms1099B: lots.forms1099B,
    openSecurityLots: lots.openLots,
    retirementSales: lots.retirementSales,
    scheduleC: papers.scheduleC,
    scheduleEProperties: papers.scheduleEProperties,
    scheduleK1s: papers.scheduleK1s?.map(k => ({
      ...k, taxExemptInterestCents: (k.taxExemptInterestCents ?? 0) + k.exemptInterestDividendsCents,
    })),
    ...(papers.form8582 !== undefined ? { form8582: papers.form8582 } : {
      form8582: { priorYearSuspendedLossCents: papers.passiveActivityLossCarryforwardCents },
    }),
    ...(papers.investmentAdjustments ? { investmentAdjustments: papers.investmentAdjustments } : {}),
    ...(papers.form6781 !== undefined ? { form6781: papers.form6781 } : {}),
    ...(assets.length > 0 ? { fixedAssets: assets } : {}),
    otherIncomeCents: papers.otherIncomeCents + stakingCents,
    digitalAssetIncomeCents: stakingCents,
    reportableDigitalAssetActivity: hasDigitalAssetActivity(workspace),
    estimatedTaxPaymentsCents: papers.estimatedTaxPaymentsCents,
    form4797OrdinaryGainLossCents: sumForm4797OrdinaryCents(currentYearSales(workspace)),
    priorYearSaly: {
      shortTermCapitalLossCarryforwardCents: papers.shortTermCapitalLossCarryforwardCents,
      longTermCapitalLossCarryforwardCents: papers.longTermCapitalLossCarryforwardCents,
      qbiLossCarryforwardCents: papers.qbiLossCarryforwardCents,
      passiveActivityLossCarryforwardCents: papers.passiveActivityLossCarryforwardCents,
    },
  };
}
