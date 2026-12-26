/**
 * Live API routes for the Busy-Season Deadline Board, Extension Drafts, and Form 8879 E-Sign Packets.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dollars } from '../core/money.ts';
import {
  createEngagement,
  generateExtensionDraft,
  type DeadlineReturnType,
} from '../deadlines/index.ts';
import {
  evaluateEfileSignaturePreflight,
  type ClientEsignDocumentKind,
  type ClientEsignPacket,
} from '../esign/packet-api.ts';
import {
  buildWorkspaceSnapshot,
  loadEngagements,
  saveEngagements,
} from './workspace-store.ts';

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const DEFAULT_TAX_YEAR = 2025;
const DEFAULT_WITHIN_DAYS = 14;

/** Shared HTTP helpers injected from the local UI server. */
export interface WorkspaceRouteDeps {
  readonly readBodyJson: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function str(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

function intVal(body: Record<string, unknown>, key: string, fallback = 0): number {
  const n = Number(body[key] ?? fallback);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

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

async function handleCreateEngagement(
  req: IncomingMessage,
  res: ServerResponse,
  dataDir: string,
  deps: WorkspaceRouteDeps,
): Promise<void> {
  const body = await deps.readBodyJson(req);
  const docs = Array.isArray(body['requestedDocuments'])
    ? (body['requestedDocuments'] as unknown[]).filter((x): x is string => typeof x === 'string')
    : undefined;
  const created = createEngagement({
    engagementId: str(body, 'engagementId'),
    clientId: str(body, 'clientId'),
    clientName: str(body, 'clientName'),
    taxYear: intVal(body, 'taxYear', DEFAULT_TAX_YEAR),
    returnType: str(body, 'returnType', '1040') as DeadlineReturnType,
    signingPartnerId: str(body, 'signingPartnerId', 'partner-castille'),
    preparerId: str(body, 'preparerId', 'prep-tolbert'),
    reviewerId: str(body, 'reviewerId', 'rev-castille'),
    ...(docs ? { requestedDocuments: docs } : {}),
  });
  const next = [...loadEngagements(dataDir), created];
  saveEngagements(dataDir, next);
  deps.sendJson(res, HTTP_CREATED, created);
}

async function handleExtensionDraft(
  req: IncomingMessage,
  res: ServerResponse,
  deps: WorkspaceRouteDeps,
): Promise<void> {
  const body = await deps.readBodyJson(req);
  const returnType = str(body, 'returnType', '1040') as DeadlineReturnType;
  const draft = generateExtensionDraft({
    returnType,
    taxYear: intVal(body, 'taxYear', DEFAULT_TAX_YEAR),
    clientName: str(body, 'clientName'),
    estimatedTaxLiabilityCents: dollars(intVal(body, 'estimatedTaxLiabilityDollars', 0)),
    paymentsToDateCents: dollars(intVal(body, 'paymentsToDateDollars', 0)),
    includeLouisiana: body['includeLouisiana'] === true,
  });
  deps.sendJson(res, HTTP_OK, draft);
}

async function handleEsignPreflight(
  req: IncomingMessage,
  res: ServerResponse,
  deps: WorkspaceRouteDeps,
): Promise<void> {
  const body = await deps.readBodyJson(req);
  const expected = str(body, 'expectedDocumentKind', 'form_8879') as ClientEsignDocumentKind;
  const result = evaluateEfileSignaturePreflight({
    requiresSignatureAuthorization: body['requiresSignatureAuthorization'] === true,
    expectedDocumentKind: expected,
    packet: (body['packet'] as ClientEsignPacket | null | undefined) ?? null,
    ...(typeof body['currentDocumentText'] === 'string' ? { currentDocumentBytes: body['currentDocumentText'] } : {}),
    ...(typeof body['now'] === 'string' ? { now: body['now'] } : {}),
  });
  deps.sendJson(res, HTTP_OK, result);
}

/** Build the workspace API route entries wired to the real deadlines and e-sign engines. */
export function workspaceRoutes(deps: WorkspaceRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['GET /api/workspace', (req, res, dataDir) => handleGetWorkspace(req, res, dataDir, deps)],
    ['POST /api/deadlines/engagements', (req, res, dataDir) => handleCreateEngagement(req, res, dataDir, deps)],
    ['POST /api/deadlines/extension-draft', (req, res) => handleExtensionDraft(req, res, deps)],
    ['GET /api/esign/packets', (_req, res, dataDir) => {
      deps.sendJson(res, HTTP_OK, { packets: buildWorkspaceSnapshot(dataDir).esignPackets });
      return Promise.resolve();
    }],
    ['POST /api/esign/preflight', (req, res) => handleEsignPreflight(req, res, deps)],
  ];
}
