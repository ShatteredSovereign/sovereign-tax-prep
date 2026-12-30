/** Only loopback packet operations. Never accept a portable packet, credential, or caller-defined time. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { TaxPrepError } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import { withDeadlineLock } from '../deadlines/store.ts';
import { packetSummaries } from '../esign/local-packets.ts';
import { localPreflight, reviewPacket } from '../esign/packet-review.ts';
import { loadEngagements } from './workspace-store.ts';
import { packetCards, packetOptions } from './packet-panel.ts';
import type { CoreRouteDeps } from './compute-routes.ts';

const OK = 200;
const INVALID = 400;
type Handler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

function directory(dataDir: string) {
  const rows = loadEngagements(dataDir);
  const packets = packetSummaries(dataDir, new Date().toISOString(), rows);
  const federal = packets.filter(item => item.packet.documentKind === 'form_8879');
  const count = federal.filter(item => !item.legacy && item.status === 'signed').length;
  return {
    packets, cards: packetCards(packets), choices: packetOptions(rows.filter(row => !row.archived)),
    count: federal.length ? String(count) + '/' + String(federal.length) : '—',
  };
}

function diagnostic(error: unknown) {
  if (error instanceof TaxPrepError && error.code === 'INVALID_INPUT' && !error.message.includes('maxBytes')) {
    return error.message;
  }
  // File paths and parser excerpts may contain private client data.
  return 'Cannot verify the local packet file or request. Reopen the packet before retrying.';
}

function review(dir: string, body: Readonly<Record<string, unknown>>) {
  const apply = (root: string) => reviewPacket(root, loadEngagements(root).filter(row => !row.archived), body);
  return body['action'] === 'open' ? apply(dir) : withDeadlineLock(dir, apply);
}

function action(deps: CoreRouteDeps, operation: 'list' | 'review' | 'compare'): Handler {
  return async (req, res, dir) => {
    try {
      if (operation === 'list') {
        deps.sendJson(res, OK, directory(dir));
        return;
      }
      const body = await deps.readBodyJson(req);
      assertSafeJsonObject(body);
      const result = operation === 'review'
        ? review(dir, body)
        : localPreflight(dir, loadEngagements(dir).filter(row => !row.archived), body);
      deps.sendJson(res, OK, result);
    } catch (error: unknown) {
      deps.sendJson(res, INVALID, { ready: false, error: diagnostic(error) });
    }
  };
}

/** Separate restricted document reads and updates from the board-safe summary and preflight. */
export function packetRoutes(deps: CoreRouteDeps): readonly (readonly [string, Handler])[] {
  return [
    ['GET /api/esign/packets', action(deps, 'list')],
    ['POST /api/esign/review', action(deps, 'review')],
    ['POST /api/esign/preflight', action(deps, 'compare')],
  ];
}
