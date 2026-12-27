/**
 * Local Web UI routes for offline license status and CSRF-protected activation.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { activateLicenseKey, getActiveLicenseStatus, type ActiveLicenseStatus } from '../support/license-store.ts';
import { csrfFromRequest, csrfTokensMatch, isSameOriginRequest } from './csrf.ts';

const HTTP_OK = 200;
const HTTP_FORBIDDEN = 403;

/** Shared HTTP helpers injected by the local UI server. */
export interface LicenseRouteDeps {
  readonly readBodyJson: (req: IncomingMessage) => Promise<LicenseActivateBody>;
  readonly sendJson: (res: ServerResponse, status: number, payload: ActiveLicenseStatus | LicenseErrorBody) => void;
}

/** Maps a parsed JSON object onto the license activation body. */
export function licenseActivateBodyOf(licenseKey: unknown, csrf: unknown): LicenseActivateBody {
  return {
    ...(typeof licenseKey === 'string' ? { licenseKey } : {}),
    ...(typeof csrf === 'string' ? { csrf } : {}),
  };
}

/** JSON body accepted by POST /api/license. Extra fields are ignored. */
export interface LicenseActivateBody {
  readonly licenseKey?: string;
  readonly csrf?: string;
}

/** JSON error payload for a rejected license request. */
export interface LicenseErrorBody {
  readonly error: string;
}

/** Per-server license route context. */
export interface LicenseRouteContext {
  readonly csrfToken: string;
  readonly origin: string;
  readonly licensePublicKey: string | null;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

interface ActivateCall {
  readonly deps: LicenseRouteDeps;
  readonly ctx: LicenseRouteContext;
}

function licenseKeyOf(body: LicenseActivateBody): string {
  return typeof body.licenseKey === 'string' ? body.licenseKey : '';
}

function submittedCsrf(req: IncomingMessage, body: LicenseActivateBody): string | undefined {
  return csrfFromRequest(req) ?? (typeof body.csrf === 'string' ? body.csrf : undefined);
}

function reject(deps: LicenseRouteDeps, res: ServerResponse, message: string): void {
  deps.sendJson(res, HTTP_FORBIDDEN, { error: message });
}

async function handleActivate(
  req: IncomingMessage,
  res: ServerResponse,
  dataDir: string,
  call: ActivateCall,
): Promise<void> {
  if (!isSameOriginRequest(req, call.ctx.origin)) {
    reject(call.deps, res, 'Forbidden: cross-origin request blocked');
    return;
  }
  const body = await call.deps.readBodyJson(req);
  if (!csrfTokensMatch(call.ctx.csrfToken, submittedCsrf(req, body))) {
    reject(call.deps, res, 'Forbidden: missing or invalid CSRF token');
    return;
  }
  if (call.ctx.licensePublicKey === null) {
    call.deps.sendJson(res, HTTP_FORBIDDEN, { error: 'Ed25519 license public key is not configured.' });
    return;
  }
  call.deps.sendJson(res, HTTP_OK, activateLicenseKey(dataDir, licenseKeyOf(body), call.ctx.licensePublicKey));
}

/** GET/POST `/api/license` routes for the loopback Web UI. */
export function licenseRoutes(
  deps: LicenseRouteDeps,
  ctx: LicenseRouteContext,
): readonly (readonly [string, RouteHandler])[] {
  const call: ActivateCall = { deps, ctx };
  return [
    ['GET /api/license', (_req, res, dataDir) => {
      deps.sendJson(res, HTTP_OK, getActiveLicenseStatus(dataDir, ctx.licensePublicKey));
      return Promise.resolve();
    }],
    ['POST /api/license', (req, res, dataDir) => handleActivate(req, res, dataDir, call)],
  ];
}
