/**
 * Quick-compute, tax-handoff import, manifest, states, and Terms routes for the Local Web UI.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dollars } from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { computeReturnFromTaxHandoff } from '../handoff/import-tax-handoff.ts';
import { TAX_PREP_MODULE_MANIFEST } from '../module/contract.ts';
import { generateClientCopy } from '../reports/copies.ts';
import { getStatePlugin, listAllStates } from '../states/catalog.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';
import { buildCpaReturnSummary } from './cpa-summary.ts';
import { checkTermsStatus, recordTermsAcceptance } from './compliance-routes.ts';
import {
  bindUiEntityProfilePath,
  entityProfileRoutes,
  unbindUiEntityProfilePath,
} from './entity-profile-routes.ts';

export { bindUiEntityProfilePath, unbindUiEntityProfilePath };

const DEFAULT_TAX_YEAR = 2025;
const HTTP_OK = 200;

/** Shared HTTP helpers injected by the local UI server. */
export interface CoreRouteDeps {
  readonly readBodyJson: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function readStr(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

function readInt(body: Record<string, unknown>, key: string, fallback = 0): number {
  const v = Number(body[key] ?? fallback);
  return Number.isFinite(v) ? Math.round(v) : fallback;
}

async function handleQuickCompute(req: IncomingMessage, res: ServerResponse, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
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
  deps.sendJson(res, HTTP_OK, {
    federal,
    state,
    clientCopy: generateClientCopy(federal, state),
    summary: buildCpaReturnSummary(federal, state, stateCode),
  });
}

async function handleImportHandoff(req: IncomingMessage, res: ServerResponse, deps: CoreRouteDeps): Promise<void> {
  const body = await deps.readBodyJson(req);
  const rawHandoff = body['handoff'] ?? body['payload'] ?? body;
  const stateCode = readStr(body, 'stateCode', 'LA').toUpperCase();
  const filingStatus = readStr(body, 'filingStatus', 'single') as FilingStatus;
  const bundle = computeReturnFromTaxHandoff(rawHandoff, { filingStatus, stateCode });
  deps.sendJson(res, HTTP_OK, {
    ...bundle,
    clientCopy: generateClientCopy(bundle.federal, bundle.state ?? undefined),
  });
}

/** Core health, manifest, states, terms, compute, and handoff API routes. */
export function coreRoutes(deps: CoreRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['GET /api/health', (_req, res) => { deps.sendJson(res, HTTP_OK, { ok: true, module: TAX_PREP_MODULE_MANIFEST.id, contract: TAX_PREP_MODULE_MANIFEST.contract }); return Promise.resolve(); }],
    ['GET /api/manifest', (_req, res) => { deps.sendJson(res, HTTP_OK, TAX_PREP_MODULE_MANIFEST); return Promise.resolve(); }],
    ['GET /api/states', (_req, res) => { deps.sendJson(res, HTTP_OK, { count: listAllStates().length, states: listAllStates() }); return Promise.resolve(); }],
    ['GET /api/terms', (_req, res, dataDir) => { deps.sendJson(res, HTTP_OK, checkTermsStatus(dataDir)); return Promise.resolve(); }],
    ['POST /api/terms/accept', async (req, res, dataDir) => {
      const body = await deps.readBodyJson(req);
      const record = recordTermsAcceptance(dataDir, {
        acceptedBy: readStr(body, 'acceptedBy'),
        firmOrOrganization: readStr(body, 'firmOrOrganization'),
        accepted: Boolean(body['accepted']),
      });
      deps.sendJson(res, HTTP_OK, record);
    }],
    ['POST /api/quick-compute', (req, res) => handleQuickCompute(req, res, deps)],
    ['POST /api/import-handoff', (req, res) => handleImportHandoff(req, res, deps)],
    ...entityProfileRoutes(deps),
  ];
}
