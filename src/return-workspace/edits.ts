/**
 * Apply ordinary dollar and identity edits from the form screens onto the working return.
 */
import { isCalendarDate } from '../core/identity.ts';
import { rentalShare } from '../federal/rental-assets.ts';
import { sumCents } from '../core/money.ts';
import { allocateRentalCash } from './rental-expenses.ts';
import { assetDepreciationSchedule, refreshRegisteredSales } from './business-assets.ts';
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

/** A blank prior loss retains the rollover amount. Only a deliberate zero clears it. */
export function readSuspendedLoss(value: unknown, carried: number): number {
  if (value === undefined || (typeof value === 'string' && !value.trim())) return carried;
  const cents = parseDollarAmountToCents(value, 'suspended PAL');
  if (cents < 0) fail('INVALID_INPUT', 'Enter the suspended passive loss as a positive amount.');
  return cents;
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
  readonly nondeductible?: unknown;
  readonly draws?: unknown;
}): ReturnWorkspace {
  const expenseDetail = {
    otherCents: parseDollarAmountToCents(input.operatingExpenses, 'expenses'),
    mealsCents: parseDollarAmountToCents(input.meals, 'meals'),
    giftsCents: parseDollarAmountToCents(input.gifts, 'gifts'),
    interestCents: parseDollarAmountToCents(input.interest, 'interest'),
    rentCents: parseDollarAmountToCents(input.rent, 'rent'),
    nondeductibleCents: parseDollarAmountToCents(input.nondeductible, 'nondeductible expenses'),
    drawsCents: parseDollarAmountToCents(input.draws, 'draws and personal charges'),
  };
  const { otherCents, mealsCents, giftsCents, interestCents, rentCents } = expenseDetail;
  const previous = workspace.individual.scheduleC[0];
  return stamp({
    ...workspace,
    individual: {
      ...workspace.individual,
      estimatedTaxPaymentsCents: parseDollarAmountToCents(input.estimatedPayments, 'estimated payments'),
      scheduleC: [{
        ...previous,
        businessName: sanitizeText(input.businessName) || 'Schedule C business',
        principalBusinessCode: previous?.principalBusinessCode ?? '999999',
        grossReceiptsCents: parseDollarAmountToCents(input.grossReceipts, 'gross receipts'),
        returnsAndAllowancesCents: parseDollarAmountToCents(input.returnsAndAllowances, 'returns'),
        expenseDetail,
        operatingExpensesCents: sumCents([otherCents, mealsCents, giftsCents, interestCents, rentCents]),
      }],
    },
  }, 'edit', 'Schedule C');
}

type ScheduleEPropertyInput = ReturnWorkspace['individual']['scheduleEProperties'][number];

interface PropertyInput {
  readonly originalAddress?: unknown;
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
  readonly draws?: unknown;
}

function propertyAmounts(input: PropertyInput): ScheduleEPropertyInput {
  const usage = { rentalDays: Number(input.rentalDays ?? 0), personalDays: Number(input.personalDays ?? 0) };
  const manualDepreciationCents = parseDollarAmountToCents(input.depreciation, 'depreciation');
  const cashExpenses = {
    sharedCents: parseDollarAmountToCents(input.expenses, 'shared expenses'),
    mortgageInterestCents: parseDollarAmountToCents(input.mortgageInterest, 'mortgage interest'),
    taxesInsuranceCents: parseDollarAmountToCents(input.taxesInsurance, 'taxes and insurance'),
    directCents: parseDollarAmountToCents(input.directExpenses, 'rental-only expenses'),
    drawsCents: parseDollarAmountToCents(input.draws, 'draws and personal charges'),
  };
  const cash = allocateRentalCash(cashExpenses, usage);
  return {
    propertyAddress: sanitizeText(input.propertyAddress),
    rentsReceivedCents: parseDollarAmountToCents(input.rents, 'rents'),
    expensesCents: sumCents([cash.deductibleCents, rentalShare(manualDepreciationCents, usage)]),
    ...usage, manualDepreciationCents, cashExpenses,
    passiveActivity: input.passive,
    activeParticipation: input.passive && (input.activeParticipation ?? true),
  };
}

function propertyIndex(rows: readonly ScheduleEPropertyInput[], original: unknown, address: string) {
  if (!address) fail('INVALID_INPUT', 'Enter a rental property address.');
  const previous = original === undefined ? address : readText(original);
  const index = rows.findIndex(row => row.propertyAddress === previous);
  if (original && index < 0) fail('INVALID_INPUT', 'Select the property again before saving.');
  if (address !== previous && rows.some(row => row.propertyAddress === address)) {
    fail('INVALID_INPUT', 'This address is already in use. Select the saved property to edit it.');
  }
  return index;
}

