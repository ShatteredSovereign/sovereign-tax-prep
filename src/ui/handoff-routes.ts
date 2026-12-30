/**
 * Local Web UI routes for tax-handoff import and reloading the imported return workspace.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import {
  buildHandoffWorkspaceDocument,
  computeReturnFromTaxHandoff,
  type TaxHandoffReturnBundle,
} from '../handoff/handoff-compute.ts';
import { adaptHandoffToWorkspace } from '../handoff/handoff-compute.ts';
import { parseEntityProfile } from '../profile/entity-profile.ts';
import { generateClientCopy } from '../reports/copies.ts';
import { readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
import type { FilingStatus } from '../tax-packs/types.ts';

const HTTP_OK = 200;

/** Shared HTTP helpers injected by the local UI server. */
export interface HandoffRouteDeps {
  readonly readBodyJson: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function readStr(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

function clientCopyForBundle(bundle: TaxHandoffReturnBundle): unknown {
  if (bundle.form !== '1040') return null;
  return generateClientCopy(bundle.federal, bundle.state ?? undefined);
}

async function handleImportHandoff(
  req: IncomingMessage,
  res: ServerResponse,
  dataDir: string,
  deps: HandoffRouteDeps,
): Promise<void> {
  const body = await deps.readBodyJson(req);
  const rawHandoff = body['handoff'] ?? body['payload'] ?? body;
  const stateCode = readStr(body, 'stateCode', 'LA').toUpperCase();
  const filingStatus = readStr(body, 'filingStatus', 'single') as FilingStatus;
  const form = readStr(body, 'form');
  const profileRaw = body['entityProfile'];
  const bundle = computeReturnFromTaxHandoff(rawHandoff, {
    filingStatus,
    stateCode,
    ...(form !== '' ? { form } : {}),
    ...(profileRaw !== undefined ? { entityProfile: parseEntityProfile(profileRaw) } : {}),
  });
  writeJsonAtomic(join(dataDir, 'imported-return.json'), buildHandoffWorkspaceDocument(bundle));
  deps.sendJson(res, HTTP_OK, {
    ...bundle,
    clientCopy: clientCopyForBundle(bundle),
  });
}

function handleImportedReturn(_req: IncomingMessage, res: ServerResponse, dataDir: string, deps: HandoffRouteDeps): Promise<void> {
  const loaded = readJsonFileOrNull(join(dataDir, 'imported-return.json'));
  deps.sendJson(res, HTTP_OK, loaded ?? { loaded: false });
  return Promise.resolve();
}

/** Build the working return from a handoff request body. */
export function workingReturnFromHandoffBody(body: { readonly handoff?: unknown; readonly form?: unknown; readonly stateCode?: unknown }): ReturnType<typeof adaptHandoffToWorkspace> {
  const form = typeof body.form === 'string' ? body.form : undefined;
  return adaptHandoffToWorkspace(body.handoff ?? body, {
    ...(form !== undefined && form !== '' ? { form } : {}),
    stateCode: typeof body.stateCode === 'string' ? body.stateCode : 'LA',
  });
}

/** POST /api/import-handoff and GET /api/imported-return. */
export function handoffRoutes(deps: HandoffRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['POST /api/import-handoff', (req, res, dataDir) => handleImportHandoff(req, res, dataDir, deps)],
    ['GET /api/imported-return', (req, res, dataDir) => handleImportedReturn(req, res, dataDir, deps)],
  ];
}
