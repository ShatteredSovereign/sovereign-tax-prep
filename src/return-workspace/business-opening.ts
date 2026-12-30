/** Three-way review of tax-year openings. Keep the later year's unrelated entries intact. */
import { fail } from '../core/errors.ts';
import { formatUsd } from '../core/money.ts';
import { refreshRegisteredSales } from './business-assets.ts';
import { openingDigest } from './opening-baseline.ts';
import type { BusinessOpening, InternalCheck, ReturnWorkspace, WorkspaceAsset } from './types.ts';

export { rollDepreciableAssets } from './business-assets.ts';
export { requireOwnerBasis } from './owner-basis.ts';

type Owner = ReturnWorkspace['business']['owners'][number];
const ownerKeys = [
  'beginningLoanBalanceCents', 'beginningStockBasisCents', 'beginningDebtBasisCents', 'openAccountDebt',
  'suspendedLossesByLine', 'priorYearSuspendedLossCents', 'priorNondeductibleCents', 'beginningOutsideBasisCents',
  'beginningRecourseLiabilitiesShareCents', 'beginningNonrecourseLiabilitiesShareCents',
  'beginningQualifiedNonrecourseLiabilitiesShareCents', 'beginningTaxCapitalCents',
] as const;
const m2Keys = ['beginningAaaCents', 'beginningOaaCents', 'beginningPtiCents', 'accumulatedEarningsAndProfitsCents'] as const;

function openingOwner(row: Owner) {
  const key = openingDigest([row.name, row.tin]);
  const values = Object.fromEntries(ownerKeys.map(field => [field, row[field]]));
  return { key, values };
}

function identityDigests(ws: ReturnWorkspace) {
  const { entityName, ein } = ws.business;
  return { entityName: openingDigest([entityName]), ein: openingDigest([ein]) };
}

const closeChecks = new Set([
  'schedule-l', 'schedule-l-beginning', 'shareholder-loans', 'shareholder-loans-beginning',
  'retained-earnings', 'owner-draws', 'm1-books', 'officer-compensation', 'prior-close',
]);

function closingIssue(check: InternalCheck, carriesBalanceSheet: boolean) {
  if (check.differenceCents) return check.label + ' differs by ' + formatUsd(check.differenceCents) + '.';
  if (check.checkId === 'officer-compensation' || check.checkId === 'prior-close') return check.label + '. ' + check.detail;
  if (carriesBalanceSheet && check.checkId === 'retained-earnings') return 'Retained earnings need review. ' + check.detail;
  return '';
}

function closeWarnings(checks: readonly InternalCheck[], carriesBalanceSheet: boolean): string[] {
  return checks.flatMap(check => {
    if (!closeChecks.has(check.checkId) || check.passed !== false) return [];
    const issue = closingIssue(check, carriesBalanceSheet);
    return issue ? [issue] : [];
  });
}

/** Keep only opening values, never a second return or another copy of an owner identifier. */
export function businessOpening(ws: ReturnWorkspace, checks: readonly InternalCheck[] = []): BusinessOpening {
  const b = ws.business;
  const warnings = ws.form === '1120-S' ? closeWarnings(checks, !!b.scheduleLBeginning) : [];
  return {
    sourceYear: ws.taxYear - 1,
    ...(warnings.length ? { warnings } : {}),
    ...(ws.form === '1120-S' ? { identity: identityDigests(ws) } : {}),
    owners: b.owners.map(openingOwner),
    scheduleL: b.scheduleLBeginning,
    m2: Object.fromEntries(m2Keys.map(key => [key, b.scheduleM2?.[key]])),
    assets: ws.assets,
  };
}

type Opening = ReturnType<typeof businessOpening>;


function equal(a: unknown, b: unknown) {
  return openingDigest({ value: a }) === openingDigest({ value: b });
}

function display(value: unknown): string {
  if (typeof value === 'number') return formatUsd(value);
  if (Array.isArray(value)) return value.map((v: number) => formatUsd(v)).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return 'Blank';
}

function changedFields(previous: object, fresh: object, saved: object, review: {title: string; changes: string[]}) {
  const { title, changes } = review;
  const before = new Map<string, unknown>(Object.entries(previous));
  const after = new Map<string, unknown>(Object.entries(fresh));
  const actual = new Map<string, unknown>(Object.entries(saved));
  const updates: [string, unknown][] = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(key);
    const next = after.get(key);
    if (equal(old, next)) continue;
    const name = title + ' · ' + key.replace(/Cents$/, '').replace(/([A-Z])/g, ' $1').toLowerCase()
      .replace(/\baaa\b/g, 'AAA').replace(/\boaa\b/g, 'OAA').replace(/\bpti\b/g, 'PTI');
    if (!equal(actual.get(key), old) && !equal(actual.get(key), next)) {
      fail('INVALID_INPUT', name + ' changed in both years. Compare the entries before continuing.');
    }
    changes.push(name + ' from ' + display(old) + ' to ' + display(next));
    updates.push([key, next]);
  }
  return Object.fromEntries(updates);
}

