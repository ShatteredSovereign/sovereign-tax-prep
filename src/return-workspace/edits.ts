/**
 * Apply ordinary dollar and identity edits from the form screens onto the working return.
 */
import { editSale, type DispositionDollarInput } from './sale-edits.ts';
import { rentalKey, rentalShare, validateRentalUse } from '../federal/rental-assets.ts';
import { sumCents } from '../core/money.ts';
import { allocateRentalCash } from './rental-expenses.ts';
import { editRegister, type AssetDollarInput } from './asset-edits.ts';
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { wageEditVersions, wageStatement, type W2Dollars } from './wage-edits.ts';
import type { ReturnWorkspace } from './types.ts';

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
  if (value === null) fail('INVALID_INPUT', 'Enter zero to clear a suspended loss or leave it blank to retain it.');
  if (typeof value === 'string' && !/\d/.test(value)) fail('INVALID_INPUT', 'Enter a suspended loss amount or leave the field blank.');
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

function asStatus(raw: string): ReturnWorkspace['individual']['filingStatus'] {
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
  if (key === 'retainedEarningsAdjustmentCents') {
    fail('INVALID_INPUT', 'Enter a retained earnings adjustment with its explanation on the business workpaper.');
  }
  const cents = parseDollarAmountToCents(value, field);
  return stamp({ ...workspace, business: { ...workspace.business, [key]: cents } }, 'edit', field);
}

function editIndividualCents(workspace: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  const key = field.slice('individual.'.length);
  const cents = parseDollarAmountToCents(value, field);
  return stamp({ ...workspace, individual: { ...workspace.individual, [key]: cents } }, 'edit', field);
}

function editBusinessText(workspace: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  if (field.startsWith('business.address.')) return editBusinessAddress(workspace, field, value);
  const key = field === 'business.ein' ? 'ein' : 'entityName';
  return stamp({ ...workspace, business: { ...workspace.business, [key]: readText(value) } }, 'edit', field);
}

/** Each named field is optional for older returns and partial identity edits. */
export const BUSINESS_ADDRESS_FIELDS = ['line1', 'line2', 'city', 'state', 'postalCode', 'country'].map(key => 'business.address.' + key);

function editBusinessAddress(ws: ReturnWorkspace, field: string, value: unknown): ReturnWorkspace {
  const key = field.slice('business.address.'.length);
  if (ws.form === '1040' || !BUSINESS_ADDRESS_FIELDS.includes(field)) {
    fail('INVALID_INPUT', 'Unknown business address field.');
  }
  const address = { ...ws.business.address, [key]: sanitizeText(readText(value)) };
  return stamp({ ...ws, business: { ...ws.business, address } }, 'edit', field);
}

function isBusinessText(field: string): boolean {
  return field === 'business.entityName' || field === 'business.ein' || field.startsWith('business.address.');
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
  readonly rentalId?: unknown;
  readonly stayCount?: unknown;
  readonly participationEvidence?: unknown;
  readonly participationReviewed?: unknown;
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

function dayCount(value: unknown) {
  if (value === undefined || (typeof value === 'string' && !value.trim())) return undefined;
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value);
  fail('INVALID_INPUT', 'Enter days and stays as whole numbers.');
}

/** Net owner transfers are memo amounts. Personal-use costs are reconciled independently. */
function rentalDraws(value: unknown) {
  if (value === undefined || (typeof value === 'string' && !value.trim())) return undefined;
  if (value === null || (typeof value === 'string' && !/\d/.test(value))) fail('INVALID_INPUT', 'Enter a draw amount, zero, or leave it blank.');
  return parseDollarAmountToCents(value, 'owner draws and personal charges');
}

/** Save the inclusive annual statement amount without applying it to rental expenses. */
export function saveRentalDraws(workspace: ReturnWorkspace, body: { readonly total?: unknown }): ReturnWorkspace {
  if (workspace.form !== '1040' || typeof body['total'] !== 'string') fail('INVALID_INPUT', 'Enter the total on Schedule E.');
  const rentalDrawsTotalCents = rentalDraws(body['total']);
  const individual = { ...workspace.individual, rentalDrawsTotalCents };
  return stamp({ ...workspace, individual }, 'edit', 'Schedule E portfolio draws');
}

