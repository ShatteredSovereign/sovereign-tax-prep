/**
 * Local Web UI routes for the Government Form workstation, overrides, mapping, and binder export.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fail } from '../core/errors.ts';
import { editWorkpaper } from '../workpapers/review-edits.ts';
import {
  SAMPLE_TALENT_STATEMENT,
  resolveWorkstationReviews,
  buildSampleGovernmentFormWorkstation,
  exportWorkpapersToXlsx,
  loadGovernmentFormState as loadState,
  mapStatementField,
  saveGovernmentFormState as saveState,
  savePayerTemplate,
  tokenizeStatement,
  upsertPayerTemplate,
  type PayerTemplate,
} from '../workpapers/index.ts';
import type { CoreRouteDeps } from './compute-routes.ts';
import { workspaceReview } from '../return-workspace/workspace-review.ts';
import { checkedReturn, loadReturnWorkspace, returnContext } from '../return-workspace/store.ts';
import { savedYearWorkstation } from '../return-workspace/saved-comparison.ts';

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

function currentReview(dataDir: string, live = loadReturnWorkspace(dataDir)) {
  const saved = loadState(dataDir, live);
  const source = live?.live ? savedYearWorkstation(dataDir, live) : buildSampleGovernmentFormWorkstation();
  const context = returnContext(live);
  const { projected, state } = resolveWorkstationReviews(source, saved, context);
  if (state !== saved) saveState(dataDir, state, live);
  return { projected, state, source, context, live };
}

function responseFor({ projected, live }: ReturnType<typeof currentReview>) {
  const liveReturn = live?.live === true;
  return { ...projected, sampleStatement: liveReturn ? '' : SAMPLE_TALENT_STATEMENT, liveReturn, workspace: live ? workspaceReview(live, projected.boxes.length > 0) : null };
}

function workstationPayload(dataDir: string) {
  return responseFor(currentReview(dataDir));
}

function handleWorkstation(_req: IncomingMessage, res: ServerResponse, dataDir: string, deps: CoreRouteDeps): Promise<void> {
  deps.sendJson(res, HTTP_OK, workstationPayload(dataDir));
  return Promise.resolve();
}

function reviewRoute(deps: CoreRouteDeps, override: boolean): RouteHandler {
  return async (req, res, dataDir) => {
    const body = await deps.readBodyJson(req);
    const live = checkedReturn(dataDir, body['context']);
    const current = currentReview(dataDir, live);
    const next = editWorkpaper(current.projected, current.state, body, override);
    const resolved = resolveWorkstationReviews(current.source, next, current.context);
    const response = responseFor({ ...current, ...resolved });
    saveState(dataDir, resolved.state, live);
    deps.sendJson(res, HTTP_OK, response);
  };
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
  const bytes = exportWorkpapersToXlsx(currentReview(dataDir, live).projected, live);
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
    ['POST /api/govform/override', reviewRoute(deps, true)],
    ['POST /api/govform/row', reviewRoute(deps, false)],
    ['POST /api/govform/tokenize', (req, res, dir) => handleTokenize(req, res, dir, deps)],
    ['POST /api/govform/map', (req, res, dir) => handleMap(req, res, dir, deps)],
    ['POST /api/govform/template', (req, res, dir) => handleTemplate(req, res, dir, deps)],
    ['POST /api/govform/export-xlsx', (req, res, dir) => handleExport(req, res, dir, deps)],
    ['POST /api/govform/py-toggle', (req, res, dir) => handlePyToggle(req, res, dir, deps)],
  ];
}
