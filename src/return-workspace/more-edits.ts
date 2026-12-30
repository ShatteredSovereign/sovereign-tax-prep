/**
 * Additional working-return edits: owners, Schedule L, 6781, 8582, staking, RSUs, opening lots.
 */
import { saveOpeningLot } from './opening-lots.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { contractInput, investmentEntries, type InvestmentIncomeInput } from './investment-entries.ts';
import { BALANCE_SHEET } from '../federal/schedule-l-lines.ts';
import { computeScheduleLColumn } from '../federal/schedule-l.ts';
import { fail } from '../core/errors.ts';
import { saveOwner, type OwnerDollarInput } from './owner-fields.ts';
import type { ScheduleLColumnInput } from '../federal/business-types.ts';
import { readFlag, readSuspendedLoss, readText } from './edits.ts';
import type { ReturnWorkspace, WorkspaceLot } from './types.ts';

function stamp(workspace: ReturnWorkspace, detail: string): ReturnWorkspace {
  return {
    ...workspace,
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail }],
  };
}

/** Save a new or edited shareholder or partner. */
export function addOwner(workspace: ReturnWorkspace, input: OwnerDollarInput): ReturnWorkspace {
  return stamp(saveOwner(workspace, input), 'owner');
}

/** Beginning or ending Schedule L amounts entered in dollars. */
export type ScheduleLDollarInput = Readonly<Record<string, unknown>>;

function balanceValue(input: ScheduleLDollarInput, name: string) {
  const raw = name === 'partnersCapital' ? input[name] ?? input['retainedEarnings'] : input[name];
  if (raw === null) fail('INVALID_INPUT', 'Enter a dollar amount on Schedule L.');
  if (typeof raw !== 'string') return raw;
  if (!raw.trim()) return;
  if (!/\d/.test(raw)) fail('INVALID_INPUT', 'Enter a dollar amount on Schedule L.');
  return raw;
}

/** Store entered lines only. The federal calculation derives both totals from the details. */
function scheduleLFromDollars(input: ScheduleLDollarInput, partnership: boolean): ScheduleLColumnInput {
  const values: Partial<Record<keyof ScheduleLColumnInput, number>> = {};
  for (const [corporate, partner, key, name] of BALANCE_SHEET) {
    const line = partnership ? partner : corporate;
    if (!line) continue;
    const value = balanceValue(input, name);
    if (value !== undefined) values[key] = parseDollarAmountToCents(value, `Schedule L line ${line}`);
  }
  if (!Object.keys(values).length) fail('INVALID_INPUT', 'Enter Schedule L balances. Use 0 only for a confirmed zero.');
  computeScheduleLColumn(values, 'Schedule L');
  return values;
}

/** Save beginning or ending Schedule L from dollar fields. */
export function saveScheduleL(workspace: ReturnWorkspace, column: 'beginning' | 'ending', input: ScheduleLDollarInput): ReturnWorkspace {
  const columnInput = scheduleLFromDollars(input, workspace.form === '1065');
  const business = column === 'beginning'
    ? { ...workspace.business, scheduleLBeginning: columnInput }
    : { ...workspace.business, scheduleLEnding: columnInput };
  return stamp({ ...workspace, business }, `Schedule L ${column}`);
}

/** Support amounts for Forms 6781 and 8582 and Schedule M-2. */
export interface SupportDollarInput {
  readonly section1256?: unknown;
  readonly suspendedPal?: unknown;
  readonly priorActiveRentals?: unknown;
  readonly priorK1Pal?: unknown;
  readonly livedApart?: unknown;
  readonly magi?: unknown;
  readonly otherIncome?: unknown;
  readonly beginningAaa?: unknown;
  readonly aep?: unknown;
  readonly distributions?: unknown;
  readonly nondeductible?: unknown;
}

type Rental = ReturnWorkspace['individual']['scheduleEProperties'][number];

function allocatedLoss(input: unknown, saved: number | undefined) {
  if (typeof input !== 'string') fail('INVALID_INPUT', 'Enter the prior loss in dollars.');
  return readSuspendedLoss(input, saved ?? 0) || undefined;
}

interface RentalAssignment {
  readonly rentalId?: unknown;
  readonly amount?: unknown;
  readonly otherAmount?: unknown;
  readonly savedActive?: unknown;
  readonly savedOther?: unknown;
}

function staleAssignment(fields: RentalAssignment, p: Rental) {
  const active = p.priorActiveRentalLossCents ?? 0;
  const other = p.priorOtherRentalLossCents ?? 0;
  return (fields.rentalId !== undefined && fields.rentalId !== p.rentalId) ||
    (fields.savedActive !== undefined && fields.savedActive !== active) ||
    (fields.savedOther !== undefined && fields.savedOther !== other);
}

function priorAllocation(entry: unknown, p: Rental): Rental {
  if (!entry || typeof entry !== 'object' || !('propertyAddress' in entry) || entry.propertyAddress !== p.propertyAddress) {
    fail('INVALID_INPUT', 'The rentals changed. Review the property list before saving Form 8582.');
  }
  const fields = entry as RentalAssignment;
  if (staleAssignment(fields, p)) {
    fail('INVALID_INPUT', 'The property link or prior amounts changed. Review the saved rental losses.');
  }
  return {
    ...p, priorActiveRentalLossCents: allocatedLoss(fields.amount, p.priorActiveRentalLossCents),
    priorOtherRentalLossCents: allocatedLoss(fields.otherAmount === undefined ? '' : fields.otherAmount, p.priorOtherRentalLossCents),
  };
}

