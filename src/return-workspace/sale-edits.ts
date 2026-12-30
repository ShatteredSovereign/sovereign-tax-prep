/** Edits to a business-property sale retain the original sale and register identifiers. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { isCalendarDate } from '../core/identity.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { canonicalJson } from '../compliance/consent/consent-record.ts';
import { refreshRegisteredSales, validateSale } from './business-assets.ts';
import type { ReturnWorkspace, WorkspaceAsset, WorkspaceDisposition } from './types.ts';

/** Dollar fields and source identifiers accepted by the sale editor. */
export interface DispositionDollarInput {
  readonly assetId?: unknown;
  readonly editDisposition?: unknown;
  readonly acquisitionDate?: unknown;
  readonly acquisitionDateUnavailable?: unknown;
  readonly description?: unknown;
  readonly dateSold?: unknown;
  readonly proceeds?: unknown;
  readonly cost?: unknown;
  readonly accumulated?: unknown;
}

function text(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') fail('INVALID_INPUT', 'Check the sale fields.');
  return sanitizeText(value);
}

function required(raw: unknown, label: string) {
  if (raw == null || (typeof raw === 'string' && !/\d/.test(raw))) {
    fail('INVALID_INPUT', 'Enter ' + label + ' in dollars, including zero if confirmed.');
  }
  return parseDollarAmountToCents(raw, label);
}

function nextId(ws: ReturnWorkspace): string {
  const ids = new Set(ws.dispositions.map(row => row.dispositionId));
  for (const event of ws.audit) {
    if (event.reversedDisposition) ids.add(event.reversedDisposition.dispositionId);
  }
  let index = ids.size + 1;
  while (ids.has('disp-' + String(index))) index += 1;
  return 'disp-' + String(index);
}

function existingSale(ws: ReturnWorkspace, input: DispositionDollarInput) {
  const edit = text(input.editDisposition);
  if (!edit) return undefined;
  const previous = ws.dispositions.find(row => row.dispositionId === edit);
  if (!previous || (previous.assetId ?? '') !== text(input.assetId)) {
    fail('INVALID_INPUT', 'Select the original sale and linked asset before editing.');
  }
  return previous;
}

function linkedAsset(ws: ReturnWorkspace, id: string, prior: WorkspaceDisposition | undefined, sold: string) {
  if (!id) return undefined;
  const asset = ws.assets.find(item => item.assetId === id);
  if (!asset || (asset.disposed && !prior)) fail('INVALID_INPUT', 'Choose an unsold asset.');
  if (sold < asset.placedInService) fail('INVALID_INPUT', 'The sale must be on or after placement in service.');
  return asset;
}

function assetAmounts(input: DispositionDollarInput, asset?: WorkspaceAsset) {
  if (asset) {
    return {
      assetId: asset.assetId, description: asset.description,
      costCents: asset.costCents, accumulatedDepreciationCents: asset.priorAccumulatedCents,
    };
  }
  return {
    description: text(input.description) || 'Disposition',
    costCents: required(input.cost, 'cost'),
    accumulatedDepreciationCents: required(input.accumulated, 'accumulated depreciation'),
  };
}

function documentedDate(asset: WorkspaceAsset, acquired: string) {
  if (acquired > asset.placedInService) fail('INVALID_INPUT', 'Acquisition cannot follow placement in service.');
  if (asset.acquisitionDate && asset.acquisitionDate !== acquired) {
    fail('INVALID_INPUT', 'Correct the acquisition date on the registered asset.');
  }
}

function acquisition(input: DispositionDollarInput, asset?: WorkspaceAsset) {
  const acquired = text(input.acquisitionDate);
  if (asset && acquired) documentedDate(asset, acquired);
  return {
    acquisitionDate: !asset?.acquisitionDate && acquired ? acquired : undefined,
    acquisitionDateUnavailable: input.acquisitionDateUnavailable === true || undefined,
  };
}

/** Recompute disposal-year amounts before deciding whether a missing acquisition date affects the tax result. */
export function editSale(ws: ReturnWorkspace, input: DispositionDollarInput): ReturnWorkspace {
  const dateSold = text(input.dateSold);
  if (!isCalendarDate(dateSold) || !dateSold.startsWith(String(ws.taxYear))) {
    fail('INVALID_INPUT', 'Enter a valid sale date in the return year.');
  }
  const prior = existingSale(ws, input);
  const asset = linkedAsset(ws, text(input.assetId), prior, dateSold);
  const sale: WorkspaceDisposition = {
    dispositionId: prior?.dispositionId ?? nextId(ws), dateSold,
    ...assetAmounts(input, asset), ...acquisition(input, asset),
    proceedsCents: required(input.proceeds, 'proceeds'),
  };
  const assets = ws.assets.map(item => item === asset ? { ...item, disposed: true, dateSold } : item);
  const dispositions = prior ? ws.dispositions.map(row => row === prior ? sale : row) : [...ws.dispositions, sale];
  const next = refreshRegisteredSales({ ...ws, assets, dispositions });
  const updated = next.dispositions.find(row => row.dispositionId === sale.dispositionId);
  if (!updated) fail('INVALID_INPUT', 'Select the sale again.');
  validateSale(next, updated);
  return next;
}

interface SaleReversal {
  readonly confirmed?: unknown;
  readonly editDisposition?: unknown;
  readonly expectedSale?: unknown;
}

function confirmedSale(ws: ReturnWorkspace, body: SaleReversal) {
  if (body.confirmed !== true) fail('INVALID_INPUT', 'Confirm that this sale was recorded in error.');
  const id = text(body.editDisposition);
  const matches = ws.dispositions.filter(row => row.dispositionId === id);
  const sale = matches[0];
  if (!id || !sale || matches.length !== 1 || canonicalJson(sale) !== canonicalJson(body.expectedSale)) {
    fail('INVALID_INPUT', 'The selected sale is missing, ambiguous or has changed. Reopen the sale and review the original amounts.');
  }
  return sale;
}

/** Older registers marked the asset sold without recording the sale date on the asset itself. */
function matchesDisposal(asset: WorkspaceAsset, sale: WorkspaceDisposition): boolean {
  return asset.disposed && (!asset.dateSold || asset.dateSold === sale.dateSold);
}

function restoreRegister(ws: ReturnWorkspace, sale: WorkspaceDisposition) {
  if (!sale.assetId) return ws.assets;
  const matches = ws.assets.filter(item => item.assetId === sale.assetId);
  const asset = matches[0];
  const competing = ws.dispositions.some(other => other !== sale && other.assetId === sale.assetId);
  if (!asset || matches.length !== 1 || competing || !matchesDisposal(asset, sale)) {
    fail('INVALID_INPUT', 'Review the linked asset and its sale date. The register cannot be restored unambiguously.');
  }
  const restored = { ...asset, disposed: false };
  delete restored.dateSold;
  return ws.assets.map(item => item === asset ? restored : item);
}

/** A confirmed entry error remains in the audit. Never remove a sale as a side effect of calculation or rollover. */
export function reverseDisposition(ws: ReturnWorkspace, body: SaleReversal): ReturnWorkspace {
  const sale = confirmedSale(ws, body);
  const assets = restoreRegister(ws, sale);
  const dispositions = ws.dispositions.filter(item => item !== sale);
  const event = {
    at: new Date().toISOString(), actor: 'preparer', action: 'reverse-disposition',
    detail: 'Confirmed erroneous Form 4797 sale ' + sale.dispositionId, reversedDisposition: sale,
  };
  return refreshRegisteredSales({ ...ws, assets, dispositions, audit: [...ws.audit, event] });
}
