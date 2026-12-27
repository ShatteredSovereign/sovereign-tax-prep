/**
 * Local Web UI route that loads entity-profile.json for display and autofill.
 * Responses never include raw EIN/SSN values.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { entityProfileAutofill, maskEntityProfile } from '../profile/entity-profile-apply.ts';
import { readEntityProfileFile, readEntityProfileIfPresent } from '../profile/read-entity-profile.ts';

const HTTP_OK = 200;
const BOUND_PATHS = new Map<string, string>();

/** Shared HTTP helpers injected by the local UI server. */
export interface EntityProfileRouteDeps {
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

/** Remember the entity-profile path selected when the UI server starts. */
export function bindUiEntityProfilePath(dataDir: string, filePath: string | undefined): void {
  if (filePath === undefined || filePath.trim() === '') {
    BOUND_PATHS.delete(dataDir);
    return;
  }
  readEntityProfileFile(filePath);
  BOUND_PATHS.set(dataDir, filePath);
}

/** Drop the binding when the UI server closes. */
export function unbindUiEntityProfilePath(dataDir: string): void {
  if (dataDir.trim() === '') return;
  BOUND_PATHS.delete(dataDir);
}

function handleGetEntityProfile(res: ServerResponse, dataDir: string, deps: EntityProfileRouteDeps): void {
  const profile = readEntityProfileIfPresent(BOUND_PATHS.get(dataDir), dataDir);
  if (profile === null) {
    deps.sendJson(res, HTTP_OK, { loaded: false });
    return;
  }
  deps.sendJson(res, HTTP_OK, {
    loaded: true,
    profile: maskEntityProfile(profile),
    autofill: entityProfileAutofill(profile),
  });
}

/** GET /api/entity-profile for the loopback Web UI. */
export function entityProfileRoutes(deps: EntityProfileRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['GET /api/entity-profile', (_req, res, dataDir) => {
      handleGetEntityProfile(res, dataDir, deps);
      return Promise.resolve();
    }],
  ];
}
