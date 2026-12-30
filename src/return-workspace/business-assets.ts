/** Reconcile page 1 asset amounts with the register without moving gains into sales. */
import { sumCents } from '../core/money.ts';
import { computeForm4797Disposition } from '../federal/form-4797.ts';
import { currentYearMacrsCents, midQuarterApplies } from '../federal/macrs.ts';
import type { ReturnWorkspace, WorkspaceAsset } from './types.ts';

interface AssetScheduleRow {
  readonly asset: WorkspaceAsset;
  readonly computed: ReturnType<typeof currentYearMacrsCents>;
  readonly midQuarter: boolean;
}

/** Keep the original convention by looking at each placement year separately. */
export function assetDepreciationSchedule(workspace: ReturnWorkspace): AssetScheduleRow[] {
  const assets = workspace.assets.filter(asset =>
    !asset.deferDepreciation && (!asset.disposed || asset.dateSold) &&
    (workspace.form === '1040' ? asset.activity !== 'business' : asset.activity === 'business'));
  const conventions = new Map<number, boolean>();
  return assets.map(asset => {
    const vintage = Number(asset.placedInService.slice(0, 4));
    const midQuarter = asset.originalMidQuarter ?? conventions.get(vintage) ?? midQuarterApplies(assets, vintage);
    conventions.set(vintage, midQuarter);
    const computed = currentYearMacrsCents({ ...asset, taxYear: workspace.taxYear, midQuarter });
    return { asset, computed, midQuarter };
  });
}

/** Preserve the original convention even when an earlier disposition leaves the register. */
export function rollDepreciableAssets(workspace: ReturnWorkspace) {
  const rows = new Map(assetDepreciationSchedule(workspace).map(row => [row.asset.assetId, row]));
  return workspace.assets.filter(asset => !asset.disposed && !asset.dateSold).map(asset => {
    const row = rows.get(asset.assetId);
    if (!row) return asset;
    return {
      ...asset,
      priorAccumulatedCents: sumCents([asset.priorAccumulatedCents, row.computed.totalCents]),
      originalMidQuarter: row.midQuarter,
    };
  });
}

/** A saved zero is distinct from legacy drafts whose default zero meant use the register. */
export function businessAssetTotals(workspace: ReturnWorkspace) {
  const rows = assetDepreciationSchedule(workspace);
  const bonus = sumCents(rows.map(row => row.computed.bonusCents));
  const macrs = sumCents(rows.map(row => row.computed.macrsCents));
  const section179 = sumCents(rows.map(row => row.computed.section179Cents));
  const { depreciationForm4562Cents: entered, depreciationOverride } = workspace.business;
  const depreciation = depreciationOverride || entered !== 0 ? entered : sumCents([macrs, bonus]);
  return { depreciation, section179, bonus, macrs };
}

/** Split recapture and remaining disposition proceeds across the appropriate schedules. */
export function businessDispositions(workspace: ReturnWorkspace) {
  const rows = workspace.dispositions.map(computeForm4797Disposition);
  const ordinary = sumCents(rows.map(row => Math.min(row.totalGainCents, row.ordinaryRecaptureCents)));
  const remaining = sumCents(rows.map(row => Math.max(row.remainingGainCents, 0)));
  const recapture = sumCents(rows.map(row => row.ordinaryRecaptureCents));
  return { ordinary, remaining, recapture };
}
