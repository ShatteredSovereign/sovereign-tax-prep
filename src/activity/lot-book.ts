/** A stable acquisition-date queue per account and asset, including transferred lots. */
import { fail } from '../core/errors.ts';
import { isCalendarDate } from '../core/identity.ts';
import type { WorkspaceActivity, WorkspaceLot } from '../return-workspace/types.ts';
import { allocate, holdingBasis, quantityText, units } from './lot-units.ts';

interface Entry {
  lot: WorkspaceLot;
  quantity: bigint;
  order: number;
}

function earlier(a: Entry, b: Entry): boolean {
  return a.lot.dateAcquired < b.lot.dateAcquired
    || (a.lot.dateAcquired === b.lot.dateAcquired && a.order < b.order);
}

// Sorting only once is insufficient. An older acquisition can arrive from another wallet at any time.
function enqueue(queue: Entry[], item: Entry): void {
  let i = queue.length;
  while (i > 0) {
    const parent = Math.floor((i - 1) / 2);
    const prev = queue[parent];
    if (prev === undefined || !earlier(item, prev)) break;
    queue[i] = prev;
    i = parent;
  }
  queue[i] = item;
}

function firstChild(queue: Entry[], index: number): number {
  const next = 2 * index + 1;
  const left = queue[next];
  const right = queue[next + 1];
  return right && left && earlier(right, left) ? next + 1 : next;
}

function dequeue(queue: Entry[]): void {
  const last = queue.pop();
  if (!last || queue.length === 0) return;
  let i = 0;
  while (2 * i + 1 < queue.length) {
    const next = firstChild(queue, i);
    const child = queue[next];
    if (!child || !earlier(child, last)) break;
    queue[i] = child;
    i = next;
  }
  queue[i] = last;
}

function consume(queue: Entry[], head: Entry, take: bigint): WorkspaceLot {
  if (take === head.quantity) {
    dequeue(queue);
    return head.lot;
  }
  const basis = head.lot.costCents;
  const costCents = basis === null ? null : allocate(basis, take, head.quantity);
  const part = { ...head.lot, quantity: quantityText(take), costCents };
  head.quantity -= take;
  const remaining = basis === null || costCents === null ? null : basis - costCents;
  head.lot = { ...head.lot, quantity: quantityText(head.quantity), costCents: remaining };
  return part;
}

function key(row: WorkspaceActivity | WorkspaceLot): string {
  if (!row.accountId.trim() || !row.symbol.trim()) fail('INVALID_INPUT', 'A tax lot needs an account and a symbol.');
  return JSON.stringify([row.accountId, row.symbol.toUpperCase(), row.ira]);
}

/** FIFO book for one computation. Neither input rows nor saved opening lots are mutated. */
export class LotBook {
  private readonly queues = new Map<string, Entry[]>();
  private sequence = 0;

  add(lot: WorkspaceLot): void {
    const id = key(lot);
    if (!isCalendarDate(lot.dateAcquired)) fail('INVALID_INPUT', 'Enter a valid acquisition date.');
    holdingBasis(lot.costCents, lot.ira);
    const list = this.queues.get(id) ?? [];
    enqueue(list, { lot, quantity: units(lot.quantity), order: this.sequence++ });
    this.queues.set(id, list);
  }

  take(row: WorkspaceActivity): WorkspaceLot[] {
    const list = this.queues.get(key(row)) ?? [];
    let need = units(row.quantity);
    const result: WorkspaceLot[] = [];
    while (need > 0n) {
      const head = list[0];
      if (!head || head.lot.dateAcquired > row.date) {
        fail('INVALID_INPUT', `Check opening lots, transfers and rewards for ${row.symbol} in ${row.accountId}. There are too few units on ${row.date}.`);
      }
      const qty = head.quantity < need ? head.quantity : need;
      result.push(consume(list, head, qty));
      need -= qty;
    }
    return result;
  }

  remaining(): WorkspaceLot[] {
    const entries = [...this.queues.values()].flat();
    return entries.sort((a, b) => a.order - b.order).map((entry) => entry.lot);
  }
}
