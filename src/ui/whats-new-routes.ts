/**
 * Local Web UI routes for dismissible What's New state. Zero network calls.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildWhatsNewView, dismissWhatsNew } from './whats-new-panel.ts';

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;

/** Shared HTTP helpers injected by the local UI server. */
export interface WhatsNewRouteDeps {
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

/** What's New status and dismiss routes for the loopback Web UI. */
export function whatsNewRoutes(deps: WhatsNewRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['GET /api/whats-new', (_req, res, dataDir) => {
      deps.sendJson(res, HTTP_OK, buildWhatsNewView(dataDir));
      return Promise.resolve();
    }],
    ['POST /api/whats-new/dismiss', (_req, res, dataDir) => {
      const view = buildWhatsNewView(dataDir);
      const ok = dismissWhatsNew(dataDir, view.version);
      deps.sendJson(res, ok ? HTTP_OK : HTTP_BAD_REQUEST, { dismissed: ok, version: view.version });
      return Promise.resolve();
    }],
  ];
}
