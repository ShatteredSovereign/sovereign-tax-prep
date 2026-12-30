/**
 * Apply ordinary dollar and identity edits from the form screens onto the working return.
 */
import { isCalendarDate } from '../core/identity.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import { assetDepreciationSchedule } from './business-assets.ts';
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { ReturnWorkspace, WorkspaceAsset, WorkspaceDisposition } from './types.ts';

/** Read a string field from a request value. */
export function readText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/** Read a boolean flag from a request value. */
export function readFlag(value: unknown): boolean {
  return value === true;
}

function stamp(workspace: ReturnWorkspace, action: string, detail: string): ReturnWorkspace {
  return {
    ...workspace,
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'preparer', action, detail }],
  };
}

function asStatus(raw: string): FilingStatus {
  if (raw === 'single' || raw === 'mfj' || raw === 'mfs' || raw === 'hoh' || raw === 'qss') return raw;
  fail('INVALID_INPUT', `Unsupported filing status ${raw}`);
}

function editTaxpayer(workspace: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  const key = field.slice('individual.taxpayer.'.length);
  const taxpayer = { ...workspace.individual.taxpayer, [key]: readText(value) };
  return stamp({ ...workspace, individual: { ...workspace.individual, taxpayer } }, 'edit', field);
}

function editBusinessCents(workspace: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  const key = field.slice('business.'.length);
  const cents = parseDollarAmountToCents(value, field);
  return stamp({ ...workspace, business: { ...workspace.business, [key]: cents } }, 'edit', field);
}

function editIndividualCents(workspace: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  const key = field.slice('individual.'.length);
  const cents = parseDollarAmountToCents(value, field);
  return stamp({ ...workspace, individual: { ...workspace.individual, [key]: cents } }, 'edit', field);
}

function editBusinessText(workspace: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  const key = field === 'business.ein' ? 'ein' : 'entityName';
  return stamp({ ...workspace, business: { ...workspace.business, [key]: readText(value) } }, 'edit', field);
}

function isBusinessText(field: string): boolean {
  return field === 'business.entityName' || field === 'business.ein';
}

/** Apply a single named field edit. Unknown fields fail closed. */
export function applyWorkspaceField(workspace: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  if (field === 'individual.filingStatus') {
    return stamp({ ...workspace, individual: { ...workspace.individual, filingStatus: asStatus(readText(value)) } }, 'edit', field);
  }
  if (field.startsWith('individual.taxpayer.')) return editTaxpayer(workspace, field, value);
  if (isBusinessText(field)) return editBusinessText(workspace, field, value);
  if (field.startsWith('business.') && field.endsWith('Cents')) return editBusinessCents(workspace, field, value);
  if (field.startsWith('individual.') && field.endsWith('Cents')) return editIndividualCents(workspace, field, value);
  fail('INVALID_INPUT', `Unknown return field "${field}".`);
}

/** Replace Schedule C with one business using dollar amounts. */
export function upsertScheduleC(workspace: ReturnWorkspace, input: {
  readonly businessName: string;
  readonly grossReceipts: unknown;
  readonly returnsAndAllowances: unknown;
  readonly operatingExpenses: unknown;
  readonly meals?: unknown;
  readonly gifts?: unknown;
  readonly interest?: unknown;
  readonly rent?: unknown;
  readonly estimatedPayments?: unknown;
}): ReturnWorkspace {
  const expenses = parseDollarAmountToCents(input.operatingExpenses, 'expenses')
    + parseDollarAmountToCents(input.meals, 'meals')
    + parseDollarAmountToCents(input.gifts, 'gifts')
    + parseDollarAmountToCents(input.interest, 'interest')
    + parseDollarAmountToCents(input.rent, 'rent');
  return stamp({
    ...workspace,
    individual: {
      ...workspace.individual,
      estimatedTaxPaymentsCents: parseDollarAmountToCents(input.estimatedPayments, 'estimated payments'),
      scheduleC: [{
        businessName: sanitizeText(input.businessName) || 'Schedule C business',
        principalBusinessCode: '999999',
        grossReceiptsCents: parseDollarAmountToCents(input.grossReceipts, 'gross receipts'),
        returnsAndAllowancesCents: parseDollarAmountToCents(input.returnsAndAllowances, 'returns'),
        operatingExpensesCents: expenses,
      }],
    },
  }, 'edit', 'Schedule C');
}

