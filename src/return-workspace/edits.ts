/**
 * Apply ordinary dollar and identity edits from the form screens onto the working return.
 */
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import { readFlag, readText } from './read.ts';
import type { ReturnWorkspace, WorkspaceAsset, WorkspaceDisposition } from './types.ts';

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
}): ReturnWorkspace {
  return stamp({
    ...workspace,
    individual: {
      ...workspace.individual,
      scheduleC: [{
        businessName: sanitizeText(input.businessName) || 'Schedule C business',
        principalBusinessCode: '999999',
        grossReceiptsCents: parseDollarAmountToCents(input.grossReceipts, 'gross receipts'),
        returnsAndAllowancesCents: parseDollarAmountToCents(input.returnsAndAllowances, 'returns'),
        operatingExpensesCents: parseDollarAmountToCents(input.operatingExpenses, 'expenses'),
      }],
    },
  }, 'edit', 'Schedule C');
}

/** Add or replace a Schedule E property. */
export function upsertScheduleEProperty(workspace: ReturnWorkspace, input: {
  readonly propertyAddress: string;
  readonly rents: unknown;
  readonly expenses: unknown;
  readonly passive: boolean;
}): ReturnWorkspace {
  const next = {
    propertyAddress: sanitizeText(input.propertyAddress) || 'Rental property',
    rentsReceivedCents: parseDollarAmountToCents(input.rents, 'rents'),
    expensesCents: parseDollarAmountToCents(input.expenses, 'expenses'),
    passiveActivity: input.passive,
    activeParticipation: input.passive,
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

function assetActivity(workspace: ReturnWorkspace, input: Record<string, unknown>): WorkspaceAsset['activity'] {
  if (workspace.form !== '1040') return 'business';
  return readText(input['activity']) === 'schedule-e' ? 'schedule-e' : 'schedule-c';
}

/** Add a Form 4562 asset. */
export function addAsset(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace {
  const asset: WorkspaceAsset = {
    assetId: `asset-${String(workspace.assets.length + 1)}`,
    description: sanitizeText(readText(input['description'], 'Asset')),
    placedInService: sanitizeText(readText(input['placedInService'], `${String(workspace.taxYear)}-01-01`)),
    costCents: parseDollarAmountToCents(input['cost'], 'asset cost'),
    recoveryYears: asLife(input['recoveryYears']),
    section179Cents: parseDollarAmountToCents(input['section179'], 'section 179'),
    electOutOfBonus: readFlag(input['electOutOfBonus']),
    activity: assetActivity(workspace, input),
    propertyId: sanitizeText(readText(input['propertyId'])),
    priorAccumulatedCents: parseDollarAmountToCents(input['priorAccumulated'], 'prior depreciation'),
    disposed: false,
  };
  return stamp({ ...workspace, assets: [...workspace.assets, asset] }, 'edit', 'Form 4562 asset');
}

/** Add a Form 4797 disposition. */
export function addDisposition(workspace: ReturnWorkspace, input: Record<string, unknown>): ReturnWorkspace {
  const row: WorkspaceDisposition = {
    dispositionId: `disp-${String(workspace.dispositions.length + 1)}`,
    description: sanitizeText(readText(input['description'], 'Disposition')),
    dateSold: sanitizeText(readText(input['dateSold'], `${String(workspace.taxYear)}-12-31`)),
    proceedsCents: parseDollarAmountToCents(input['proceeds'], 'proceeds'),
    costCents: parseDollarAmountToCents(input['cost'], 'cost'),
    accumulatedDepreciationCents: parseDollarAmountToCents(input['accumulated'], 'accumulated depreciation'),
  };
  return stamp({ ...workspace, dispositions: [...workspace.dispositions, row] }, 'edit', 'Form 4797');
}
