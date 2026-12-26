/**
 * Standalone Local Web UI HTTP Server (bound strictly to 127.0.0.1 — zero telemetry).
 */
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dollars } from '../core/money.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { computeReturnFromTaxHandoff } from '../handoff/import-tax-handoff.ts';
import { TAX_PREP_MODULE_MANIFEST } from '../module/contract.ts';
import { generateClientCopy } from '../reports/copies.ts';
import { getStatePlugin, listAllStates } from '../states/catalog.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';
import { checkTermsStatus, complianceRoutes, recordTermsAcceptance } from './compliance-routes.ts';
import { renderWebUiHtml } from './html.ts';

const MAX_REQUEST_BODY_BYTES = 1_048_576;
const DEFAULT_TAX_YEAR = 2025;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

/** Running local Web UI HTTP server handle. */
export interface StartedUiServer {
  readonly server: Server;
  readonly url: string;
  readonly close: () => Promise<void>;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(`${JSON.stringify(payload)}\n`);
}

function readStr(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

function readInt(body: Record<string, unknown>, key: string, fallback = 0): number {
  const v = Number(body[key] ?? fallback);
  return Number.isFinite(v) ? Math.round(v) : fallback;
}

function parseSafeBody(raw: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw || '{}');
  assertSafeJsonObject(parsed);
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
}

async function readBodyJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > MAX_REQUEST_BODY_BYTES) throw new Error('Request body exceeds 1 MiB limit');
    chunks.push(buf);
  }
  return parseSafeBody(Buffer.concat(chunks).toString('utf8'));
}

function loadCrownIcon(): Buffer | null {
  try {
    return readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../media/icon.png'));
  } catch {
    // intentional-fallback: icon asset may be omitted in minimal custom builds
    return null;
  }
}

async function handleQuickCompute(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBodyJson(req);
  const taxYear = readInt(body, 'taxYear', DEFAULT_TAX_YEAR) as TaxYear;
  const filingStatus = readStr(body, 'filingStatus', 'single') as FilingStatus;
  const filingMode = body['filingMode'] === 'cpa' ? 'cpa' : 'diy';
  const wages = dollars(readInt(body, 'wagesDollars', 0));
  const federal = computeForm1040({
    taxYear, filingStatus, filingMode,
    taxpayer: { firstName: 'Local', lastName: 'Taxpayer', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601' },
    w2s: [{ employerName: 'Employer', employerEin: '12-3456789', wagesCents: wages, federalWithheldCents: dollars(readInt(body, 'fedWithheldDollars', 0)), socialSecurityWagesCents: wages, medicareWagesCents: wages }],
  });
  const stateCode = readStr(body, 'stateCode', 'LA').toUpperCase();
  const state = getStatePlugin(stateCode).computeIndividual({
    taxYear, filingStatus, federal, stateWithheldCents: dollars(readInt(body, 'stateWithheldDollars', 0)),
  });
  sendJson(res, HTTP_OK, { federal, state, clientCopy: generateClientCopy(federal, state) });
}

async function handleImportHandoff(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBodyJson(req);
  const rawHandoff = body['handoff'] ?? body['payload'] ?? body;
  const stateCode = readStr(body, 'stateCode', 'LA').toUpperCase();
  const filingStatus = readStr(body, 'filingStatus', 'single') as FilingStatus;
  const bundle = computeReturnFromTaxHandoff(rawHandoff, { filingStatus, stateCode });
  sendJson(res, HTTP_OK, {
    ...bundle,
    clientCopy: generateClientCopy(bundle.federal, bundle.state ?? undefined),
  });
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

const API_ROUTES: ReadonlyMap<string, RouteHandler> = new Map<string, RouteHandler>([
  ['GET /api/health', (_req, res) => { sendJson(res, HTTP_OK, { ok: true, module: TAX_PREP_MODULE_MANIFEST.id, contract: TAX_PREP_MODULE_MANIFEST.contract }); return Promise.resolve(); }],
  ['GET /api/manifest', (_req, res) => { sendJson(res, HTTP_OK, TAX_PREP_MODULE_MANIFEST); return Promise.resolve(); }],
  ['GET /api/states', (_req, res) => { sendJson(res, HTTP_OK, { count: listAllStates().length, states: listAllStates() }); return Promise.resolve(); }],
  ['GET /api/terms', (_req, res, dataDir) => { sendJson(res, HTTP_OK, checkTermsStatus(dataDir)); return Promise.resolve(); }],
  ['POST /api/terms/accept', async (req, res, dataDir) => {
    const body = await readBodyJson(req);
    const record = recordTermsAcceptance(dataDir, {
      acceptedBy: readStr(body, 'acceptedBy'),
      firmOrOrganization: readStr(body, 'firmOrOrganization'),
      accepted: Boolean(body['accepted']),
    });
    sendJson(res, HTTP_OK, record);
  }],
  ['POST /api/quick-compute', (req, res) => handleQuickCompute(req, res)],
  ['POST /api/import-handoff', (req, res) => handleImportHandoff(req, res)],
  ...complianceRoutes({ readBodyJson, sendJson }),
]);

/** Route key without the query string, so query-bearing GET routes match their registered path. */
function routeKey(req: IncomingMessage): string {
  const path = (req.url ?? '/').split('?')[0] ?? '/';
  return `${req.method ?? 'GET'} ${path}`;
}

function tryServeStatic(req: IncomingMessage, res: ServerResponse, iconBuf: Buffer | null): boolean {
  if (req.method !== 'GET') return false;
  if (req.url === '/') {
    res.writeHead(HTTP_OK, { 'content-type': 'text/html; charset=utf-8' });
    res.end(renderWebUiHtml());
    return true;
  }
  if (req.url === '/icon.png' && iconBuf) {
    res.writeHead(HTTP_OK, { 'content-type': 'image/png' });
    res.end(iconBuf);
    return true;
  }
  return false;
}

function dispatchHttp(req: IncomingMessage, res: ServerResponse, dataDir: string, iconBuf: Buffer | null): void {
  if (tryServeStatic(req, res, iconBuf)) return;
  const handler = API_ROUTES.get(routeKey(req));
  if (!handler) {
    sendJson(res, HTTP_NOT_FOUND, { error: 'Not found' });
    return;
  }
  void handler(req, res, dataDir).catch((err: unknown) => {
    sendJson(res, HTTP_BAD_REQUEST, { error: err instanceof Error ? err.message : 'Request failed' });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise<void>((ok, failClose) => {
    server.close((err) => { if (err) failClose(err); else ok(); });
  });
}

/** Start the standalone local 127.0.0.1 Web UI server. */
export async function startLocalUiServer(options: { readonly port?: number; readonly dataDir: string }): Promise<StartedUiServer> {
  const iconBuf = loadCrownIcon();
  const server = createServer((req, res) => { dispatchHttp(req, res, options.dataDir, iconBuf); });
  await new Promise<void>((resolveListen) => { server.listen(options.port ?? 0, '127.0.0.1', () => { resolveListen(); }); });
  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr !== null ? addr.port : 0;
  return { server, url: `http://127.0.0.1:${boundPort}`, close: () => closeServer(server) };
}