function propertyAmounts(input: PropertyInput, year: number): ScheduleEPropertyInput {
  const draws = rentalDraws(input.draws);
  const usage = { rentalDays: dayCount(input.rentalDays) ?? 0, personalDays: dayCount(input.personalDays) ?? 0, stayCount: dayCount(input.stayCount) };
  validateRentalUse(usage, year);
  const manualDepreciationCents = parseDollarAmountToCents(input.depreciation, 'depreciation');
  const cashExpenses = {
    sharedCents: parseDollarAmountToCents(input.expenses, 'shared expenses'),
    mortgageInterestCents: parseDollarAmountToCents(input.mortgageInterest, 'mortgage interest'),
    taxesInsuranceCents: parseDollarAmountToCents(input.taxesInsurance, 'taxes and insurance'),
    directCents: parseDollarAmountToCents(input.directExpenses, 'rental-only expenses'),
    drawsCents: draws ?? 0, drawsEntered: draws !== undefined,
  };
  const cash = allocateRentalCash(cashExpenses, usage);
  return {
    propertyAddress: sanitizeText(input.propertyAddress),
    rentsReceivedCents: parseDollarAmountToCents(input.rents, 'rents'),
    expensesCents: sumCents([cash.deductibleCents, rentalShare(manualDepreciationCents, usage)]),
    ...usage, manualDepreciationCents, cashExpenses,
    participationEvidence: sanitizeText(readText(input.participationEvidence)) || undefined,
    passiveActivity: input.passive,
    activeParticipation: input.passive && (input.activeParticipation ?? true),
  };
}

function priorRentalFields(previous: ScheduleEPropertyInput | undefined, reviewed: unknown) {
  if (!previous) return {};
  return {
    priorActiveRentalLossCents: previous.priorActiveRentalLossCents,
    priorOtherRentalLossCents: previous.priorOtherRentalLossCents,
    participationReviewPending: previous.participationReviewPending && reviewed !== true ? true : undefined,
  };
}

function linkProperty(workspace: ReturnWorkspace, next: ScheduleEPropertyInput, input: PropertyInput, index: number) {
  const rows = workspace.individual.scheduleEProperties;
  const previous = rows[index];
  if (input.rentalId && input.rentalId !== previous?.rentalId) {
    fail('INVALID_INPUT', 'Select the saved property again before changing it.');
  }
  const rentalId = previous ? rentalKey(previous, index) : 'rental-' + String(workspace.taxYear) + '-' + String(rows.length + 1);
  if (rows.some((row, i) => i !== index && rentalKey(row, i) === rentalId)) {
    fail('INVALID_INPUT', 'Review duplicate property links on Schedule E.');
  }
  return { ...next, rentalId, ...priorRentalFields(previous, input.participationReviewed) };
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
  const next = propertyAmounts(input, workspace.taxYear);
  const rows = [...workspace.individual.scheduleEProperties];
  const index = propertyIndex(rows, input.originalAddress, next.propertyAddress);
  const old = rows[index]?.propertyAddress;
  rows[index < 0 ? rows.length : index] = linkProperty(workspace, next, input, index);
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
export function addW2(workspace: ReturnWorkspace, input: W2Dollars): ReturnWorkspace {
  const rows = [...workspace.individual.w2s];
  const index = input.editIndex ? Number(input.editIndex) : rows.length;
  if (input.editIndex && (!Number.isSafeInteger(index) || !rows[index])) fail('INVALID_INPUT', 'Choose a W-2 on this return.');
  const next = wageStatement(input, rows[index]);
  const wageEdits = wageEditVersions(workspace.individual.wageEdits, index, rows[index], next);
  rows[index] = next;
  return stamp({ ...workspace, individual: { ...workspace.individual, w2s: rows, wageEdits } }, 'edit', 'W-2');
}

export type { AssetDollarInput } from './asset-edits.ts';

/** The same action accepts corrections and deliberate duplicate purchases. */
export function addAsset(workspace: ReturnWorkspace, input: AssetDollarInput): ReturnWorkspace {
  const next = editRegister(workspace, input);
  const change = input.removeAsset ? 'Remove' : input.editAsset ? 'Edit' : 'Add';
  return stamp(next, 'edit', change + ' Form 4562 asset');
}

export type { DispositionDollarInput } from './sale-edits.ts';
export { reverseDisposition } from './sale-edits.ts';

/** Enter a sale or correct a saved sale without creating another disposition. */
export function addDisposition(workspace: ReturnWorkspace, input: DispositionDollarInput): ReturnWorkspace {
  return stamp(editSale(workspace, input), 'edit', input.editDisposition ? 'Edit Form 4797 sale' : 'Add Form 4797 sale');
}
