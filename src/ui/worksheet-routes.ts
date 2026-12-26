/**
 * Local Web UI API routes for Glass-Box Calculation Worksheets, Governed Overrides,
 * 3-Tier Review Tickmarks, Right-Click Cell Review Notes, Zero-PII Support Packages,
 * ProSystem-style Override Report (JSON/CSV), and Live-Formula .xlsx Export.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fail } from '../core/errors.ts';
import { dollars } from '../core/money.ts';
import {
  addCellReviewNoteReply,
  approveOverride,
  assertPreparerRole,
  assertReviewTier,
  buildOverrideSupportPackage,
  buildReviewSummary,
  createCellReviewNote,
  createGovernedOverride,
  exportWorksheetsToXlsx,
  formatOverrideReportCsv,
  revertOverride,
  toggleReviewTickmark,
  updateCellReviewNoteStatus,
  type CellNoteStatus,
  type CellReviewNote,
  type WorksheetBundle,
} from '../worksheets/index.ts';
import type { CoreRouteDeps } from './compute-routes.ts';
import {
  assertTickmarkTierPermission,
  computeWorksheetsWithState,
  loadWorksheetState,
  saveWorksheetState,
  serializeWorksheetBundle,
  type PersistedWorksheetState,
} from './worksheet-state.ts';

const HTTP_OK = 200;

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function readBodyStr(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

async function handleComputeWorksheets(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const { bundle, reviewSummary } = computeWorksheetsWithState(body, state);
  deps.sendJson(res, HTTP_OK, {
    bundle: serializeWorksheetBundle(bundle),
    reviewSummary,
    showTooltips: state.showTooltips,
    allPreFileDiagnostics: [...bundle.preFileDiagnostics, ...reviewSummary.preFileDiagnostics],
  });
}

async function handleSetOverride(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const { bundle: current } = computeWorksheetsWithState(body, state);
  const worksheetId = readBodyStr(body, 'worksheetId');
  const ws = current.worksheetMap.get(worksheetId);
  if (!ws) fail('INVALID_INPUT', `Unknown worksheetId "${worksheetId}".`);
  const valueCents = typeof body['valueCents'] === 'number'
    ? Math.round(body['valueCents'])
    : dollars(Number(body['valueDollars'] ?? 0));
  const ovr = createGovernedOverride(ws, {
    worksheetId,
    valueCents,
    reason: readBodyStr(body, 'reason'),
    ...(typeof body['ircCitation'] === 'string' ? { ircCitation: body['ircCitation'] } : {}),
    preparer: readBodyStr(body, 'preparer', 'Staff Preparer'),
    preparerRole: assertPreparerRole(readBodyStr(body, 'preparerRole', 'staff')),
    workstation: readBodyStr(body, 'workstation', 'local-web-ui'),
  });
  const nextState: PersistedWorksheetState = { ...state, overrides: [...state.overrides, ovr] };
  saveWorksheetState(dataDir, nextState);
  const updated = computeWorksheetsWithState(body, nextState);
  deps.sendJson(res, HTTP_OK, {
    override: ovr,
    bundle: serializeWorksheetBundle(updated.bundle),
    reviewSummary: updated.reviewSummary,
    allPreFileDiagnostics: [...updated.bundle.preFileDiagnostics, ...updated.reviewSummary.preFileDiagnostics],
  });
}

async function handleReviewOverride(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const overrideId = readBodyStr(body, 'overrideId');
  const action = readBodyStr(body, 'action');
  const reviewer = readBodyStr(body, 'reviewer', 'Managing Partner');
  const reviewerRole = assertPreparerRole(readBodyStr(body, 'reviewerRole', 'partner'));
  const target = state.overrides.find((o) => o.overrideId === overrideId);
  if (!target) fail('INVALID_INPUT', `Override "${overrideId}" not found.`);
  const updatedOvr = action === 'revert'
    ? revertOverride(target, reviewer, reviewerRole)
    : action === 'approve'
      ? approveOverride(target, reviewer, reviewerRole)
      : fail('INVALID_INPUT', `Unsupported override review action "${action}". Expected approve or revert.`);
  const nextState: PersistedWorksheetState = {
    ...state,
    overrides: state.overrides.map((o) => (o.overrideId === overrideId ? updatedOvr : o)),
  };
  saveWorksheetState(dataDir, nextState);
  const updated = computeWorksheetsWithState(body, nextState);
  deps.sendJson(res, HTTP_OK, {
    override: updatedOvr,
    bundle: serializeWorksheetBundle(updated.bundle),
    reviewSummary: updated.reviewSummary,
    allPreFileDiagnostics: [...updated.bundle.preFileDiagnostics, ...updated.reviewSummary.preFileDiagnostics],
  });
}

async function handleToggleTickmark(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const tier = assertReviewTier(readBodyStr(body, 'tier', 'preparer'));
  const role = assertPreparerRole(readBodyStr(body, 'role', 'staff'));
  assertTickmarkTierPermission(tier, role);
  const { bundle } = computeWorksheetsWithState(body, state);
  const worksheetId = readBodyStr(body, 'worksheetId');
  const ws = bundle.worksheetMap.get(worksheetId);
  if (!ws) fail('INVALID_INPUT', `Unknown worksheetId "${worksheetId}".`);
  const cellRef = readBodyStr(body, 'cellRef');
  const row = cellRef ? ws.rows.find((r) => r.cellRef === cellRef || r.rowId === cellRef) : undefined;
  const nextTickmarks = toggleReviewTickmark(state.tickmarks, {
    worksheetId,
    ...(cellRef ? { cellRef } : {}),
    tier,
    reviewer: readBodyStr(body, 'reviewer', 'Reviewer'),
    signedValueSnapshotCents: row ? row.computedCents : ws.finalReturnTotalCents,
  });
  saveWorksheetState(dataDir, { ...state, tickmarks: nextTickmarks });
  deps.sendJson(res, HTTP_OK, { reviewSummary: buildReviewSummary(bundle.worksheets, nextTickmarks, state.notes) });
}

function createNewNote(
  body: Record<string, unknown>,
  notes: readonly CellReviewNote[],
  bundle: WorksheetBundle,
): readonly CellReviewNote[] {
  const worksheetId = readBodyStr(body, 'worksheetId');
  const ws = bundle.worksheetMap.get(worksheetId);
  if (!ws) fail('INVALID_INPUT', `Unknown worksheetId "${worksheetId}".`);
  const cellRef = readBodyStr(body, 'cellRef');
  const note = createCellReviewNote({
    worksheetId,
    ...(cellRef ? { cellRef } : {}),
    formName: ws.formName,
    lineNumber: ws.lineNumber,
    author: readBodyStr(body, 'author', 'Reviewer'),
    authorRole: assertPreparerRole(readBodyStr(body, 'authorRole', 'staff')),
    text: readBodyStr(body, 'text'),
    carryForwardNextYear: Boolean(body['carryForwardNextYear']),
  });
  return [...notes, note];
}

function updateExistingNote(
  action: string,
  body: Record<string, unknown>,
  notes: readonly CellReviewNote[],
): readonly CellReviewNote[] {
  const noteId = readBodyStr(body, 'noteId');
  const existing = notes.find((n) => n.noteId === noteId);
  if (!existing) fail('INVALID_INPUT', `Cell review note "${noteId}" not found.`);
  const next = action === 'reply'
    ? addCellReviewNoteReply(existing, { author: readBodyStr(body, 'author', 'Reviewer'), role: assertPreparerRole(readBodyStr(body, 'role', 'staff')), text: readBodyStr(body, 'text') })
    : updateCellReviewNoteStatus(existing, { status: readBodyStr(body, 'status', 'addressed') as CellNoteStatus, actorName: readBodyStr(body, 'actor', 'Reviewer'), actorRole: assertPreparerRole(readBodyStr(body, 'actorRole', 'partner')) });
  return notes.map((n) => (n.noteId === noteId ? next : n));
}

async function handleCellNote(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const { bundle } = computeWorksheetsWithState(body, state);
  const action = readBodyStr(body, 'action', 'create');
  const nextNotes = action === 'create'
    ? createNewNote(body, state.notes, bundle)
    : updateExistingNote(action, body, state.notes);
  saveWorksheetState(dataDir, { ...state, notes: nextNotes });
  deps.sendJson(res, HTTP_OK, { reviewSummary: buildReviewSummary(bundle.worksheets, state.tickmarks, nextNotes) });
}

async function handleSupportPackage(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const { input, bundle } = computeWorksheetsWithState(body, state);
  const worksheetId = readBodyStr(body, 'worksheetId');
  const pkg = buildOverrideSupportPackage({
    bundle,
    ...(worksheetId ? { worksheetId } : {}),
    extraSensitiveTokens: [input.taxpayer.firstName, input.taxpayer.lastName, `${input.taxpayer.firstName} ${input.taxpayer.lastName}`, input.taxpayer.ssn],
  });
  deps.sendJson(res, HTTP_OK, pkg);
}

async function handleOverrideReport(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const { bundle } = computeWorksheetsWithState(body, state);
  if (readBodyStr(body, 'format', 'json').toLowerCase() === 'csv') {
    res.writeHead(HTTP_OK, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="sovereign-override-report.csv"' });
    res.end(formatOverrideReportCsv(bundle.overrideReport));
    return;
  }
  deps.sendJson(res, HTTP_OK, bundle.overrideReport);
}

async function handleExportXlsx(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const { bundle } = computeWorksheetsWithState(body, state);
  const bytes = exportWorksheetsToXlsx(bundle);
  res.writeHead(HTTP_OK, { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename="sovereign-calculation-worksheets.xlsx"' });
  res.end(Buffer.from(bytes));
}

async function handleTooltipSetting(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const state = loadWorksheetState(dataDir);
  const showTooltips = typeof body['showTooltips'] === 'boolean' ? body['showTooltips'] : !state.showTooltips;
  saveWorksheetState(dataDir, { ...state, showTooltips });
  deps.sendJson(res, HTTP_OK, { showTooltips });
}

/** Glass-Box Calculation Worksheet, Override Audit, Review Tickmarks, Cell Notes, Support Package, and .xlsx routes. */
export function worksheetRoutes(deps: CoreRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['POST /api/worksheets/compute', (req, res, dir) => handleComputeWorksheets(req, res, dir, deps)],
    ['POST /api/worksheets/override', (req, res, dir) => handleSetOverride(req, res, dir, deps)],
    ['POST /api/worksheets/override/review', (req, res, dir) => handleReviewOverride(req, res, dir, deps)],
    ['POST /api/worksheets/tickmark', (req, res, dir) => handleToggleTickmark(req, res, dir, deps)],
    ['POST /api/worksheets/note', (req, res, dir) => handleCellNote(req, res, dir, deps)],
    ['POST /api/worksheets/support-package', (req, res, dir) => handleSupportPackage(req, res, dir, deps)],
    ['POST /api/worksheets/override-report', (req, res, dir) => handleOverrideReport(req, res, dir, deps)],
    ['POST /api/worksheets/export-xlsx', (req, res, dir) => handleExportXlsx(req, res, dir, deps)],
    ['POST /api/worksheets/settings', (req, res, dir) => handleTooltipSetting(req, res, dir, deps)],
  ];
}