function updatedOwners(old: Opening, next: Opening, saved: ReturnWorkspace, changes: string[]) {
  const active = saved.business.owners.map(openingOwner);
  const rows = new Map(active.map((owner, i) => [owner.key, i]));
  const fresh = new Map(next.owners.map(o => [o.key, o.values]));
  const owners = [...saved.business.owners];
  if (rows.size !== active.length || fresh.size !== old.owners.length || fresh.size !== next.owners.length) {
    fail('INVALID_INPUT', 'The owner list changed. Compare the ownership workpapers in both years.');
  }
  for (const owner of old.owners) {
    const values = fresh.get(owner.key);
    const i = rows.get(owner.key);
    if (!values || i === undefined) fail('INVALID_INPUT', 'Owner identities changed. Check both years before refreshing.');
    const current = owners[i];
    if (!current) fail('INVALID_INPUT', 'Check the selected owner.');
    const updates = changedFields(owner.values, values, openingOwner(current).values, { title: current.name, changes });
    owners[i] = { ...current, ...updates };
  }
  return owners;
}

function assetLabel(asset: WorkspaceAsset) {
  return asset.description + ' · ' + asset.placedInService + ' · cost ' + formatUsd(asset.costCents) +
    ' · prior depreciation ' + formatUsd(asset.priorAccumulatedCents);
}

function assetRows(old: Opening, next: Opening, saved: ReturnWorkspace) {
  const rows = new Map(saved.assets.map(a => [a.assetId, a]));
  const original = new Map(old.assets.map(a => [a.assetId, a]));
  const fresh = new Map(next.assets.map(a => [a.assetId, a]));
  if (original.size !== old.assets.length || fresh.size !== next.assets.length || rows.size !== saved.assets.length) {
    fail('INVALID_INPUT', 'Resolve duplicate assets before updating opening balances.');
  }
  return { rows, original, fresh };
}

function checkAssetChanges(existing?: WorkspaceAsset, before?: WorkspaceAsset, after?: WorkspaceAsset) {
  if (!equal(existing, before) && !equal(existing, after)) {
    fail('INVALID_INPUT', 'An asset was changed or sold in the later year. Check both asset registers before refreshing.');
  }
}

function updatedAssets(old: Opening, next: Opening, saved: ReturnWorkspace, changes: string[]) {
  const { rows, original, fresh } = assetRows(old, next, saved);
  for (const id of new Set([...original.keys(), ...fresh.keys()])) {
    const before = original.get(id);
    const after = fresh.get(id);
    if (equal(before, after)) continue;
    checkAssetChanges(rows.get(id), before, after);
    if (before) changes.push('Remove earlier opening asset ' + assetLabel(before));
    if (after) {
      changes.push('Carry in ' + assetLabel(after));
      rows.set(id, after);
    } else rows.delete(id);
  }
  return [...rows.values()];
}

function originalOpening(saved: ReturnWorkspace, next: Opening): Opening {
  const old = saved.businessOpening ?? businessOpening(saved);
  if (!next.identity || old.identity) return old;
  if (!equal(identityDigests(saved), next.identity)) {
    fail('INVALID_INPUT', 'The original entity name or EIN is untracked. Compare both returns and correct the identity before refreshing.');
  }
  return { ...old, identity: next.identity };
}

function correctedIdentity(saved: ReturnWorkspace, fresh: ReturnWorkspace, old: Opening, changes: string[]) {
  const updates: Partial<Record<'entityName' | 'ein', string>> = {};
  if (!old.identity) return updates;
  const actual = identityDigests(saved);
  const revised = identityDigests(fresh);
  for (const field of ['entityName', 'ein'] as const) {
    if (old.identity[field] === revised[field]) continue;
    const label = field === 'ein' ? 'EIN' : 'entity name';
    if (![old.identity[field], revised[field]].includes(actual[field])) {
      fail('INVALID_INPUT', 'The ' + label + ' changed in both years. Compare the entity workpapers before refreshing.');
    }
    changes.push('Update the ' + label + ' from the prior year.');
    updates[field] = fresh.business[field];
  }
  return updates;
}

function refreshBusiness(saved: ReturnWorkspace, old: Opening, next: Opening, changes: string[]) {
  const b = saved.business;
  const owners = updatedOwners(old, next, saved, changes);
  const m2 = changedFields(old.m2, next.m2, b.scheduleM2 ?? {}, { title: 'Schedule M-2', changes });
  const l = changedFields(old.scheduleL ?? {}, next.scheduleL ?? {}, b.scheduleLBeginning ?? {}, { title: 'Schedule L', changes });
  return {
    ...b, owners,
    scheduleM2: Object.keys(m2).length ? { ...b.scheduleM2, ...m2 } : b.scheduleM2,
    scheduleLBeginning: Object.keys(l).length ? { ...b.scheduleLBeginning, ...l } : b.scheduleLBeginning,
  };
}

function closeChanges(old: Opening, next: Opening): string[] {
  if (next.warnings?.length) return ['Review the prior close. ' + next.warnings.join(' ')];
  return old.warnings?.length ? ['Remove resolved prior closing differences.'] : [];
}

/** A legacy snapshot is safe to open automatically only when its original balances can still be verified. */
export function reviewBusinessOpening(saved: ReturnWorkspace, fresh: ReturnWorkspace) {
  const next = fresh.businessOpening ?? businessOpening(fresh);
  const old = originalOpening(saved, next);
  if (old.sourceYear !== next.sourceYear) fail('INVALID_INPUT', 'Check the source year of the opening balances.');
  if (equal(old, next)) return;
  if (!saved.businessOpening) fail('INVALID_INPUT', 'Earlier opening balances are untracked. Compare the prior year and the saved return.');
  const changes = closeChanges(old, next);
  const identity = correctedIdentity(saved, fresh, old, changes);
  const business = { ...refreshBusiness(saved, old, next, changes), ...identity };
  const assets = updatedAssets(old, next, saved, changes);
  const candidate = refreshRegisteredSales({ ...saved, business, assets, businessOpening: next });
  return { candidate, changes, next };
}
