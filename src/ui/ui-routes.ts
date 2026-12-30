/**
 * Assembles loopback Web UI API routes, including offline license activation.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { complianceRoutes, type ComplianceRouteDeps } from './compliance-routes.ts';
import { coreRoutes } from './compute-routes.ts';
import { licenseActivateBodyOf, licenseRoutes } from './license-routes.ts';
import type { UiRuntime } from './license-ui.ts';
import { whatsNewRoutes } from './whats-new-routes.ts';
import { worksheetRoutes } from './worksheet-routes.ts';
import { workspaceRoutes } from './workspace-routes.ts';
import { planningRoutes } from './planning-routes.ts';
import { governmentFormRoutes } from './government-form-routes.ts';
import { clientReturnRoutes } from './client-return-routes.ts';
import { returnWorkspaceRoutes } from './return-workspace-routes.ts';

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

/** Builds the complete API route map for one UI server. */
export function buildUiRoutes(deps: ComplianceRouteDeps, runtime: UiRuntime): ReadonlyMap<string, RouteHandler> {
  const licenseDeps = {
    readBodyJson: async (req: IncomingMessage) => {
      const body = await deps.readBodyJson(req);
      return licenseActivateBodyOf(body['licenseKey'], body['csrf']);
    },
    sendJson: deps.sendJson,
  };
  return new Map<string, RouteHandler>([
    ...coreRoutes(deps),
    ...planningRoutes(deps),
    ...complianceRoutes(deps),
    ...workspaceRoutes(deps),
    ...worksheetRoutes(deps),
    ...governmentFormRoutes(deps),
    ...clientReturnRoutes(deps),
    ...returnWorkspaceRoutes(deps),
    ...whatsNewRoutes(deps),
    ...licenseRoutes(licenseDeps, runtime),
  ]);
}
