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

/** Check dates, cost and activity for register-only property as well as depreciated property. */
export function validateAsset(workspace: ReturnWorkspace, asset: WorkspaceAsset): void {
  if (!isCalendarDate(asset.placedInService) || asset.costCents <= 0) fail('INVALID_INPUT', 'Enter a valid service date and positive cost.');
  if (asset.placedInService > `${workspace.taxYear}-12-31`) fail('INVALID_INPUT', 'Service cannot begin after the return year.');
  const acquired = asset.acquisitionDate;
  if (acquired && (!isCalendarDate(acquired) || acquired > asset.placedInService)) fail('INVALID_INPUT', 'Check the acquisition date.');
  if (asset.activity === 'schedule-e') validatePropertyLink(workspace, asset);
}

function validatePropertyLink(workspace: ReturnWorkspace, asset: WorkspaceAsset): void {
  const property = workspace.individual.scheduleEProperties.find((p) => p.propertyAddress === asset.propertyId);
  if (!property || property.manualDepreciationCents) fail('INVALID_INPUT', 'Choose a rental property without manual depreciation.');
}

/** Manual business sales need the acquisition date to determine which part of Form 4797 applies. */
export function validateSale(workspace: ReturnWorkspace, row: WorkspaceDisposition): void {
  computeForm4797Disposition(row);
  if (row.assetId || workspace.form === '1040') return;
  const acquired = row.acquisitionDate;
  if (!acquired || !isCalendarDate(acquired) || acquired > row.dateSold) {
    fail('INVALID_INPUT', 'Enter a valid acquisition date on or before the sale.');
  }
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

function netDepreciation(workspace: ReturnWorkspace, registered: number): number {
  const { depreciationForm4562Cents: entered, depreciationOverride } = workspace.business;
  return depreciationOverride || entered !== 0 ? entered : registered;
}

/** A saved zero is distinct from legacy drafts whose default zero meant use the register. */
export function businessAssetTotals(workspace: ReturnWorkspace) {
  const rows = assetDepreciationSchedule(workspace);
  const bonus = sumCents(rows.map(row => row.computed.bonusCents));
  const macrs = sumCents(rows.map(row => row.computed.macrsCents));
  const section179 = sumCents(rows.map(row => row.computed.section179Cents));
  const depreciation = netDepreciation(workspace, sumCents([macrs, bonus]));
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
  if (passThrough) reconcileManualAmounts(workspace, map, elected);
  return map;
}

function reconcileManualAmounts(workspace: ReturnWorkspace, map: Map<string, number>, elected: number): void {
  const outside179 = workspace.business.section179DeductionCents ?? 0;
  if (outside179) {
    map.set('12', sumCents([elected, outside179]));
    // A deduction entered outside the register does not establish current-year elections.
    map.delete('6');
    map.delete('8');
  }
  reconcileDepreciation(workspace, map);
}

function reconcileDepreciation(workspace: ReturnWorkspace, map: Map<string, number>): void {
  const registered = map.get('22') ?? 0;
  const net = netDepreciation(workspace, registered);
  const elsewhere = workspace.form === '1065' ? workspace.business.depreciationElsewhereCents ?? 0 : 0;
  if (!elsewhere && net === registered) return;
  // A manual net or additional depreciation is not broken down by MACRS class.
  map.delete('14');
  map.delete('17');
  for (const key of recoveryLines(workspace.taxYear).values()) map.delete(key);
  map.set('22', sumCents([net, elsewhere]));
}

function acquisitionDate(row: WorkspaceDisposition, asset?: WorkspaceAsset) {
  return asset?.acquisitionDate ?? asset?.placedInService ?? row.acquisitionDate;
}

function saleParts(row: WorkspaceDisposition, asset?: WorkspaceAsset) {
  const gain = computeForm4797Disposition(row);
  const acquired = acquisitionDate(row, asset);
  // Compare calendar anniversaries, not elapsed days. The day after February 28
  // is longer than one year after February 29 of the previous year.
  const anniversary = acquired ? String(Number(acquired.slice(0, 4)) + 1) + acquired.slice(4) : '';
  if (anniversary && row.dateSold <= anniversary) {
    return { shortTerm: gain.totalGainCents, recapture: 0, excess: 0, loss: 0 };
  }
  const negative = Math.min(gain.totalGainCents, 0);
  return {
    // Preserve the classification on old unlinked drafts, flagged for review in the tie-out.
    shortTerm: acquired ? 0 : negative,
    recapture: gain.ordinaryRecaptureCents,
    excess: Math.max(gain.remainingGainCents, 0),
    loss: acquired ? negative : 0,
  };
}

/** Form 4797 Parts I–III for pass-through equipment sales. See https://www.irs.gov/instructions/i4797. */
export function businessDispositions(workspace: ReturnWorkspace) {
  const assets = new Map(workspace.assets.map(asset => [asset.assetId, asset]));
  const rows = currentYearSales(workspace).map(row => saleParts(row, assets.get(row.assetId ?? '')));
  const shortTerm = sumCents(rows.map(row => row.shortTerm));
  const recapture = sumCents(rows.map(row => row.recapture));
  const loss = sumCents(rows.map(row => row.loss));
  const excess = sumCents(rows.map(row => row.excess));
  const ordinary = sumCents([shortTerm, recapture]);
  const remaining = sumCents([loss, excess]);
  return { ordinary, remaining, recapture, shortTerm, excess, loss };
}