/** Add or replace a Schedule E property. */
export function upsertScheduleEProperty(workspace: ReturnWorkspace, input: {
  readonly propertyAddress: string;
  readonly rents: unknown;
  readonly expenses: unknown;
  readonly mortgageInterest?: unknown;
  readonly taxesInsurance?: unknown;
  readonly depreciation?: unknown;
  readonly passive: boolean;
  readonly activeParticipation?: boolean;
  readonly rentalDays?: unknown;
  readonly personalDays?: unknown;
  readonly directExpenses?: unknown;
}): ReturnWorkspace {
  const usage = { rentalDays: Number(input.rentalDays ?? 0), personalDays: Number(input.personalDays ?? 0) };
  const manualDepreciationCents = parseDollarAmountToCents(input.depreciation, 'depreciation');
  const expenses = parseDollarAmountToCents(input.expenses, 'expenses')
    + parseDollarAmountToCents(input.mortgageInterest, 'mortgage interest')
    + parseDollarAmountToCents(input.taxesInsurance, 'taxes and insurance')
    + manualDepreciationCents;
  const next = {
    propertyAddress: sanitizeText(input.propertyAddress) || 'Rental property',
    rentsReceivedCents: parseDollarAmountToCents(input.rents, 'rents'),
    expensesCents: rentalShare(expenses, usage) + parseDollarAmountToCents(input.directExpenses, 'rental-only expenses'),
    ...usage, manualDepreciationCents,
    passiveActivity: input.passive,
    activeParticipation: input.passive && (input.activeParticipation ?? true),
  };
  const others = workspace.individual.scheduleEProperties.filter((row) => row.propertyAddress !== next.propertyAddress);
  return stamp({
    ...workspace,
    individual: { ...workspace.individual, scheduleEProperties: [...others, next] },
  }, 'edit', 'Schedule E');
}

/** Add a W-2 from dollar boxes. */
export function addW2(workspace: ReturnWorkspace, input: {
  readonly employerName: string;
  readonly wages: unknown;
  readonly federalWithheld: unknown;
}): ReturnWorkspace {
  const wagesCents = parseDollarAmountToCents(input.wages, 'W-2 wages');
  return stamp({
    ...workspace,
    individual: {
      ...workspace.individual,
      w2s: [...workspace.individual.w2s, {
        employerName: sanitizeText(input.employerName) || 'Employer',
        employerEin: '',
        wagesCents,
        federalWithheldCents: parseDollarAmountToCents(input.federalWithheld, 'W-2 withholding'),
        socialSecurityWagesCents: wagesCents,
        medicareWagesCents: wagesCents,
      }],
    },
  }, 'edit', 'W-2');
}

const LIVES: ReadonlySet<number> = new Set([3, 5, 7, 10, 15, 20, 27.5, 39]);

function asLife(raw: unknown): WorkspaceAsset['recoveryYears'] {
  const n = Number(raw);
  if (LIVES.has(n)) return n as WorkspaceAsset['recoveryYears'];
  fail('INVALID_INPUT', 'Recovery period must be 3, 5, 7, 10, 15, 20, 27.5, or 39 years.');
}

function assetActivity(workspace: ReturnWorkspace, input: AssetDollarInput): WorkspaceAsset['activity'] {
  if (workspace.form !== '1040') return 'business';
  return readText(input.activity) === 'schedule-e' ? 'schedule-e' : 'schedule-c';
}

