/**
 * Local API routes for compliance documents and the section 7216 consent gate (127.0.0.1 only).
 * Generated documents are returned as text (PDF as base64). Nothing is signed automatically.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { reviewConsent, reviewDate } from '../compliance/consent/consent-review.ts';
import {
  appendGateAudit, assertFormat, evaluateConsent7216Gate, generate7216Consent, generateEngagementLetter,
  generateGlbaPrivacyNotice, listConsentStatus, listProviders, recordEngagementAcceptance, recordSignedConsent,
  revokeConsent, type Consent7216Input, type EngagementLetterInput, type GateRequest, type GeneratedDocument,
  type GlbaNoticeInput, type RecordSignedConsentInput,
} from '../compliance/index.ts';
export { checkTermsStatus, recordTermsAcceptance } from '../compliance/terms.ts';

const HTTP_OK = 200;
const HTTP_FORBIDDEN = 403;

/** Body reader and JSON sender supplied by the UI server. */
export interface ComplianceRouteDeps {
  readonly readBodyJson: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

/** Route handler signature used by the UI server. */
export type ComplianceRouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function serializeDoc(doc: GeneratedDocument): Record<string, unknown> {
  const isPdf = doc.content instanceof Uint8Array;
  return {
    documentId: doc.documentId,
    templateId: doc.templateId,
    templateVersion: doc.templateVersion,
    format: doc.format,
    contentType: isPdf ? 'application/pdf' : doc.format === 'html' ? 'text/html' : 'text/plain',
    encoding: isPdf ? 'base64' : 'utf8',
    content: isPdf ? Buffer.from(doc.content).toString('base64') : doc.content,
    canonicalTextSha256: doc.canonicalTextSha256,
    warnings: doc.warnings,
  };
}

function payloadOf(body: Record<string, unknown>): unknown {
  return body['input'] ?? body;
}

function generateHandler(deps: ComplianceRouteDeps, kind: 'engagement' | 'consent' | 'glba'): ComplianceRouteHandler {
  return async (req, res) => {
    const body = await deps.readBodyJson(req);
    const format = assertFormat(body['format'] ?? 'markdown');
    const input = payloadOf(body);
    const doc = kind === 'engagement'
      ? generateEngagementLetter(input as EngagementLetterInput, format)
      : kind === 'consent'
        ? generate7216Consent(input as Consent7216Input, format)
        : generateGlbaPrivacyNotice(input as GlbaNoticeInput, format);
    deps.sendJson(res, HTTP_OK, serializeDoc(doc));
  };
}

async function handleGate(deps: ComplianceRouteDeps, req: IncomingMessage, res: ServerResponse, dataDir: string): Promise<void> {
  const body = await deps.readBodyJson(req);
  const gateReq: GateRequest = { ...payloadOf(body) as GateRequest, now: reviewDate(), containsTaxpayerReturnInfo: true };
  const decision = evaluateConsent7216Gate(gateReq, dataDir);
  appendGateAudit(dataDir, gateReq, decision);
  deps.sendJson(res, decision.allowed ? HTTP_OK : HTTP_FORBIDDEN, decision);
}

function handleStatus(deps: ComplianceRouteDeps, req: IncomingMessage, res: ServerResponse, dataDir: string): void {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const firmId = url.searchParams.get('firmId') ?? '';
  const clientId = url.searchParams.get('clientId') ?? undefined;
  const now = url.searchParams.get('now') ?? new Date().toISOString();
  deps.sendJson(res, HTTP_OK, listConsentStatus(dataDir, firmId, clientId, now));
}

/** Build the compliance route table. */
export function complianceRoutes(deps: ComplianceRouteDeps): ReadonlyMap<string, ComplianceRouteHandler> {
  return new Map<string, ComplianceRouteHandler>([
    ['POST /api/compliance/review', async (req, res, dataDir) => {
      const body = await deps.readBodyJson(req);
      const response = reviewConsent(dataDir, body);
      const denied = 'decision' in response && !response.decision.allowed;
      deps.sendJson(res, denied ? HTTP_FORBIDDEN : HTTP_OK, response);
    }],
    ['POST /api/compliance/engagement', generateHandler(deps, 'engagement')],
    ['POST /api/compliance/consent', generateHandler(deps, 'consent')],
    ['POST /api/compliance/glba', generateHandler(deps, 'glba')],
    ['POST /api/compliance/consents/record', async (req, res, dataDir) => {
      const body = await deps.readBodyJson(req);
      const e = recordSignedConsent(dataDir, payloadOf(body) as RecordSignedConsentInput);
      deps.sendJson(res, HTTP_OK, { seq: e.seq, recordSha256: e.recordSha256 });
    }],
    ['POST /api/compliance/consents/revoke', async (req, res, dataDir) => {
      const body = await deps.readBodyJson(req);
      const e = revokeConsent(dataDir, payloadOf(body) as Parameters<typeof revokeConsent>[1]);
      deps.sendJson(res, HTTP_OK, { seq: e.seq, recordSha256: e.recordSha256 });
    }],
    ['POST /api/compliance/engagement/accept', async (req, res, dataDir) => {
      const body = await deps.readBodyJson(req);
      const e = recordEngagementAcceptance(dataDir, payloadOf(body) as Parameters<typeof recordEngagementAcceptance>[1]);
      deps.sendJson(res, HTTP_OK, { seq: e.seq, recordSha256: e.recordSha256, note: 'Engagement acceptance is not section 7216 consent.' });
    }],
    ['POST /api/compliance/gate', (req, res, dataDir) => handleGate(deps, req, res, dataDir)],
    ['GET /api/compliance/providers', (_req, res) => { deps.sendJson(res, HTTP_OK, { providers: listProviders() }); return Promise.resolve(); }],
    ['GET /api/compliance/consents', complianceStatusRoute(deps)],
  ]);
}

/** Status route needs prefix matching because of query strings. */
export function complianceStatusRoute(deps: ComplianceRouteDeps): ComplianceRouteHandler {
  return (req, res, dataDir) => {
    handleStatus(deps, req, res, dataDir);
    return Promise.resolve();
  };
}
