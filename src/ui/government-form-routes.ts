/**
 * Local Web UI routes for the Government Form workstation, overrides, mapping, and binder export.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fail } from '../core/errors.ts';
import { dollars } from '../core/money.ts';
import {
  SAMPLE_TALENT_STATEMENT,
  appendAdjustment,
  applyPersistedWorkstationState,
  buildSampleGovernmentFormWorkstation,
  exportWorkpapersToXlsx,
  loadGovernmentFormState as loadState,
  mapStatementField,
  recordOverrideAdjustment,
  recordWorkpaperAudit,
  saveGovernmentFormState as saveState,
  savePayerTemplate,
  tokenizeStatement,
  upsertPayerTemplate,
  workpaperOverrideKey,
  type PayerTemplate,
} from '../workpapers/index.ts';
import type { CoreRouteDeps } from './compute-routes.ts';
import { individualSummary } from '../return-workspace/individual-summary.ts';
import { checkedReturn, loadReturnWorkspace } from '../return-workspace/store.ts';
import { buildLiveGovernmentFormWorkstation } from '../return-workspace/live-workstation.ts';

const HTTP_OK = 200;

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function readStr(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

function loadGovernmentFormState(dataDir: string) {
  return loadState(dataDir, loadReturnWorkspace(dataDir));
}

function saveGovernmentFormState(dataDir: string, state: ReturnType<typeof loadState>) {
  saveState(dataDir, state, loadReturnWorkspace(dataDir));
}

function workstationPayload(dataDir: string): Record<string, unknown> {
  const state = loadGovernmentFormState(dataDir);
  const live = loadReturnWorkspace(dataDir);
  const source = live !== null && live.live
    ? buildLiveGovernmentFormWorkstation(live)
    : buildSampleGovernmentFormWorkstation();
  const built = applyPersistedWorkstationState(source, state);
  return { ...built, sampleStatement: live?.live ? '' : SAMPLE_TALENT_STATEMENT, liveReturn: live !== null && live.live, workspace: live ? { ...live, individualSummary: built.boxes.length ? individualSummary(live) : undefined } : null };
}

function handleWorkstation(_req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  deps.sendJson(res, HTTP_OK, workstationPayload(dataDir));
  return Promise.resolve();
}

async function handleOverride(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  checkedReturn(dataDir, body['context']);
  const state = loadGovernmentFormState(dataDir);
  const workpaperId = readStr(body, 'workpaperId');
  const rowId = readStr(body, 'rowId');
  const overrideCents = typeof body['overrideCents'] === 'number'
    ? Math.round(body['overrideCents'])
    : dollars(Number(body['overrideDollars'] ?? 0));
  const live = loadReturnWorkspace(dataDir);
  const source = live !== null && live.live
    ? buildLiveGovernmentFormWorkstation(live)
    : buildSampleGovernmentFormWorkstation();
  const current = applyPersistedWorkstationState(source, state);
  const wp = current.workpapers.find((item) => item.workpaperId === workpaperId);
  if (!wp) fail('INVALID_INPUT', `Unknown workpaperId "${workpaperId}".`);
  const row = wp.rows.find((item) => item.rowId === rowId);
  if (!row) fail('INVALID_INPUT', `Unknown rowId "${rowId}".`);
  const adjustment = recordOverrideAdjustment({
    workpaperId,
    rowId,
    formId: wp.formId,
    line: wp.line,
    actor: readStr(body, 'actor', 'Staff Preparer'),
    seat: readStr(body, 'seat', 'staff'),
    originalCents: row.columns.finalCents,
    newCents: overrideCents,
    reasonMemo: readStr(body, 'reasonMemo'),
  });
  const audit = recordWorkpaperAudit({
    workpaperId,
    rowId,
    action: 'override',
    actor: adjustment.actor,
    seat: adjustment.seat,
    detail: adjustment.reasonMemo,
  });
  const next = appendAdjustment({
    ...state,
    rowOverrides: { ...state.rowOverrides, [workpaperOverrideKey(workpaperId, rowId)]: overrideCents },
  }, adjustment, audit);
  saveGovernmentFormState(dataDir, next);
  deps.sendJson(res, HTTP_OK, workstationPayload(dataDir));
}

async function handleRow(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  checkedReturn(dataDir, body['context']);
  const state = loadGovernmentFormState(dataDir);
  const action = readStr(body, 'action');
  const workpaperId = readStr(body, 'workpaperId');
  const rowId = readStr(body, 'rowId', `manual-${String(Date.now())}`);
  const actor = readStr(body, 'actor', 'Staff Preparer');
  const seat = readStr(body, 'seat', 'staff');
  if (action === 'add') {
    const audit = recordWorkpaperAudit({ workpaperId, rowId, action: 'add', actor, seat, detail: 'Added workpaper row' });
    saveGovernmentFormState(dataDir, {
      ...state,
      addedRows: [...state.addedRows, { workpaperId, rowId, label: readStr(body, 'label', 'Manual row') }],
      audit: [...state.audit, audit],
    });
  } else if (action === 'archive' || action === 'delete') {
    const audit = recordWorkpaperAudit({ workpaperId, rowId, action, actor, seat, detail: `${action} workpaper row` });
    const archivedRowIds = action === 'archive' ? [...state.archivedRowIds, rowId] : state.archivedRowIds;
    const deletedRowIds = action === 'delete' ? [...state.deletedRowIds, rowId] : state.deletedRowIds;
    saveGovernmentFormState(dataDir, { ...state, archivedRowIds, deletedRowIds, audit: [...state.audit, audit] });
  } else {
    fail('INVALID_INPUT', `Unknown workpaper row action "${action}".`);
  }
  deps.sendJson(res, HTTP_OK, workstationPayload(dataDir));
}

async function handleTokenize(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const kind = readStr(body, 'sourceKind', 'custom') as PayerTemplate['statementKind'];
  deps.sendJson(res, HTTP_OK, tokenizeStatement(readStr(body, 'text'), kind));
}

async function handleMap(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const tokens = Array.isArray(body['tokens']) ? body['tokens'].map((t) => String(t)) : [];
  const mapping = mapStatementField({
    fieldId: readStr(body, 'fieldId', 'map'),
    tokenIndex: Number(body['tokenIndex'] ?? -1),
    tokens,
    taxField: readStr(body, 'taxField'),
  });
  deps.sendJson(res, HTTP_OK, { mapping });
}

async function handleTemplate(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  checkedReturn(dataDir, body['context']);
  const state = loadGovernmentFormState(dataDir);
  const mappings = Array.isArray(body['mappings']) ? body['mappings'] as PayerTemplate['mappings'] : [];
  const template = savePayerTemplate({
    templateId: readStr(body, 'templateId', 'payer-template'),
    payerName: readStr(body, 'payerName'),
    statementKind: (readStr(body, 'statementKind', 'custom') as PayerTemplate['statementKind']),
    mappings,
  });
  saveGovernmentFormState(dataDir, upsertPayerTemplate(state, template));
  deps.sendJson(res, HTTP_OK, workstationPayload(dataDir));
}

async function handleExport(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const live = checkedReturn(dataDir, (await deps.readBodyJson(req))['context']);
  if (live?.openingReviewWarning) fail('INVALID_INPUT', live.openingReviewWarning);
  const state = loadGovernmentFormState(dataDir);
  const source = live !== null && live.live
    ? buildLiveGovernmentFormWorkstation(live)
    : buildSampleGovernmentFormWorkstation();
  const workstation = applyPersistedWorkstationState(source, state);
  const bytes = exportWorkpapersToXlsx(workstation, live);
  const suffix = live?.live ? '-' + live.form + '-' + String(live.taxYear) : '';
  res.writeHead(HTTP_OK, {
    'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-disposition': 'attachment; filename="sovereign-workpaper-binder' + suffix + '.xlsx"',
  });
  res.end(Buffer.from(bytes));
  return Promise.resolve();
}

async function handlePyToggle(req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  checkedReturn(dataDir, body['context']);
  const state = loadGovernmentFormState(dataDir);
  const showPyColumn = typeof body['showPyColumn'] === 'boolean' ? body['showPyColumn'] : !state.showPyColumn;
  saveGovernmentFormState(dataDir, { ...state, showPyColumn });
  deps.sendJson(res, HTTP_OK, workstationPayload(dataDir));
}

/** Government Form workstation routes. */
export function governmentFormRoutes(deps: CoreRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['POST /api/govform/workstation', (req, res, dir) => handleWorkstation(req, res, dir, deps)],
    ['POST /api/govform/override', (req, res, dir) => handleOverride(req, res, dir, deps)],
    ['POST /api/govform/row', (req, res, dir) => handleRow(req, res, dir, deps)],
    ['POST /api/govform/tokenize', (req, res, dir) => handleTokenize(req, res, dir, deps)],
    ['POST /api/govform/map', (req, res, dir) => handleMap(req, res, dir, deps)],
    ['POST /api/govform/template', (req, res, dir) => handleTemplate(req, res, dir, deps)],
    ['POST /api/govform/export-xlsx', (req, res, dir) => handleExport(req, res, dir, deps)],
    ['POST /api/govform/py-toggle', (req, res, dir) => handlePyToggle(req, res, dir, deps)],
  ];
}