/** Keep the property order and its linked register entries when correcting an address. */
export function upsertScheduleEProperty(workspace: ReturnWorkspace, input: PropertyInput): ReturnWorkspace {
  const next = propertyAmounts(input);
  const rows = [...workspace.individual.scheduleEProperties];
  const index = propertyIndex(rows, input.originalAddress, next.propertyAddress);
  const old = rows[index]?.propertyAddress;
  rows[index < 0 ? rows.length : index] = next;
  const assets = workspace.assets.map(asset => {
    if (asset.activity !== 'schedule-e' || asset.propertyId !== old) return asset;
    if (next.manualDepreciationCents && !asset.deferDepreciation) {
      fail('INVALID_INPUT', 'Leave depreciation blank for a property with registered depreciation.');
    }
    return { ...asset, propertyId: next.propertyAddress };
  });
  return stamp({
    ...workspace, assets,
    individual: { ...workspace.individual, scheduleEProperties: rows },
  }, 'edit', 'Schedule E');
}

/** Add a W-2 from dollar boxes. */
export function addW2(workspace: ReturnWorkspace, input: {
  readonly employerName: string;
  readonly wages: unknown;
  readonly federalWithheld: unknown;
  readonly editIndex?: string;
}): ReturnWorkspace {
  const rows = [...workspace.individual.w2s];
  const index = input.editIndex ? Number(input.editIndex) : rows.length;
  if (input.editIndex && (!Number.isSafeInteger(index) || !rows[index])) fail('INVALID_INPUT', 'Choose a W-2 on this return.');
  const wagesCents = parseDollarAmountToCents(input.wages, 'W-2 wages');
  const previous = rows[index];
  rows[index] = {
    ...previous,
    employerName: sanitizeText(input.employerName) || 'Employer',
    employerEin: previous?.employerEin ?? '',
    wagesCents,
    federalWithheldCents: parseDollarAmountToCents(input.federalWithheld, 'W-2 withholding'),
    socialSecurityWagesCents: wagesCents,
    medicareWagesCents: wagesCents,
  };
  return stamp({ ...workspace, individual: { ...workspace.individual, w2s: rows } }, 'edit', 'W-2');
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
  const schedule = assetDepreciationSchedule(next);
  return stamp(refreshRegisteredSales(next, schedule), 'edit', 'Form 4562 asset');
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
  if (asset.placedInService > `${workspace.taxYear}-12-31`) fail('INVALID_INPUT', 'Service cannot begin after the return year.');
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
  const row: WorkspaceDisposition = {
    assetId: id, dispositionId: 'disp-' + String(workspace.dispositions.length + 1),
    description: asset.description, dateSold, costCents: asset.costCents,
    proceedsCents: parseDollarAmountToCents(input.proceeds, 'proceeds'),
    accumulatedDepreciationCents: asset.priorAccumulatedCents,
  };
  const next = { ...workspace, assets, dispositions: [...workspace.dispositions, row] };
  return stamp(refreshRegisteredSales(next), 'edit', 'Form 4797 registered asset sale');
}

/** Add a Form 4797 disposition. */
export function addDisposition(workspace: ReturnWorkspace, input: DispositionDollarInput): ReturnWorkspace {
  const id = readText(input.assetId);
  if (id) return sellRegisteredAsset(workspace, id, input);
  const dateSold = sanitizeText(readText(input.dateSold));
  if (!isCalendarDate(dateSold) || !dateSold.startsWith(String(workspace.taxYear))) {
    fail('INVALID_INPUT', 'Enter a valid sale date in the return year.');
  }
  const row: WorkspaceDisposition = {
    dispositionId: `disp-${String(workspace.dispositions.length + 1)}`,
    description: sanitizeText(readText(input.description, 'Disposition')),
    dateSold,
    proceedsCents: parseDollarAmountToCents(input.proceeds, 'proceeds'),
    costCents: parseDollarAmountToCents(input.cost, 'cost'),
    accumulatedDepreciationCents: parseDollarAmountToCents(input.accumulated, 'accumulated depreciation'),
  };
  return stamp({ ...workspace, dispositions: [...workspace.dispositions, row] }, 'edit', 'Form 4797');
}