/** Dollar fields accepted when adding a Form 4562 asset. */
export interface AssetDollarInput {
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

/** Add a Form 4562 asset. */
export function addAsset(workspace: ReturnWorkspace, input: AssetDollarInput): ReturnWorkspace {
  const existing = new Set(workspace.assets.map((a) => a.assetId));
  let id = existing.size + 1;
  while (existing.has('asset-' + String(id))) id += 1;
  const asset: WorkspaceAsset = {
    assetId: 'asset-' + String(id),
    acquisitionDate: readText(input.acquisitionDate) || undefined,
    deferDepreciation: readFlag(input.deferDepreciation),
    description: sanitizeText(readText(input.description, 'Asset')),
    placedInService: sanitizeText(readText(input.placedInService, `${String(workspace.taxYear)}-01-01`)),
    costCents: parseDollarAmountToCents(input.cost, 'asset cost'),
    recoveryYears: asLife(input.recoveryYears),
    section179Cents: parseDollarAmountToCents(input.section179, 'section 179'),
    electOutOfBonus: readFlag(input.electOutOfBonus),
    activity: assetActivity(workspace, input),
    propertyId: sanitizeText(readText(input.propertyId)),
    priorAccumulatedCents: parseDollarAmountToCents(input.priorAccumulated, 'prior depreciation'),
    disposed: false,
  };
  validateAsset(workspace, asset);
  const next = { ...workspace, assets: [...workspace.assets, asset] };
  assetDepreciationSchedule(next);
  return stamp(next, 'edit', 'Form 4562 asset');
}

/** Dollar fields accepted when adding a Form 4797 disposition. */
export interface DispositionDollarInput {
  readonly assetId?: unknown;
  readonly description?: unknown;
  readonly dateSold?: unknown;
  readonly proceeds?: unknown;
  readonly cost?: unknown;
  readonly accumulated?: unknown;
}

function validateAsset(workspace: ReturnWorkspace, asset: WorkspaceAsset): void {
  if (!isCalendarDate(asset.placedInService) || asset.costCents <= 0) fail('INVALID_INPUT', 'Enter a valid service date and positive cost.');
  const acquired = asset.acquisitionDate;
  if (acquired && (!isCalendarDate(acquired) || acquired > asset.placedInService)) fail('INVALID_INPUT', 'Check the acquisition date.');
  if (asset.activity === 'schedule-e') validatePropertyLink(workspace, asset);
}

function validatePropertyLink(workspace: ReturnWorkspace, asset: WorkspaceAsset): void {
  const property = workspace.individual.scheduleEProperties.find((p) => p.propertyAddress === asset.propertyId);
  if (!property || property.manualDepreciationCents) fail('INVALID_INPUT', 'Choose a rental property without manual depreciation.');
}

function sellRegisteredAsset(workspace: ReturnWorkspace, id: string, input: DispositionDollarInput): ReturnWorkspace {
  const asset = workspace.assets.find((item) => item.assetId === id);
  if (!asset || asset.disposed) fail('INVALID_INPUT', 'Choose an unsold asset.');
  const dateSold = readText(input.dateSold);
  if (!isCalendarDate(dateSold) || dateSold < asset.placedInService || !dateSold.startsWith(String(workspace.taxYear))) {
    fail('INVALID_INPUT', 'Enter the sale date in the return year, on or after placement in service.');
  }
  const assets = workspace.assets.map((a) => a === asset ? { ...a, disposed: true, dateSold } : a);
  const schedule = assetDepreciationSchedule({ ...workspace, assets });
  const current = schedule.find(({ asset: a }) => a.assetId === id)?.computed.totalCents ?? 0;
  const row: WorkspaceDisposition = {
    assetId: id, dispositionId: 'disp-' + String(workspace.dispositions.length + 1),
    description: asset.description, dateSold, costCents: asset.costCents,
    proceedsCents: parseDollarAmountToCents(input.proceeds, 'proceeds'),
    accumulatedDepreciationCents: asset.priorAccumulatedCents + current,
  };
  return stamp({ ...workspace, assets, dispositions: [...workspace.dispositions, row] }, 'edit', 'Form 4797 registered asset sale');
}

/** Add a Form 4797 disposition. */
export function addDisposition(workspace: ReturnWorkspace, input: DispositionDollarInput): ReturnWorkspace {
  const id = readText(input.assetId);
  if (id) return sellRegisteredAsset(workspace, id, input);
  const row: WorkspaceDisposition = {
    dispositionId: `disp-${String(workspace.dispositions.length + 1)}`,
    description: sanitizeText(readText(input.description, 'Disposition')),
    dateSold: sanitizeText(readText(input.dateSold, `${String(workspace.taxYear)}-12-31`)),
    proceedsCents: parseDollarAmountToCents(input.proceeds, 'proceeds'),
    costCents: parseDollarAmountToCents(input.cost, 'cost'),
    accumulatedDepreciationCents: parseDollarAmountToCents(input.accumulated, 'accumulated depreciation'),
  };
  return stamp({ ...workspace, dispositions: [...workspace.dispositions, row] }, 'edit', 'Form 4797');
}
