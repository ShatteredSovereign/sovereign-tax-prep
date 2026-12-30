/** Once the underlying evidence changes, keep the decision as history only. */
import { createHash, randomUUID } from 'node:crypto';
import { workpaperOverrideKey, type PersistedGovernmentFormState as State } from './store.ts';
import type { GlassBoxWorkpaper, WorkpaperAuditEvent, WorkpaperRow } from './types.ts';

/** Include source identity and current contribution. PY comparisons and proposals are separate. */
export function sourceStamp(row: WorkpaperRow): string | undefined {
  if (row.origin !== 'auto_flow') return;
  const basis = [row.rowId, row.label, row.source, row.columns.autoFlowCents, row.sourceVersion];
  return createHash('sha256').update(JSON.stringify(basis)).digest('hex');
}

type Decision = Pick<WorkpaperAuditEvent, 'rowId' | 'workpaperId' | 'action' | 'sourceStamp'>;

function unverifiedKeys(state: State, latest: Map<string, Decision>) {
  function check(key: string, action: Decision['action']) {
    const split = key.indexOf('::');
    if (split < 0 || latest.has(key)) return;
    latest.set(key, { workpaperId: key.slice(0, split), rowId: key.slice(split + 2), action });
  }
  for (const key of Object.keys(state.rowOverrides)) check(key, 'override');
  for (const key of state.archivedRowIds) check(key, 'archive');
  for (const key of state.deletedRowIds) check(key, 'delete');
}

function lastDecisions(state: State) {
  const latest = new Map<string, Decision>();
  for (const event of state.audit) {
    const key = workpaperOverrideKey(event.workpaperId, event.rowId);
    if (event.action === 'expired' || event.action === 'add') latest.delete(key);
    else latest.set(key, event);
  }
  return latest;
}

function activeSourceEvents(state: State, persisted: boolean) {
  const latest = lastDecisions(state);
  if (persisted) unverifiedKeys(state, latest);
  for (const row of state.addedRows) latest.delete(workpaperOverrideKey(row.workpaperId, row.rowId));
  for (const [key, event] of latest) {
    if (event.action === 'override' && state.rowOverrides[key] === undefined) latest.delete(key);
  }
  return latest;
}

function expired(event: Decision): WorkpaperAuditEvent {
  return {
    eventId: 'aud_' + randomUUID(), rowId: event.rowId, workpaperId: event.workpaperId,
    action: 'expired', actor: 'Tax Prep', seat: 'system', timestamp: new Date().toISOString(),
    detail: 'The source changed or could not be verified. The previous ' + event.action +
      ' no longer applies. Review the current workpaper before proposing a new change.',
  };
}

function removeExpired(state: State, changes: ReadonlyMap<string, Decision>): State {
  const bare = new Set([...changes.values()].map(event => event.rowId));
  const keep = (key: string) => !changes.has(key) && !bare.has(key);
  return {
    ...state,
    rowOverrides: Object.fromEntries(Object.entries(state.rowOverrides).filter(([key]) => keep(key))),
    archivedRowIds: state.archivedRowIds.filter(keep),
    deletedRowIds: state.deletedRowIds.filter(keep),
    audit: [...state.audit, ...[...changes.values()].map(expired)],
  };
}

function keepMatchingSources(changes: Map<string, Decision>, papers: readonly GlassBoxWorkpaper[]) {
  for (const paper of papers) {
    for (const row of paper.rows) {
      const key = workpaperOverrideKey(paper.workpaperId, row.rowId);
      const event = changes.get(key);
      if (event?.sourceStamp && event.sourceStamp === sourceStamp(row)) changes.delete(key);
    }
  }
}

/** Never reinstate an expired decision if the price or payer happens to change back later. */
export function currentSourceReviews(state: State, papers: readonly GlassBoxWorkpaper[], persisted: boolean): State {
  if (!papers.length) return state;
  const changes = activeSourceEvents(state, persisted);
  if (!changes.size) return state;
  keepMatchingSources(changes, papers);
  return changes.size ? removeExpired(state, changes) : state;
}
