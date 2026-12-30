/** Read-only workpaper totals derived from the same allocated register as the live return. */
import { sumCents } from '../core/money.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import type { FixedAssetDepreciationInput, ScheduleEPropertyInput } from '../federal/types.ts';
import { fail } from '../core/errors.ts';
import { assetDepreciationSchedule } from './business-assets.ts';
import { allocateRentalCash } from './rental-expenses.ts';
import { reviewSelfEmployed } from './self-employed.ts';
export { reviewSelfEmployed };
import type { ReturnWorkspace, WorkspaceAsset } from './types.ts';

function rentalUsage(asset: WorkspaceAsset, properties: ReadonlyMap<string, ScheduleEPropertyInput>) {
  if (asset.activity !== 'schedule-e') return {};
  const property = properties.get(asset.propertyId);
  if (!property) fail('INVALID_INPUT', 'Choose the rental property for each Schedule E asset.');
  if (property.manualDepreciationCents) fail('INVALID_INPUT', 'Remove manual depreciation before using the asset register for this property.');
  return property;
}

/** The register workpaper and the return share each asset's allocated deduction. */
export function individualAssets(workspace: ReturnWorkspace): (FixedAssetDepreciationInput & { readonly assetId: string })[] {
  const properties = new Map(workspace.individual.scheduleEProperties.map((row) => [row.propertyAddress, row]));
  return assetDepreciationSchedule(workspace).map(({ asset, computed }) => {
    const usage = rentalUsage(asset, properties);
    return {
      assetId: asset.assetId,
      assetDescription: asset.description,
      propertyId: asset.propertyId,
      section179Cents: rentalShare(computed.section179Cents, usage),
      bonusDepreciationCents: rentalShare(computed.bonusCents, usage),
      macrsDepreciationCents: rentalShare(computed.macrsCents, usage),
      activity: asset.activity === 'schedule-e' ? 'schedule-e' : 'schedule-c',
    };
  });
}

function registerSummary(workspace: ReturnWorkspace, entries: ReturnType<typeof individualAssets>) {
  const byAsset = new Map<string, number>();
  const byProperty = new Map<string, number>();
  for (const item of entries) {
    const deduction = sumCents([item.macrsDepreciationCents, item.bonusDepreciationCents, item.section179Cents]);
    byAsset.set(item.assetId, deduction);
    if (item.activity !== 'schedule-e' || !item.propertyId) continue;
    const id = item.propertyId;
    byProperty.set(id, sumCents([byProperty.get(id) ?? 0, deduction]));
  }
  const assets = workspace.assets.map(a => ({ assetId: a.assetId, deductionCents: byAsset.get(a.assetId) ?? 0 }));
  const held = workspace.assets.filter(a => !a.disposed && !a.dateSold);
  const costCents = sumCents(held.map(a => a.costCents));
  return { byProperty, register: { assets, costCents, deductionCents: sumCents([...byAsset.values()]) } };
}

function propertySummary(property: ScheduleEPropertyInput, registered: number) {
  const manual = rentalShare(property.manualDepreciationCents ?? 0, property);
  const cash = property.cashExpenses ? allocateRentalCash(property.cashExpenses, property) : undefined;
  return {
    address: property.propertyAddress,
    rentsCents: property.rentsReceivedCents,
    cash,
    cashDeductionCents: sumCents([property.expensesCents, -manual]),
    depreciationCents: sumCents([registered, manual]),
    netCents: sumCents([property.rentsReceivedCents, -property.expensesCents, -registered]),
  };
}

function cashTotals(properties: readonly ReturnType<typeof propertySummary>[]) {
  const rows = properties.flatMap(p => p.cash ? [p.cash] : []);
  // A saved aggregate from an earlier version cannot be separated into categories.
  if (properties.some(p => !p.cash && p.cashDeductionCents !== 0)) return undefined;
  return {
    mortgageInterestCents: sumCents(rows.map(r => r.mortgageInterestCents)),
    taxesInsuranceCents: sumCents(rows.map(r => r.taxesInsuranceCents)),
    otherCents: sumCents(rows.map(r => r.otherCents)),
    personalUseCents: sumCents(rows.map(r => r.personalUseCents)),
    drawsCents: sumCents(rows.map(r => r.drawsCents)),
  };
}

/** Include property assignments in the statement total once, even when some expense details are missing. */
function rentalDraws(workspace: ReturnWorkspace) {
  const total = workspace.individual.rentalDrawsTotalCents;
  const assigned = sumCents(workspace.individual.scheduleEProperties.map(p => p.cashExpenses?.drawsCents ?? 0));
  return { total, assigned, unassigned: total === undefined ? undefined : sumCents([total, -assigned]) };
}

/** Return a transient summary for a computed individual workspace. Never save calculated totals. */
export function individualSummary(workspace: ReturnWorkspace) {
  if (workspace.form !== '1040') return undefined;
  const entries = individualAssets(workspace);
  const { byProperty, register } = registerSummary(workspace, entries);
  const selfEmployedReview = reviewSelfEmployed(workspace, entries);
  const properties = workspace.individual.scheduleEProperties.map(p =>
    propertySummary(p, byProperty.get(p.propertyAddress) ?? 0));
  const business = workspace.individual.scheduleC[0];
  const beforeDepreciationCents = business ? sumCents([
    business.grossReceiptsCents, -(business.returnsAndAllowancesCents ?? 0),
    -(business.costOfGoodsSoldCents ?? 0), -business.operatingExpensesCents,
  ]) : undefined;
  return { register, properties, rentalDraws: rentalDraws(workspace), cashTotals: cashTotals(properties), beforeDepreciationCents, selfEmployedReview };
}
