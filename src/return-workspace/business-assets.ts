/** Reconcile page 1 asset amounts with the register without moving gains into sales. */
import { formatUsd, sumCents } from '../core/money.ts';
import { isCalendarDate } from '../core/identity.ts';
import { fail } from '../core/errors.ts';
import { computeForm4797Disposition } from '../federal/form-4797.ts';
import { currentYearMacrsCents, isRealProperty, midQuarterApplies, needsBonusAcquisition } from '../federal/macrs.ts';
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
  validateBasis(asset);
  validatePrior(asset, workspace.taxYear);
  if (asset.activity === 'schedule-e') validatePropertyLink(workspace, asset);
}

function validateBasis(asset: WorkspaceAsset): void {
  if (asset.dateSold && asset.placedInService > asset.dateSold) fail('INVALID_INPUT', 'Service must begin on or before the sale.');
  if (asset.section179Cents < 0 || asset.section179Cents > asset.costCents) fail('INVALID_INPUT', 'Check Section 179 against the asset cost.');
  if (asset.deferDepreciation && asset.section179Cents) fail('INVALID_INPUT', 'Register-only property cannot claim Section 179.');
}

function validatePrior(asset: WorkspaceAsset, year: number) {
  if (asset.priorAccumulatedCents < 0 || asset.priorAccumulatedCents > asset.costCents) {
    fail('INVALID_INPUT', 'Check prior accumulated depreciation against the asset cost.');
  }
  if (vintage(asset) === year && asset.priorAccumulatedCents) fail('INVALID_INPUT', 'Current-year purchases cannot have prior accumulated depreciation.');
}

function validatePropertyLink(workspace: ReturnWorkspace, asset: WorkspaceAsset): void {
  const property = workspace.individual.scheduleEProperties.find((p) => p.propertyAddress === asset.propertyId);
  if (!property || property.manualDepreciationCents) fail('INVALID_INPUT', 'Choose a rental property without manual depreciation.');
}

