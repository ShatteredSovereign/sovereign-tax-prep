/**
 * HTTP routes for the live working return: start, edit, import, roll forward, compute.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { newActivityRows } from '../activity/statements.ts';
import { computeReturnWorkspace } from '../return-workspace/compute.ts';
import { saveBusinessAmounts, saveOfficers, selectOwner } from '../return-workspace/business-fields.ts';
import { workingReturnFromHandoffBody } from './handoff-routes.ts';
import {
  addAsset,
  addDisposition,
  reverseDisposition,
  saveSection1231,
  addInvestmentIncome,
  addOpeningLot,
  addOwner,
  addW2,
  BUSINESS_ADDRESS_FIELDS,
  applyOpeningRefresh,
  previewOpeningRefresh,
  applyPriorYearTakeover,
  applyWorkspaceField,
  emptyReturnWorkspace,
  workspaceReview,
  parseActivityCsv,
  readText,
  rollForwardWorkspace,
  saveCustodialCash,
  saveCapitalReview,
  saveIndividualK1,
  saveInvestmentAdjustments,
  saveItemized,
  saveSelfEmployed,
  saveScheduleL,
  saveSupportAmounts,
  summarizeActivityImport,
  upsertScheduleC,
  saveRentalDraws,
  upsertScheduleEProperty,
} from '../return-workspace/actions.ts';
import { changeReturnYear, checkedReturn, loadReturnWorkspace, openSavedYear, readSavedYear, reopenReturn, saveReturnWorkspace, startSavedReturn } from '../return-workspace/store.ts';
import type { PriorYearTakeover, ReturnFormKind, ReturnWorkspace } from '../return-workspace/types.ts';
import type { CoreRouteDeps } from './compute-routes.ts';

const HTTP_OK = 200;

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;
type ActionFn = (workspace: ReturnWorkspace, body: Record<string, unknown>) => ReturnWorkspace;

function asForm(raw: unknown): ReturnFormKind {
  if (raw === '1040' || raw === '1120-S' || raw === '1065' || raw === '1120') return raw;
  fail('INVALID_INPUT', 'Return form must be 1040, 1120-S, 1065, or 1120.');
}

const YEAR_2024 = 2024;
const YEAR_2025 = 2025;
const YEAR_2026 = 2026;

function asYear(raw: unknown): ReturnWorkspace['taxYear'] {
  const year = Number(raw ?? YEAR_2025);
  if (year === YEAR_2024 || year === YEAR_2025 || year === YEAR_2026) return year;
  fail('INVALID_INPUT', 'Tax year must be 2024, 2025, or 2026.');
}

function requireWorkspace(dataDir: string, body: Record<string, unknown>): ReturnWorkspace {
  const loaded = checkedReturn(dataDir, body['context']);
  if (loaded === null) fail('INVALID_INPUT', 'Start a return before editing.');
  return loaded;
}

function snapshot(workspace: ReturnWorkspace): Record<string, unknown> {
  const computed = computeReturnWorkspace(workspace);
  return { loaded: true, workspace: workspaceReview(workspace, computed.result !== null), tieOut: computed.tieOut, result: computed.result };
}

function persist(dataDir: string, workspace: ReturnWorkspace, deps: CoreRouteDeps, res: ServerResponse): void {
  const response = snapshot(workspace);
  saveReturnWorkspace(dataDir, workspace);
  deps.sendJson(res, HTTP_OK, response);
}

function saveIdentity(ws: ReturnWorkspace, body: Record<string, unknown>): ReturnWorkspace {
  const fields = ws.form === '1040'
    ? ['firstName', 'lastName', 'ssn', 'streetAddress', 'city', 'state', 'zip'].map((key) => 'individual.taxpayer.' + key).concat('individual.filingStatus')
    : ['business.entityName', 'business.ein', ...BUSINESS_ADDRESS_FIELDS.filter((key) => Object.hasOwn(body, key))];
  return fields.reduce((next, field) => {
    if (typeof body[field] !== 'string') fail('INVALID_INPUT', 'Complete the identity workpaper before saving.');
    return applyWorkspaceField(next, field, body[field]);
  }, ws);
}

const ACTIONS: ReadonlyMap<string, ActionFn> = new Map<string, ActionFn>([
  ['identity', saveIdentity],
  ['individual-k1', saveIndividualK1],
  ['capital-review', saveCapitalReview],
  ['investment-adjustments', saveInvestmentAdjustments],
  ['schedule-a', saveItemized],
  ['self-employed', saveSelfEmployed],
  ['schedule-c', (ws, body) => upsertScheduleC(ws, {
    businessName: readText(body['businessName']),
    grossReceipts: body['grossReceipts'],
    returnsAndAllowances: body['returnsAndAllowances'],
    operatingExpenses: body['operatingExpenses'],
    meals: body['meals'] ?? '0',
    gifts: body['gifts'] ?? '0',
    interest: body['interest'] ?? '0',
    rent: body['rent'] ?? '0',
    estimatedPayments: body['estimatedPayments'] ?? '0',
    nondeductible: body['nondeductible'], draws: body['draws'],
  })],
  ['rental-draws', saveRentalDraws],
  ['schedule-e', (ws, body) => upsertScheduleEProperty(ws, {
    rentalId: body['rentalId'], stayCount: body['stayCount'], participationEvidence: body['participationEvidence'],
    participationReviewed: body['participationReviewed'],
    propertyAddress: readText(body['propertyAddress']),
    originalAddress: readText(body['originalAddress']), draws: body['draws'],
    rents: body['rents'],
    expenses: body['expenses'],
    mortgageInterest: body['mortgageInterest'] ?? '0',
    taxesInsurance: body['taxesInsurance'] ?? '0',
    depreciation: body['depreciation'] ?? '0',
    passive: body['passive'] !== false,
    activeParticipation: body['activeParticipation'] !== false,
    rentalDays: body['rentalDays'], personalDays: body['personalDays'], directExpenses: body['directExpenses'],
  })],
  ['w2', (ws, body) => addW2(ws, {
    employerName: readText(body['employerName']), editIndex: readText(body['editIndex']),
    wages: body['wages'],
    federalWithheld: body['federalWithheld'],
    socialSecurityWages: body['socialSecurityWages'], socialSecurityTips: body['socialSecurityTips'],
    medicareWages: body['medicareWages'], medicareWithheld: body['medicareWithheld'],
  })],
  ['asset', addAsset],
  ['disposition', addDisposition],
  ['reverse-disposition', reverseDisposition],
  ['section-1231', saveSection1231],
  ['owner', addOwner],
  ['select-owner', selectOwner],
  ['business', saveBusinessAmounts],
  ['officers', saveOfficers],
  ['schedule-l', (ws, body) => saveScheduleL(ws, body['column'] === 'beginning' ? 'beginning' : 'ending', body)],
  ['support', saveSupportAmounts],
  ['lot', addOpeningLot],
  ['custodial-cash', saveCustodialCash],
  ['invest', addInvestmentIncome],
]);

function handleGet(_req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const loaded = loadReturnWorkspace(dataDir);
  deps.sendJson(res, HTTP_OK, loaded === null ? { loaded: false } : snapshot(loaded));
  return Promise.resolve();
}

async function handleStart(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  checkedReturn(dataDir, body['context']);
  const next = emptyReturnWorkspace(asForm(body['form']), asYear(body['taxYear']));
  persist(dataDir, startSavedReturn(dataDir, next, readText(body['label'])), deps, res);
}

async function handleReopen(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  persist(dataDir, reopenReturn(dataDir, requireWorkspace(dataDir, body), readText(body['id'])), deps, res);
}

async function handleEdit(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const ws = requireWorkspace(dataDir, body);
  const field = readText(body['field']);
  const next = ws.form === '1120-S' && field === 'business.officerCompensationCents'
    ? saveBusinessAmounts(ws, { off: body['value'] }) : applyWorkspaceField(ws, field, body['value']);
  persist(dataDir, next, deps, res);
}

async function handleAction(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const action = readText(body['action']);
  const fn = ACTIONS.get(action);
  if (fn === undefined) fail('INVALID_INPUT', `Unknown return action "${action}".`);
  persist(dataDir, fn(requireWorkspace(dataDir, body), body), deps, res);
}

async function handleImportCsv(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const workspace = requireWorkspace(dataDir, body);
  const filename = readText(body['filename'], 'activity.csv');
  const parsed = newActivityRows(workspace, parseActivityCsv({
    text: readText(body['text']),
    filename,
    accountId: readText(body['accountId']),
    ira: body['ira'] === true,
  }));
  const next = {
    ...workspace,
    individual: {
      ...workspace.individual,
      forms1099B: parsed.lots.length > 0 ? [...workspace.individual.forms1099B, ...parsed.lots] : workspace.individual.forms1099B,
    },
    activity: [...workspace.activity, ...parsed.activity],
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'import-csv', detail: `Imported ${parsed.kind} from ${filename}.` }],
  };
  const response = { ...snapshot(next), importSummary: summarizeActivityImport(filename, parsed) };
  saveReturnWorkspace(dataDir, next);
  deps.sendJson(res, HTTP_OK, response);
}

async function handleHandoff(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  checkedReturn(dataDir, body['context']);
  persist(dataDir, startSavedReturn(dataDir, workingReturnFromHandoffBody(body)), deps, res);
}

async function handleRoll(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const ws = requireWorkspace(dataDir, body);
  if (ws.savedYears?.some((record) => record.taxYear === ws.taxYear + 1)) {
    fail('INVALID_INPUT', 'The next year already exists. Open the saved year to preserve its entries.');
  }
  persist(dataDir, changeReturnYear(dataDir, ws, rollForwardWorkspace(ws)), deps, res);
}

async function handleOpenYear(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const prior = requireWorkspace(dataDir, body);
  const year = asYear(body['taxYear']);
  if (year <= prior.taxYear) {
    persist(dataDir, openSavedYear(dataDir, prior, year), deps, res);
    return;
  }
  if (year !== prior.taxYear + 1) fail('INVALID_INPUT', 'Open the intervening year first to review each rollover.');
  const saved = { ...readSavedYear(dataDir, prior, year), openingReviewWarning: undefined };
  const token = readText(body['approval']);
  if (token) {
    persist(dataDir, changeReturnYear(dataDir, prior, applyOpeningRefresh(prior, saved, token)), deps, res);
    return;
  }
  const review = previewOpeningRefresh(prior, saved);
  if (review.status !== 'current' && body['draft'] !== true) {
    deps.sendJson(res, HTTP_OK, { review, year });
    return;
  }
  const next = review.status === 'current' ? saved : {
    ...saved, openingReviewWarning: 'Draft only. ' + review.message + ' Reopen the prior year and review the rollover to restore totals.',
  };
  persist(dataDir, changeReturnYear(dataDir, prior, next), deps, res);
}

function takeoverAmount(raw: unknown, label: string): number | undefined {
  const value = typeof raw === 'string' ? raw.trim() : raw;
  if (value == null || value === '') return undefined;
  if (value === '-' || value === '$') fail('INVALID_INPUT', `Enter a dollar amount for ${label}.`);
  return parseDollarAmountToCents(value, label);
}

function takeoverBalances(body: Record<string, unknown>, form: ReturnFormKind): PriorYearTakeover['scheduleL'] {
  const cash = takeoverAmount(body['cash'], 'cash');
  const equity = takeoverAmount(body['retainedEarnings'], 'equity');
  if (cash === undefined && equity === undefined) return undefined;
  const capital = form === '1065' ? 'partnersCapitalCents' : 'retainedEarningsCents';
  return {
    ...(cash !== undefined ? { cashCents: cash } : {}),
    ...(equity !== undefined ? { [capital]: equity } : {}),
  };
}

function takeoverEarnings(body: Record<string, unknown>): PriorYearTakeover['scheduleM2'] {
  const aaa = takeoverAmount(body['aaa'], 'AAA');
  const aep = takeoverAmount(body['aep'], 'AE&P');
  if (aaa === undefined && aep === undefined) return undefined;
  return {
    ...(aaa !== undefined ? { beginningAaaCents: aaa } : {}),
    ...(aep !== undefined ? { accumulatedEarningsAndProfitsCents: aep } : {}),
  };
}

function takeoverFromBody(body: Record<string, unknown>, ws: ReturnWorkspace): PriorYearTakeover {
  const year = body['sourceYear'];
  const prior = ws.individual;
  return {
    sourceYear: year == null || year === '' ? ws.taxYear - 1 : Number(year),
    notes: readText(body['notes']),
    owners: [],
    assets: [],
    shortTermCapitalLossCarryforwardCents: takeoverAmount(body['stLoss'], 'ST loss') ?? prior.shortTermCapitalLossCarryforwardCents,
    longTermCapitalLossCarryforwardCents: takeoverAmount(body['ltLoss'], 'LT loss') ?? prior.longTermCapitalLossCarryforwardCents,
    passiveActivityLossCarryforwardCents: takeoverAmount(body['pal'], 'PAL') ?? prior.passiveActivityLossCarryforwardCents,
    scheduleL: ws.form === '1040' ? undefined : takeoverBalances(body, ws.form),
    scheduleM2: ws.form === '1120-S' ? takeoverEarnings(body) : undefined,
  };
}

async function handleTakeover(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const ws = requireWorkspace(dataDir, body);
  persist(dataDir, applyPriorYearTakeover(ws, takeoverFromBody(body, ws)), deps, res);
}

/** Working-return routes used by the Government Form screens. */
export function returnWorkspaceRoutes(deps: CoreRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['GET /api/return-workspace', (req, res, dir) => handleGet(req, res, dir, deps)],
    ['POST /api/return-workspace/start', (req, res, dir) => handleStart(req, res, dir, deps)],
    ['POST /api/return-workspace/edit', (req, res, dir) => handleEdit(req, res, dir, deps)],
    ['POST /api/return-workspace/action', (req, res, dir) => handleAction(req, res, dir, deps)],
    ['POST /api/return-workspace/import-csv', (req, res, dir) => handleImportCsv(req, res, dir, deps)],
    ['POST /api/return-workspace/import-handoff', (req, res, dir) => handleHandoff(req, res, dir, deps)],
    ['POST /api/return-workspace/reopen', (req, res, dir) => handleReopen(req, res, dir, deps)],
    ['POST /api/return-workspace/open-year', (req, res, dir) => handleOpenYear(req, res, dir, deps)],
    ['POST /api/return-workspace/roll-forward', (req, res, dir) => handleRoll(req, res, dir, deps)],
    ['POST /api/return-workspace/takeover', (req, res, dir) => handleTakeover(req, res, dir, deps)],
  ];
}
