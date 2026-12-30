/**
 * Map working papers into Form 1040 and business-engine inputs.
 */
import { reconcileSales } from '../activity/statements.ts';
import { walletReview } from '../activity/wallet-review.ts';
import { runFifoLots } from '../activity/fifo.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import { fail } from '../core/errors.ts';
import { sumForm4797OrdinaryCents } from '../federal/form-4797.ts';
import type { FixedAssetDepreciationInput, Form1040Input, ScheduleEPropertyInput } from '../federal/types.ts';
import { assetDepreciationSchedule } from './business-assets.ts';
import type { ReturnWorkspace, WorkspaceAsset } from './types.ts';

export { workspaceToBusinessInput } from './business-input.ts';

function rentalUsage(asset: WorkspaceAsset, properties: ReadonlyMap<string, ScheduleEPropertyInput>) {
  if (asset.activity !== 'schedule-e') return {};
  const property = properties.get(asset.propertyId);
  if (!property) fail('INVALID_INPUT', 'Choose the rental property for each Schedule E asset.');
  if (property.manualDepreciationCents) fail('INVALID_INPUT', 'Remove manual depreciation before using the asset register for this property.');
  return property;
}

function individualAssets(workspace: ReturnWorkspace): FixedAssetDepreciationInput[] {
  const properties = new Map(workspace.individual.scheduleEProperties.map((row) => [row.propertyAddress, row]));
  return assetDepreciationSchedule(workspace).map(({ asset, computed }) => {
    const usage = rentalUsage(asset, properties);
    return {
      assetDescription: asset.description,
      propertyId: asset.propertyId,
      section179Cents: rentalShare(computed.section179Cents, usage),
      bonusDepreciationCents: rentalShare(computed.bonusCents, usage),
      macrsDepreciationCents: rentalShare(computed.macrsCents, usage),
      activity: asset.activity === 'schedule-e' ? 'schedule-e' : 'schedule-c',
    };
  });
}

function activityWithRsuBasis(workspace: ReturnWorkspace): ReturnWorkspace['activity'] {
  const carry = new Map(workspace.replacementBasis?.map((item) => [item.txnId, item.extraCents]));
  return workspace.activity.map((row) => {
    const deferred = carry.get(row.txnId);
    if (deferred) return { ...row, proceedsCents: -(Math.abs(row.proceedsCents) + deferred) };
    if (!row.action.includes('RSU')) return row;
    const vest = workspace.individual.rsuVests.find((item) => item.symbol === row.symbol && item.vestDate === row.date);
    if (vest === undefined) return row;
    return { ...row, costCents: vest.fmvPerShareCents };
  });
}

/** Reconcile this year's sales while keeping January replacement purchases for wash-sale matching. */
export function mergedLots(workspace: ReturnWorkspace) {
  const seen = new Set<string>();
  const yearEnd = `${String(workspace.taxYear)}-12-31`;
  const washEnd = `${String(workspace.taxYear + 1)}-01-31`;
  const activity = activityWithRsuBasis(workspace).filter((row) => {
    if (seen.has(row.txnId)) return false;
    seen.add(row.txnId);
    if (row.date <= yearEnd) return true;
    return row.date <= washEnd && !row.digitalAsset && row.action.includes('BUY');
  });
  const fifo = activity.length > 0 || workspace.lots.length > 0
    ? runFifoLots(workspace.lots.filter((lot) => lot.dateAcquired <= yearEnd), activity)
    : { dispositions: [], openLots: workspace.individual.openSecurityLots, remainingLots: [] };
  const year = String(workspace.taxYear);
  const computed = fifo.dispositions.filter((lot) => lot.dateSold.startsWith(year));
  const reports = workspace.individual.forms1099B.filter((row) => row.dateSold.startsWith(year));
  const forms1099B = reconcileSales(computed, reports);
  return { forms1099B, openLots: fifo.openLots, remainingLots: fifo.remainingLots };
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

/** Build Form 1040 engine input from the working return. */
export function workspaceToForm1040Input(workspace: ReturnWorkspace): Form1040Input {
  const lots = mergedLots(workspace);
  const assets = individualAssets(workspace);
  const papers = workspace.individual;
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
    scheduleC: papers.scheduleC,
    scheduleEProperties: papers.scheduleEProperties,
    ...(papers.form8582 !== undefined ? { form8582: papers.form8582 } : {
      form8582: { priorYearSuspendedLossCents: papers.passiveActivityLossCarryforwardCents },
    }),
    ...(papers.form6781 !== undefined ? { form6781: papers.form6781 } : {}),
    ...(assets.length > 0 ? { fixedAssets: assets } : {}),
    otherIncomeCents: papers.otherIncomeCents + walletReview(workspace).stakingCents,
    estimatedTaxPaymentsCents: papers.estimatedTaxPaymentsCents,
    form4797OrdinaryGainLossCents: sumForm4797OrdinaryCents(workspace.dispositions),
    priorYearSaly: {
      shortTermCapitalLossCarryforwardCents: papers.shortTermCapitalLossCarryforwardCents,
      longTermCapitalLossCarryforwardCents: papers.longTermCapitalLossCarryforwardCents,
      passiveActivityLossCarryforwardCents: papers.passiveActivityLossCarryforwardCents,
    },
  };
}
