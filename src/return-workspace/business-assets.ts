/** Reconcile page 1 asset amounts with the register without moving gains into sales. */
import { sumCents } from '../core/money.ts';
import { isCalendarDate } from '../core/identity.ts';
import { fail } from '../core/errors.ts';
import { computeForm4797Disposition } from '../federal/form-4797.ts';
import { currentYearMacrsCents, midQuarterApplies } from '../federal/macrs.ts';
import type { ReturnWorkspace, WorkspaceAsset, WorkspaceDisposition } from './types.ts';

interface AssetScheduleRow {
  readonly asset: WorkspaceAsset;
  readonly computed: ReturnType<typeof currentYearMacrsCents>;
  readonly midQuarter: boolean;
}

function vintage(asset: WorkspaceAsset): number {
  return Number(asset.placedInService.slice(0, 4));
}

interface RegisterDeduction {
  readonly assetId: string;
  readonly section179Cents: number;
  readonly bonusDepreciationCents: number;
  readonly macrsDepreciationCents: number;
}

const FORM_2024 = 2024;
const RESIDENTIAL_LIFE = 27.5;
const COMMERCIAL_LIFE = 39;
const EQUIPMENT = new Map<number, string>([
  [3, '19a'], [5, '19b'], [7, '19c'], [10, '19d'], [15, '19e'], [20, '19f'],
]);

function recoveryLines(year: number): ReadonlyMap<number, string> {
  const lines = new Map(EQUIPMENT);
  lines.set(RESIDENTIAL_LIFE, year === FORM_2024 ? '19h' : '19i');
  lines.set(COMMERCIAL_LIFE, year === FORM_2024 ? '19i' : '19j');
  return lines;
}

/** Keep the original convention by looking at each placement year separately. */
export function assetDepreciationSchedule(workspace: ReturnWorkspace): AssetScheduleRow[] {
  const assets = workspace.assets.filter(asset =>
    !asset.deferDepreciation && (!asset.disposed || asset.dateSold) &&
    (workspace.form === '1040' ? asset.activity !== 'business' : asset.activity === 'business'));
  const conventions = new Map<number, boolean>();
  // Apply the preserved convention to the entire placement year, regardless of input order.
  for (const asset of assets) {
    if (asset.originalMidQuarter !== undefined) conventions.set(vintage(asset), asset.originalMidQuarter);
  }
  return assets.map(asset => {
    const placedYear = vintage(asset);
    const midQuarter = conventions.get(placedYear) ?? midQuarterApplies(assets, placedYear);
    conventions.set(placedYear, midQuarter);
    const computed = currentYearMacrsCents({ ...asset, taxYear: workspace.taxYear, midQuarter });
    return { asset, computed, midQuarter };
  });
}

/** Reprice linked sales after adding or retiring an asset that can change the MACRS convention. */
export function refreshRegisteredSales(workspace: ReturnWorkspace, schedule?: readonly AssetScheduleRow[]): ReturnWorkspace {
  if (!workspace.dispositions.some(row => row.assetId)) return workspace;
  const assets = new Map(workspace.assets.map(asset => [asset.assetId, asset]));
  const rows = schedule ?? assetDepreciationSchedule(workspace);
  const deductions = new Map(rows.map(row => [row.asset.assetId, row.computed.totalCents]));
  const dispositions = workspace.dispositions.map(sale => {
    if (!sale.assetId) return sale;
    const asset = assets.get(sale.assetId);
    if (!asset || asset.dateSold !== sale.dateSold) return sale;
    const current = deductions.get(asset.assetId) ?? 0;
    const accumulatedDepreciationCents = sumCents([asset.priorAccumulatedCents, current]);
    return { ...sale, costCents: asset.costCents, accumulatedDepreciationCents };
  });
  return { ...workspace, dispositions };
}

/** Keep legacy out-of-period sales in the source draft but outside this year's Form 4797. */
export function currentYearSales(workspace: ReturnWorkspace): readonly WorkspaceDisposition[] {
  const year = String(workspace.taxYear);
  return refreshRegisteredSales(workspace).dispositions.filter(row =>
    isCalendarDate(row.dateSold) && row.dateSold.startsWith(year));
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

function registerDeductions(workspace: ReturnWorkspace): RegisterDeduction[] {
  return assetDepreciationSchedule(workspace).map(({ asset, computed }) => ({
    assetId: asset.assetId,
    section179Cents: computed.section179Cents,
    bonusDepreciationCents: computed.bonusCents,
    macrsDepreciationCents: computed.macrsCents,
  }));
}

function recoveryLine(asset: WorkspaceAsset | undefined, year: number, lines: ReadonlyMap<number, string>): string {
  if (!asset) fail('INVALID_INPUT', 'Select a registered asset before computing depreciation.');
  if (vintage(asset) < year) return '17';
  const line = lines.get(asset.recoveryYears);
  if (!line) fail('INVALID_INPUT', 'Check the asset recovery period on Form 4562.');
  return line;
}

/**
 * Form 4562 lines 17, 19 and 22. The individual register supplies deductions
 * after rental-use allocation. Partnerships and S corporations pass §179
 * through separately. See https://www.irs.gov/instructions/i4562.
 */
export function form4562Amounts(
  workspace: ReturnWorkspace, deductions: readonly RegisterDeduction[] = registerDeductions(workspace),
): ReadonlyMap<string, number> {
  const assets = new Map(workspace.assets.map(asset => [asset.assetId, asset]));
  const lines = recoveryLines(workspace.taxYear);
  const elected = sumCents(deductions.map(row => row.section179Cents));
  const bonus = sumCents(deductions.map(row => row.bonusDepreciationCents));
  const macrs = sumCents(deductions.map(row => row.macrsDepreciationCents));
  const passThrough = workspace.form === '1120-S' || workspace.form === '1065';
  const map = new Map<string, number>([
    ['6', elected], ['8', elected], ['12', elected], ['14', bonus], ['17', 0],
    ['22', sumCents([bonus, macrs, passThrough ? 0 : elected])],
  ]);
  for (const id of lines.values()) map.set(id, 0);
  for (const row of deductions) {
    const line = recoveryLine(assets.get(row.assetId), workspace.taxYear, lines);
    map.set(line, sumCents([map.get(line) ?? 0, row.macrsDepreciationCents]));
  }
  return map;
}

/** Split recapture and remaining disposition proceeds across the appropriate schedules. */
export function businessDispositions(workspace: ReturnWorkspace) {
  const rows = currentYearSales(workspace).map(computeForm4797Disposition);
  const ordinary = sumCents(rows.map(row => Math.min(row.totalGainCents, row.ordinaryRecaptureCents)));
  const remaining = sumCents(rows.map(row => Math.max(row.remainingGainCents, 0)));
  const recapture = sumCents(rows.map(row => row.ordinaryRecaptureCents));
  return { ordinary, remaining, recapture };
}
