/** Local board routes. There is no submission, signature, payment, or remote operation. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fail } from '../core/errors.ts';
import { buildDeadlineBoard, deadlineSummary, type DeadlineEngagement } from '../deadlines/board.ts';
import { selectedDeadline } from '../deadlines/changes.ts';
import { draftEntry } from '../deadlines/entry.ts';
import { loadDeadlineEngagements, updateDeadline } from '../deadlines/store.ts';
import { deadlineList } from './deadline-panel.ts';
import { archivedEntries, deadlineEditor, draftSummary, newDeadlineEditor } from './deadline-editor.ts';
import { workspaceDate } from './workspace-store.ts';

const OK = 200;
const CREATED = 201;
const WINDOW_DAYS = 14;
type Data = Record<string, unknown>;
type Handler = (req: IncomingMessage, res: ServerResponse, dir: string) => Promise<void>;
interface Deps {
  readonly readBodyJson: (req: IncomingMessage) => Promise<Data>;
  readonly sendJson: (res: ServerResponse, status: number, payload: unknown) => void;
}

function fragments(rows: readonly DeadlineEngagement[], asOf: string) {
  const { board, buckets, reviewQueue, missingSummary } = deadlineSummary(rows, asOf, WINDOW_DAYS);
  return {
    ...deadlineList({ board, reviewQueue, missingSummary, asOf, withinDays: WINDOW_DAYS }),
    counts: {
      overdue: buckets.overdue.length, soon: buckets.dueSoon.length,
      later: buckets.later.length, blockers: missingSummary.totalBlockers,
    },
  };
}

function openEditor(rows: readonly DeadlineEngagement[], body: Data, today: string) {
  const row = buildDeadlineBoard(rows.filter(entry => entry.engagementId === body['engagementId']), today)[0];
  if (!row) fail('INVALID_INPUT', 'Refresh the board and choose a current engagement.');
  return { editor: deadlineEditor(row) };
}

function view(dataDir: string, body: Data, today: string) {
  const rows = loadDeadlineEngagements(dataDir);
  if (body['action'] === 'archives') return { editor: archivedEntries(rows) };
  if (body['action'] === 'open') return openEditor(rows, body, today);
  const selected = selectedDeadline(rows, { ...body, action: 'preview' }, 'preview');
  return { preview: draftSummary(draftEntry(body, selected), false) };
}

function action(dataDir: string, body: Data) {
  const today = workspaceDate();
  if (body['action'] === 'new') return { editor: newDeadlineEditor() };
  const event = body['action'];
  if (event === 'archives' || event === 'open' || event === 'preview') return view(dataDir, body, today);
  if (typeof event !== 'string') fail('INVALID_INPUT', 'Choose a deadline action.');
  const { updated, revised } = updateDeadline(dataDir, { ...body, action: event }, today);
  const editor = revised.archived ? '' : deadlineEditor(revised);
  return { ...fragments(updated, today), editor, saved: true };
}

/** Existing creation and preview APIs remain separate from editing a persisted deadline. */
export function deadlineRoutes(deps: Deps): readonly (readonly [string, Handler])[] {
  return [
    ['GET /api/deadlines/board', (_req, res, dir) => {
      deps.sendJson(res, OK, fragments(loadDeadlineEngagements(dir), workspaceDate()));
      return Promise.resolve();
    }],
    ['POST /api/deadlines/engagements', async (req, res, dir) => {
      const data = await deps.readBodyJson(req);
      const { revised } = updateDeadline(dir, { ...data, action: 'create' }, workspaceDate());
      deps.sendJson(res, CREATED, revised);
    }],
    ['POST /api/deadlines/extension-draft', async (req, res) => {
      deps.sendJson(res, OK, draftEntry(await deps.readBodyJson(req)));
    }],
    ['POST /api/deadlines/action', async (req, res, dir) => {
      deps.sendJson(res, OK, action(dir, await deps.readBodyJson(req)));
    }],
  ];
}
