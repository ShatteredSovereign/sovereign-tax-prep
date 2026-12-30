/** One editor for new and existing Form 4562 property. Recalculate the entire vintage atomically. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { isRealProperty } from '../federal/macrs.ts';
import { assetDepreciationSchedule, businessDispositions, refreshRegisteredSales, validateAsset } from './business-assets.ts';
import type { ReturnWorkspace, WorkspaceAsset } from './types.ts';

/** Dollar fields and explicit correction choices submitted by the Form 4562 editor. */
export interface AssetDollarInput {
  readonly editAsset?: unknown;
  readonly removeAsset?: unknown;
  readonly allowDuplicate?: unknown;
  readonly applyToClass?: unknown;
  readonly description?: unknown;
  readonly placedInService?: unknown;
  readonly acquisitionDate?: unknown;
  readonly deferDepreciation?: unknown;
  readonly cost?: unknown;
  readonly recoveryYears?: unknown;
  readonly section179?: unknown;
  readonly electOutOfBonus?: unknown;
  readonly activity?: unknown;
  readonly propertyId?: unknown;
  readonly priorAccumulated?: unknown;
}

const LIVES: ReadonlySet<number> = new Set([3, 5, 7, 10, 15, 20, 27.5, 39]);

function life(raw: unknown): WorkspaceAsset['recoveryYears'] {
  if (typeof raw !== 'string' && typeof raw !== 'number') fail('INVALID_INPUT', 'Choose a recovery period.');
  const value = Number(raw);
  if (LIVES.has(value) && String(value) === String(raw).trim()) return value as WorkspaceAsset['recoveryYears'];
  fail('INVALID_INPUT', 'Recovery period must be 3, 5, 7, 10, 15, 20, 27.5, or 39 years.');
}

function text(raw: unknown): string {
  if (raw === undefined) return '';
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Check the asset text fields.');
  return sanitizeText(raw);
}

function dollars(raw: unknown, label: string) {
  if (typeof raw === 'string' && ['-', '$'].includes(raw.trim())) fail('INVALID_INPUT', 'Enter ' + label + ' in dollars.');
  return parseDollarAmountToCents(raw, label);
}

function flag(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') fail('INVALID_INPUT', 'Check the asset options.');
  return value;
}

function activity(ws: ReturnWorkspace, input: AssetDollarInput): WorkspaceAsset['activity'] {
  if (ws.form !== '1040') return 'business';
  if (input.activity === 'schedule-e') return 'schedule-e';
  if (input.activity && input.activity !== 'schedule-c') fail('INVALID_INPUT', 'Choose an asset activity.');
  return 'schedule-c';
}

function availableId(ws: ReturnWorkspace): string {
  const existing = new Set(ws.assets.map(a => a.assetId));
  let id = existing.size + 1;
  while (existing.has('asset-' + String(id))) id += 1;
  return 'asset-' + String(id);
}

function previousAsset(ws: ReturnWorkspace, id: string): WorkspaceAsset | undefined {
  if (!id) return undefined;
  const existing = ws.assets.find(asset => asset.assetId === id);
  if (!existing) fail('INVALID_INPUT', 'Select the saved asset again.');
  if (existing.originalMidQuarter !== undefined || ws.businessOpening?.assets.some(row => row.assetId === id)) {
    fail('INVALID_INPUT', 'Correct a rolled asset on its original return and review the opening balances.');
  }
  return existing;
}

function parseAsset(ws: ReturnWorkspace, input: AssetDollarInput, previous?: WorkspaceAsset): WorkspaceAsset {
  return {
    ...previous,
    assetId: previous?.assetId ?? availableId(ws),
    disposed: previous?.disposed ?? false,
    acquisitionDate: text(input.acquisitionDate) || undefined,
    deferDepreciation: flag(input.deferDepreciation),
    description: text(input.description) || 'Asset',
    placedInService: text(input.placedInService),
    costCents: dollars(input.cost, 'asset cost'),
    recoveryYears: life(input.recoveryYears),
    section179Cents: dollars(input.section179, 'section 179'),
    electOutOfBonus: flag(input.electOutOfBonus),
    activity: activity(ws, input),
    propertyId: text(input.propertyId),
    priorAccumulatedCents: dollars(input.priorAccumulated, 'prior depreciation'),
  };
}

function duplicateKey(asset: WorkspaceAsset): string {
  const name = asset.description.normalize('NFKC').toLowerCase().replace(/[\s\p{Cf}]+/gu, '');
  return JSON.stringify([asset.activity, asset.propertyId, name, asset.costCents, asset.placedInService]);
}

function checkDuplicate(assets: readonly WorkspaceAsset[], asset: WorkspaceAsset, previous?: WorkspaceAsset): void {
  const key = duplicateKey(asset);
  if (previous && duplicateKey(previous) === key) return;
  if (assets.some(item => duplicateKey(item) === key)) {
    fail('INVALID_INPUT', 'This asset appears to be a duplicate. Edit the saved item or confirm a separate identical purchase.');
  }
}

function sameClass(a: WorkspaceAsset, b: WorkspaceAsset): boolean {
  return a.recoveryYears === b.recoveryYears && a.placedInService.slice(0, 4) === b.placedInService.slice(0, 4);
}

function applyElection(assets: readonly WorkspaceAsset[], asset: WorkspaceAsset): readonly WorkspaceAsset[] {
  if (asset.deferDepreciation || isRealProperty(asset.recoveryYears)) fail('INVALID_INPUT', 'Choose depreciable equipment for a class election.');
  return assets.map(item => {
    if (item.deferDepreciation || !sameClass(item, asset) || item.electOutOfBonus === asset.electOutOfBonus) return item;
    if (item.originalMidQuarter !== undefined) fail('INVALID_INPUT', 'Review the class election on the original return.');
    return { ...item, electOutOfBonus: asset.electOutOfBonus };
  });
}

function removeAsset(ws: ReturnWorkspace, previous?: WorkspaceAsset) {
  if (!previous || previous.disposed || ws.dispositions.some(row => row.assetId === previous.assetId)) {
    fail('INVALID_INPUT', 'Only an unsold asset entered on this return can be removed.');
  }
  return ws.assets.filter(item => item !== previous);
}

function changedAssets(ws: ReturnWorkspace, input: AssetDollarInput) {
  const previous = previousAsset(ws, text(input.editAsset));
  if (flag(input.removeAsset)) return removeAsset(ws, previous);
  const asset = parseAsset(ws, input, previous);
  validateAsset(ws, asset);
  if (!flag(input.allowDuplicate)) checkDuplicate(ws.assets, asset, previous);
  const assets = previous ? ws.assets.map(item => item === previous ? asset : item) : [...ws.assets, asset];
  return flag(input.applyToClass) ? applyElection(assets, asset) : assets;
}

/** An edit can change other assets' disposal-year deductions and holding periods. */
export function editRegister(ws: ReturnWorkspace, input: AssetDollarInput): ReturnWorkspace {
  const next = { ...ws, assets: changedAssets(ws, input) };
  const updated = refreshRegisteredSales(next, assetDepreciationSchedule(next));
  if (ws.form !== '1040' && updated.dispositions.length) businessDispositions(updated);
  return updated;
}