/** A missing date is never permission to guess the holding period. */
export function validateSale(workspace: ReturnWorkspace, row: WorkspaceDisposition): void {
  if (workspace.form !== '1040' && !row.assetId && !row.acquisitionDate && !row.acquisitionDateUnavailable) {
    fail('INVALID_INPUT', 'Enter an acquisition date or mark the date unavailable for review.');
  }
  saleParts(row, workspace.assets.find(a => a.assetId === row.assetId), workspace.form);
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

function checkBonusDate(asset: WorkspaceAsset) {
  if (!asset.acquisitionDate && needsBonusAcquisition(asset)) {
    fail('INVALID_INPUT', 'Enter the acquisition date for bonus depreciation. The service date alone cannot establish the rate.');
  }
}

function requiresElectionCheck(asset: WorkspaceAsset) {
  return !isRealProperty(asset.recoveryYears) && !asset.dateSold?.startsWith(String(vintage(asset)));
}

/** The opt-out applies to every eligible item of the same class in the placement year. */
function checkElections(assets: readonly WorkspaceAsset[]): void {
  const elections = new Map<string, boolean>();
  for (const asset of assets) {
    if (!requiresElectionCheck(asset)) continue;
    const key = String(vintage(asset)) + '/' + String(asset.recoveryYears);
    if (elections.has(key) && elections.get(key) !== asset.electOutOfBonus) {
      fail('INVALID_INPUT', 'Conflicting bonus elections for the same year and recovery class. Review the other assets or apply this election to the class.');
    }
    elections.set(key, asset.electOutOfBonus);
    checkBonusDate(asset);
  }
}

/** Keep the original convention by looking at each placement year separately. */
export function assetDepreciationSchedule(workspace: ReturnWorkspace): AssetScheduleRow[] {
  const assets = workspace.assets.filter(asset =>
    !asset.deferDepreciation && (!asset.disposed || asset.dateSold) &&
    (workspace.form === '1040' ? asset.activity !== 'business' : asset.activity === 'business'));
  const conventions = new Map<number, boolean>();
  checkElections(assets);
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

/** Preserve independent and legacy real-estate sales when the equipment register changes. */
function revisedEquipmentSale(
  sale: WorkspaceDisposition, assets: ReadonlyMap<string, WorkspaceAsset>, deductions: ReadonlyMap<string, number>,
) {
  if (!sale.assetId) return sale;
  const asset = assets.get(sale.assetId);
  if (!asset || asset.dateSold !== sale.dateSold || isRealProperty(asset.recoveryYears)) return sale;
  const current = deductions.get(asset.assetId) ?? 0;
  const accumulatedDepreciationCents = sumCents([asset.priorAccumulatedCents, current]);
  return { ...sale, description: asset.description, costCents: asset.costCents, accumulatedDepreciationCents };
}

/** Reprice linked sales after adding or retiring an asset that can change the MACRS convention. */
export function refreshRegisteredSales(workspace: ReturnWorkspace, schedule?: readonly AssetScheduleRow[]): ReturnWorkspace {
  if (!workspace.dispositions.some(row => row.assetId)) return workspace;
  const assets = new Map(workspace.assets.map(asset => [asset.assetId, asset]));
  const rows = schedule ?? assetDepreciationSchedule(workspace);
  requireAllocation(workspace, rows);
  const deductions = new Map(rows.map(row => [row.asset.assetId, row.computed.totalCents]));
  const dispositions = workspace.dispositions.map(sale => revisedEquipmentSale(sale, assets, deductions));
  return { ...workspace, dispositions };
}

/** Keep legacy out-of-period sales in the source draft but outside this year's Form 4797. */
function currentYearSales(workspace: ReturnWorkspace): readonly WorkspaceDisposition[] {
  const year = String(workspace.taxYear);
  return refreshRegisteredSales(workspace).dispositions.filter(row =>
    isCalendarDate(row.dateSold) && row.dateSold.startsWith(year));
}

/** Preserve the original convention even when an earlier disposition leaves the register. */
export function rollDepreciableAssets(workspace: ReturnWorkspace) {
  const schedule = assetDepreciationSchedule(workspace);
  requireAllocation(workspace, schedule);
  const rows = new Map(schedule.map(row => [row.asset.assetId, row]));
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

function manualDepreciation(workspace: ReturnWorkspace): number | undefined {
  const { depreciationForm4562Cents: entered, depreciationOverride } = workspace.business;
  return depreciationOverride || entered !== 0 ? entered : undefined;
}

function additionalDepreciation(workspace: ReturnWorkspace): number {
  return workspace.form === '1065' ? workspace.business.depreciationElsewhereCents ?? 0 : 0;
}

/** An aggregate override cannot establish the depreciation attributable to an individual asset. */
export function depreciationMismatch(workspace: ReturnWorkspace, schedule?: readonly AssetScheduleRow[]) {
  if (workspace.form === '1040') return;
  const net = manualDepreciation(workspace);
  if (net === undefined) return;
  const rows = schedule ?? assetDepreciationSchedule(workspace);
  if (!rows.length) return;
  const registered = sumCents(rows.flatMap(row => [row.computed.bonusCents, row.computed.macrsCents]));
  const total = sumCents([net, additionalDepreciation(workspace)]);
  if (total === registered) return;
  return {
    leftCents: total, rightCents: registered, differenceCents: total - registered,
    detail: 'The depreciation override gives ' + formatUsd(total) + ' excluding Section 179. The asset register gives ' +
      formatUsd(registered) + '. Reconcile the assets or clear the override in Business amounts before using linked sales or rolling forward.',
  };
}

function requireAllocation(workspace: ReturnWorkspace, schedule: readonly AssetScheduleRow[]) {
  const mismatch = depreciationMismatch(workspace, schedule);
  if (mismatch) fail('INVALID_INPUT', mismatch.detail);
}

/** A saved zero is distinct from legacy drafts whose default zero meant use the register. */
export function businessAssetTotals(workspace: ReturnWorkspace) {
  const rows = assetDepreciationSchedule(workspace);
  const bonus = sumCents(rows.map(row => row.computed.bonusCents));
  const macrs = sumCents(rows.map(row => row.computed.macrsCents));
  const section179 = sumCents(rows.map(row => row.computed.section179Cents));
  const depreciation = manualDepreciation(workspace) ?? sumCents([macrs, bonus]);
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
  const net = manualDepreciation(workspace) ?? registered;
  const elsewhere = additionalDepreciation(workspace);
  if (!elsewhere && net === registered) return;
  // A manual net or additional depreciation is not broken down by MACRS class.
  map.delete('14');
  map.delete('17');
  for (const key of recoveryLines(workspace.taxYear).values()) map.delete(key);
  map.set('22', sumCents([net, elsewhere]));
}

/** Use calendar anniversaries, including March 1 after a leap-day purchase. */
function heldOverYear(acquired: string, sold: string): boolean {
  const nextYear = String(Number(acquired.slice(0, 4)) + 1).padStart(4, '0');
  return sold > nextYear + acquired.slice(4);
}

function documentedPeriod(row: WorkspaceDisposition, acquired: string) {
  if (!isCalendarDate(acquired) || acquired > row.dateSold || row.acquisitionDateUnavailable) {
    fail('INVALID_INPUT', 'Enter a valid acquisition date on or before the sale. Clear the unavailable option for a known date.');
  }
  return heldOverYear(acquired, row.dateSold) ? 'long' : 'short';
}

function holdingPeriod(row: WorkspaceDisposition, asset?: WorkspaceAsset) {
  if (asset && row.acquisitionDate) checkSaleSource(row.acquisitionDate, asset);
  const acquired = asset?.acquisitionDate ?? row.acquisitionDate;
  if (acquired) return documentedPeriod(row, acquired);
  // Placement can establish a lower bound, never an acquisition date.
  if (asset && heldOverYear(asset.placedInService, row.dateSold)) return 'long';
  return 'unknown';
}

/** A date supplied for a sale must remain consistent with later corrections to the asset. */
function checkSaleSource(acquired: string, asset: WorkspaceAsset) {
  if (acquired > asset.placedInService) fail('INVALID_INPUT', 'Acquisition cannot follow placement in service.');
  if (asset.acquisitionDate && asset.acquisitionDate !== acquired) {
    fail('INVALID_INPUT', 'Review the different acquisition dates on the asset and sale records.');
  }
}

/** The equipment calculation cannot determine real property recapture or a separate partner/shareholder statement. */
function checkSaleType(asset: WorkspaceAsset, sold: string, form: ReturnWorkspace['form']) {
  if (isRealProperty(asset.recoveryYears)) {
    fail('INVALID_INPUT', 'Business real property requires separate review. This equipment sale editor cannot calculate Section 1250.');
  }
  const passThrough = form === '1120-S' || form === '1065';
  if (passThrough && asset.section179Cents && !sold.startsWith(String(vintage(asset)))) {
    fail('INVALID_INPUT', 'This asset has a prior Section 179 amount. Separate K-1 disposition reporting is not supported here.');
  }
}

function saleParts(row: WorkspaceDisposition, asset: WorkspaceAsset | undefined, form: ReturnWorkspace['form']) {
  if (asset) checkSaleType(asset, row.dateSold, form);
  const gain = computeForm4797Disposition(row);
  const period = holdingPeriod(row, asset);
  if (period === 'unknown') {
    if (gain.remainingGainCents !== 0) {
      fail('INVALID_INPUT', 'An acquisition date is required to classify this gain or loss. Check the asset register or the sale record.');
    }
    // The total is ordinary either way. Its split between lines 10 and 13 is unknown.
    return { shortTerm: 0, recapture: 0, excess: 0, loss: 0, pending: gain.totalGainCents };
  }
  if (period === 'short') return { shortTerm: gain.totalGainCents, recapture: 0, excess: 0, loss: 0 };
  return {
    shortTerm: 0,
    recapture: gain.ordinaryRecaptureCents,
    excess: Math.max(gain.remainingGainCents, 0),
    loss: Math.min(gain.totalGainCents, 0),
  };
}

/** Form 4797 Parts I–III for equipment sales before the individual lookback. See https://www.irs.gov/instructions/i4797. */
export function businessDispositions(workspace: ReturnWorkspace) {
  const assets = new Map(workspace.assets.map(asset => [asset.assetId, asset]));
  const rows = currentYearSales(workspace).map(row => saleParts(row, assets.get(row.assetId ?? ''), workspace.form));
  const shortTerm = sumCents(rows.map(row => row.shortTerm));
  const recapture = sumCents(rows.map(row => row.recapture));
  const loss = sumCents(rows.map(row => row.loss));
  const excess = sumCents(rows.map(row => row.excess));
  const pending = rows.filter(row => row.pending !== undefined);
  const ordinary = sumCents([shortTerm, recapture, ...pending.map(row => row.pending)]);
  const remaining = sumCents([loss, excess]);
  return { ordinary, remaining, recapture, shortTerm, excess, loss, pendingPeriod: pending.length > 0, hasSales: rows.length > 0 };
}