function assignedRentals(ws: ReturnWorkspace, raw: unknown, total: number) {
  const properties = ws.individual.scheduleEProperties;
  if (raw !== undefined && (!Array.isArray(raw) || raw.length !== properties.length)) {
    fail('INVALID_INPUT', 'Review the prior losses for each saved rental property.');
  }
  const selected = raw === undefined ? properties : properties.map((p, index) => priorAllocation(raw[index], p));
  const assigned = selected.reduce((sum, p) => sum + (p.priorActiveRentalLossCents ?? 0) + (p.priorOtherRentalLossCents ?? 0), 0);
  if (assigned > total) fail('INVALID_INPUT', 'Prior rental and K-1 losses exceed total suspended losses. Review the amounts.');
  return selected;
}

function enteredMagi(raw: unknown, prior: number | undefined) {
  if (raw === undefined) return prior;
  if (typeof raw === 'string' && !raw.trim()) return undefined;
  if (typeof raw === 'string' && !/\d/.test(raw)) fail('INVALID_INPUT', 'Enter a signed MAGI or leave it blank to calculate.');
  return parseDollarAmountToCents(raw, 'MAGI');
}

function passiveAmounts(workspace: ReturnWorkspace, input: SupportDollarInput) {
  const fields = [input.suspendedPal, input.magi, input.priorActiveRentals, input.priorK1Pal, input.livedApart];
  if (fields.every(value => value === undefined)) return {};
  const { form8582, passiveActivityLossCarryforwardCents } = workspace.individual;
  const priorYearSuspendedLossCents = readSuspendedLoss(input.suspendedPal, passiveActivityLossCarryforwardCents);
  const priorK1LossCents = readSuspendedLoss(input.priorK1Pal, form8582?.priorK1LossCents ?? 0);
  const magiCents = enteredMagi(input.magi, form8582?.magiCents);
  const marriedFilingSeparatelyLivedApart = input.livedApart === undefined
    ? form8582?.marriedFilingSeparatelyLivedApart : readFlag(input.livedApart);
  return {
    passiveActivityLossCarryforwardCents: priorYearSuspendedLossCents,
    scheduleEProperties: assignedRentals(workspace, input.priorActiveRentals, priorYearSuspendedLossCents - priorK1LossCents),
    form8582: { ...form8582, priorYearSuspendedLossCents, priorK1LossCents, magiCents, marriedFilingSeparatelyLivedApart },
  };
}

/** Save Form 6781, Form 8582, and Schedule M-2 beginning balances. */
export function saveSupportAmounts(workspace: ReturnWorkspace, input: SupportDollarInput): ReturnWorkspace {
  const individual = {
    ...workspace.individual,
    form6781: contractInput(input.section1256, workspace.individual.form6781),
    ...passiveAmounts(workspace, input),
    otherIncomeCents: input.otherIncome === undefined ? workspace.individual.otherIncomeCents : parseDollarAmountToCents(input.otherIncome, 'other income'),
  };
  const business = {
    ...workspace.business,
    scheduleM2: {
      beginningAaaCents: parseDollarAmountToCents(input.beginningAaa, 'beginning AAA'),
      accumulatedEarningsAndProfitsCents: parseDollarAmountToCents(input.aep, 'AE&P'),
    },
    distributionsCents: parseDollarAmountToCents(input.distributions, 'distributions'),
    nondeductibleExpensesCents: parseDollarAmountToCents(input.nondeductible, 'nondeductible'),
  };
  return stamp({ ...workspace, individual, business }, 'support amounts');
}

/** Opening lot fields entered in dollars. */
export interface OpeningLotInput {
  readonly editLot?: string;
  readonly allowDuplicate?: unknown;
  readonly accountId?: unknown;
  readonly symbol?: unknown;
  readonly quantity?: unknown;
  readonly dateAcquired?: unknown;
  readonly cost?: unknown;
  readonly ira?: unknown;
}

function openingBasis(raw: unknown, ira: boolean): number | null {
  if (ira && (raw === undefined || (typeof raw === 'string' && raw.trim() === ''))) return null;
  const value = typeof raw === 'number' ? String(raw) : readText(raw);
  if (!/\d/.test(value)) fail('INVALID_INPUT', 'Enter the opening lot cost basis. Enter 0 for zero basis.');
  return parseDollarAmountToCents(value, 'lot cost');
}

/** Add an opening tax lot. */
export function addOpeningLot(workspace: ReturnWorkspace, input: OpeningLotInput): ReturnWorkspace {
  if (input.ira !== undefined && typeof input.ira !== 'boolean') fail('INVALID_INPUT', 'Choose whether this is an IRA lot.');
  const lot: WorkspaceLot = {
    lotId: input.editLot ?? '',
    accountId: readText(input.accountId),
    symbol: readText(input.symbol),
    quantity: readText(input.quantity),
    dateAcquired: readText(input.dateAcquired),
    costCents: openingBasis(input.cost, input.ira === true),
    ira: readFlag(input.ira),
  };
  const allowDuplicate = readFlag(input.allowDuplicate);
  const lots = saveOpeningLot(workspace, lot, input.editLot, allowDuplicate);
  return stamp({ ...workspace, lots }, allowDuplicate ? 'opening lot (intentional duplicate allowed)' : 'opening lot');
}

export type { InvestmentIncomeInput } from './investment-entries.ts';

/** Save a vest, a staking receipt and its basis, or a year-specific contracts amount. */
export function addInvestmentIncome(workspace: ReturnWorkspace, input: InvestmentIncomeInput): ReturnWorkspace {
  const { lots, stakingRewards, rsuVests } = investmentEntries(workspace, input);
  return stamp({
    ...workspace,
    lots,
    individual: {
      ...workspace.individual,
      form6781: contractInput(input.section1256, workspace.individual.form6781),
      filing4952: input.filing4952 === undefined ? workspace.individual.filing4952 : input.filing4952 === true,
      stakingRewards,
      rsuVests,
    },
  }, 'investment income');
}
