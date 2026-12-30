/**
 * HTTP routes for the live working return: start, edit, import, roll forward, compute.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { newActivityRows } from '../activity/statements.ts';
import { computeReturnWorkspace } from '../return-workspace/compute.ts';
import { saveBusinessAmounts, selectOwner } from '../return-workspace/business-fields.ts';
import { workingReturnFromHandoffBody } from './handoff-routes.ts';
import {
  addAsset,
  addDisposition,
  addInvestmentIncome,
  addOpeningLot,
  addOwner,
  addW2,
  applyPriorYearTakeover,
  applyWorkspaceField,
  emptyReturnWorkspace,
  parseActivityCsv,
  readText,
  rollForwardWorkspace,
  saveScheduleL,
  saveSupportAmounts,
  summarizeActivityImport,
  upsertScheduleC,
  upsertScheduleEProperty,
} from '../return-workspace/actions.ts';
import { changeReturnYear, loadReturnWorkspace, openSavedYear, saveReturnWorkspace } from '../return-workspace/store.ts';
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

function requireWorkspace(dataDir: string): ReturnWorkspace {
  const loaded = loadReturnWorkspace(dataDir);
  if (loaded === null) fail('INVALID_INPUT', 'Start a return before editing.');
  return loaded;
}

function snapshot(workspace: ReturnWorkspace): Record<string, unknown> {
  const computed = computeReturnWorkspace(workspace);
  return { loaded: true, workspace, tieOut: computed.tieOut, result: computed.result };
}

function persist(dataDir: string, workspace: ReturnWorkspace, deps: CoreRouteDeps, res: ServerResponse): void {
  saveReturnWorkspace(dataDir, workspace);
  deps.sendJson(res, HTTP_OK, snapshot(workspace));
}

const ACTIONS: ReadonlyMap<string, ActionFn> = new Map<string, ActionFn>([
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
  })],
  ['schedule-e', (ws, body) => upsertScheduleEProperty(ws, {
    propertyAddress: readText(body['propertyAddress']),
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
    employerName: readText(body['employerName']),
    wages: body['wages'],
    federalWithheld: body['federalWithheld'],
  })],
  ['asset', addAsset],
  ['disposition', addDisposition],
  ['owner', addOwner],
  ['select-owner', selectOwner],
  ['business', saveBusinessAmounts],
  ['schedule-l', (ws, body) => saveScheduleL(ws, body['column'] === 'beginning' ? 'beginning' : 'ending', body)],
  ['support', saveSupportAmounts],
  ['lot', addOpeningLot],
  ['invest', addInvestmentIncome],
]);

function handleGet(_req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const loaded = loadReturnWorkspace(dataDir);
  deps.sendJson(res, HTTP_OK, loaded === null ? { loaded: false } : snapshot(loaded));
  return Promise.resolve();
}

async function handleStart(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  persist(dataDir, emptyReturnWorkspace(asForm(body['form']), asYear(body['taxYear'])), deps, res);
}

async function handleEdit(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  persist(dataDir, applyWorkspaceField(requireWorkspace(dataDir), readText(body['field']), body['value']), deps, res);
}

async function handleAction(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const action = readText(body['action']);
  const fn = ACTIONS.get(action);
  if (fn === undefined) fail('INVALID_INPUT', `Unknown return action "${action}".`);
  persist(dataDir, fn(requireWorkspace(dataDir), body), deps, res);
}

async function handleImportCsv(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const workspace = requireWorkspace(dataDir);
  const filename = readText(body['filename'], 'activity.csv');
  const parsed = newActivityRows(workspace, parseActivityCsv({
    text: readText(body['text']),
    filename,
    accountId: readText(body['accountId'], 'taxable'),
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
  saveReturnWorkspace(dataDir, next);
  deps.sendJson(res, HTTP_OK, { ...snapshot(next), importSummary: summarizeActivityImport(filename, parsed) });
}

async function handleHandoff(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  persist(dataDir, workingReturnFromHandoffBody(body), deps, res);
}

async function handleRoll(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  await deps.readBodyJson(req);
  const ws = requireWorkspace(dataDir);
  if (ws.savedYears?.some((record) => record.taxYear === ws.taxYear + 1)) {
    fail('INVALID_INPUT', 'The next year already exists. Open the saved year to preserve its entries.');
  }
  persist(dataDir, changeReturnYear(dataDir, ws, rollForwardWorkspace(ws)), deps, res);
}

async function handleOpenYear(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  persist(dataDir, openSavedYear(dataDir, requireWorkspace(dataDir), asYear(body['taxYear'])), deps, res);
}

function takeoverFromBody(body: Record<string, unknown>, partnership: boolean): PriorYearTakeover {
  return {
    sourceYear: Number(body['sourceYear'] ?? YEAR_2024),
    notes: readText(body['notes']),
    owners: [],
    assets: [],
    shortTermCapitalLossCarryforwardCents: parseDollarAmountToCents(body['stLoss'], 'ST loss'),
    longTermCapitalLossCarryforwardCents: parseDollarAmountToCents(body['ltLoss'], 'LT loss'),
    passiveActivityLossCarryforwardCents: parseDollarAmountToCents(body['pal'], 'PAL'),
    scheduleL: {
      cashCents: parseDollarAmountToCents(body['cash'], 'cash'),
      [partnership ? 'partnersCapitalCents' : 'retainedEarningsCents']: parseDollarAmountToCents(body['retainedEarnings'], 'equity'),
    },
    scheduleM2: {
      beginningAaaCents: parseDollarAmountToCents(body['aaa'], 'AAA'),
      accumulatedEarningsAndProfitsCents: parseDollarAmountToCents(body['aep'], 'AE&P'),
    },
  };
}

async function handleTakeover(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const ws = requireWorkspace(dataDir);
  persist(dataDir, applyPriorYearTakeover(ws, takeoverFromBody(body, ws.form === '1065')), deps, res);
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
    ['POST /api/return-workspace/open-year', (req, res, dir) => handleOpenYear(req, res, dir, deps)],
    ['POST /api/return-workspace/roll-forward', (req, res, dir) => handleRoll(req, res, dir, deps)],
    ['POST /api/return-workspace/takeover', (req, res, dir) => handleTakeover(req, res, dir, deps)],
  ];
}
