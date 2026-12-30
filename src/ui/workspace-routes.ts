/**
 * Live API routes for the Busy-Season Deadline Board, Extension Drafts, and Form 8879 E-Sign Packets.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildWorkspaceSnapshot } from './workspace-store.ts';
import { deadlineRoutes } from './deadline-routes.ts';
import { packetRoutes } from './packet-routes.ts';

const HTTP_OK = 200;
const DEFAULT_WITHIN_DAYS = 14;

/** Shared HTTP helpers injected from the local UI server. */
export interface WorkspaceRouteDeps {
  readonly readBodyJson: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function parseQuery(req: IncomingMessage): URLSearchParams {
  const raw = req.url ?? '/';
  const qIdx = raw.indexOf('?');
  return new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '');
}

function parseWithinDays(params: URLSearchParams): number {
  const raw = params.get('withinDays');
  if (raw === null) return DEFAULT_WITHIN_DAYS;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_WITHIN_DAYS;
}

function handleGetWorkspace(
  req: IncomingMessage,
  res: ServerResponse,
  dataDir: string,
  deps: WorkspaceRouteDeps,
): Promise<void> {
  const params = parseQuery(req);
  const asOf = params.get('asOf') ?? undefined;
  const signingPartnerId = params.get('signingPartnerId') ?? undefined;
  const reviewerId = params.get('reviewerId') ?? undefined;
  const snap = buildWorkspaceSnapshot(dataDir, {
    ...(asOf ? { asOf } : {}),
    withinDays: parseWithinDays(params),
    ...(signingPartnerId ? { signingPartnerId } : {}),
    ...(reviewerId ? { reviewerId } : {}),
  });
  deps.sendJson(res, HTTP_OK, snap);
  return Promise.resolve();
}

/** Build the workspace API route entries wired to the real deadlines and e-sign engines. */
export function workspaceRoutes(deps: WorkspaceRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['GET /api/workspace', (req, res, dataDir) => handleGetWorkspace(req, res, dataDir, deps)],
    ...deadlineRoutes(deps),
    ...packetRoutes(deps),
  ];
}
