/**
 * Standalone Local Web UI HTTP Server (bound strictly to loopback 127.0.0.1 / ::1 — zero telemetry).
 */
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { bindUiEntityProfilePath, unbindUiEntityProfilePath } from './compute-routes.ts';
import { renderGovernmentFormPopoutHtml } from './government-form-pages.ts';
import { createUiRuntime, renderUiHome, type UiRuntime } from './license-ui.ts';
import { buildUiRoutes } from './ui-routes.ts';

const MAX_REQUEST_BODY_BYTES = 1_048_576;
const MAX_PORT = 65_535;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

const CSP_HEADER = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

const LOOPBACK_HOSTS: ReadonlyMap<string, '127.0.0.1' | '::1'> = new Map([
  ['127.0.0.1', '127.0.0.1'],
  ['localhost', '127.0.0.1'],
  ['::1', '::1'],
]);

/** Options for starting the local loopback-only Web UI server. */
export interface StartLocalUiOptions {
  readonly port?: number;
  readonly host?: string;
  readonly dataDir: string;
  readonly entityProfilePath?: string;
  readonly licensePublicKey?: string | null;
  readonly licenseEnvValue?: string;
}

/** Running local Web UI HTTP server handle. */
export interface StartedUiServer {
  readonly server: Server;
  readonly url: string;
  readonly host: '127.0.0.1' | '::1';
  readonly port: number;
  readonly close: () => Promise<void>;
  readonly csrfToken: string;
}

interface DispatchCtx {
  readonly dataDir: string;
  readonly iconBuf: Buffer | null;
  readonly runtime: UiRuntime;
  readonly routes: ReadonlyMap<string, RouteHandler>;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

/** Fail closed unless the requested bind host is strictly loopback (127.0.0.1, localhost, or ::1). */
export function assertLoopbackHost(host: string): '127.0.0.1' | '::1' {
  const normalized = LOOPBACK_HOSTS.get(host.trim().toLowerCase());
  if (!normalized) {
    fail('INVALID_INPUT', `Refusing to bind Web UI to non-loopback host "${host}". Only 127.0.0.1, localhost, or ::1 is permitted.`);
  }
  return normalized;
}

function assertValidPort(port: number): number {
  if (!Number.isInteger(port) || port < 0 || port > MAX_PORT) {
    fail('INVALID_INPUT', `Port must be an integer between 0 and ${MAX_PORT}; received ${String(port)}`);
  }
  return port;
}

function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader('Content-Security-Policy', CSP_HEADER);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  setSecurityHeaders(res);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(`${JSON.stringify(payload)}\n`);
}

function sendError(res: ServerResponse, err: unknown): void {
  sendJson(res, HTTP_BAD_REQUEST, { error: err instanceof Error ? err.message : 'Request failed' });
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

const ROUTE_DEPS = { readBodyJson, sendJson };

/** Route key without the query string, so query-bearing GET routes match their registered path. */
function routeKey(req: IncomingMessage): string {
  const path = (req.url ?? '/').split('?')[0] ?? '/';
  return `${req.method ?? 'GET'} ${path}`;
}

function serveRootHtml(res: ServerResponse, ctx: DispatchCtx): void {
  try {
    const html = renderUiHome(ctx.dataDir, ctx.runtime);
    setSecurityHeaders(res);
    res.writeHead(HTTP_OK, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch (err: unknown) {
    sendError(res, err);
  }
}

function serveHtml(res: ServerResponse, html: string): void {
  setSecurityHeaders(res);
  res.writeHead(HTTP_OK, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
}

function servePopout(req: IncomingMessage, res: ServerResponse): void {
  const view = new URL(req.url ?? '/gov/popout', 'http://127.0.0.1').searchParams.get('view') ?? 'form';
  serveHtml(res, renderGovernmentFormPopoutHtml(view));
}

function tryServeStatic(req: IncomingMessage, res: ServerResponse, ctx: DispatchCtx): boolean {
  if (req.method !== 'GET') return false;
  const path = (req.url ?? '/').split('?')[0] ?? '/';
  if (path === '/') {
    serveRootHtml(res, ctx);
    return true;
  }
  if (path === '/icon.png' && ctx.iconBuf) {
    setSecurityHeaders(res);
    res.writeHead(HTTP_OK, { 'content-type': 'image/png' });
    res.end(ctx.iconBuf);
    return true;
  }
  if (path === '/gov/popout') {
    servePopout(req, res);
    return true;
  }
  return false;
}

function dispatchHttp(req: IncomingMessage, res: ServerResponse, ctx: DispatchCtx): void {
  if (tryServeStatic(req, res, ctx)) return;
  const handler = ctx.routes.get(routeKey(req));
  if (!handler) {
    sendJson(res, HTTP_NOT_FOUND, { error: 'Not found' });
    return;
  }
  void handler(req, res, ctx.dataDir).catch((err: unknown) => { sendError(res, err); });
}

function closeServer(server: Server, dataDir: string): Promise<void> {
  unbindUiEntityProfilePath(dataDir);
  return new Promise<void>((ok, failClose) => {
    server.close((err) => { if (err) failClose(err); else ok(); });
    server.closeAllConnections();
  });
}

/** Start the standalone loopback-only Local Web UI server (fails closed on non-loopback hosts). */
export async function startLocalUiServer(options: StartLocalUiOptions): Promise<StartedUiServer> {
  const bindHost = assertLoopbackHost(options.host ?? '127.0.0.1');
  const requestedPort = assertValidPort(options.port ?? 0);
  bindUiEntityProfilePath(options.dataDir, options.entityProfilePath);
  const runtime = createUiRuntime(options.licensePublicKey, options.licenseEnvValue);
  const ctx: DispatchCtx = {
    dataDir: options.dataDir,
    iconBuf: loadCrownIcon(),
    runtime,
    routes: buildUiRoutes(ROUTE_DEPS, runtime),
  };
  const server = createServer((req, res) => { dispatchHttp(req, res, ctx); });
  await new Promise<void>((resolveListen) => { server.listen(requestedPort, bindHost, () => { resolveListen(); }); });
  const addr = server.address();
  const boundPort = typeof addr === 'object' && addr !== null ? addr.port : 0;
  const urlHost = bindHost === '::1' ? '[::1]' : bindHost;
  const url = `http://${urlHost}:${boundPort}`;
  runtime.origin = url;
  return {
    server,
    url,
    host: bindHost,
    port: boundPort,
    csrfToken: runtime.csrfToken,
    close: () => closeServer(server, options.dataDir),
  };
}
