/** Compare supporting rows by a verified property or issuer, never by column position or public display name. */
import type { GovernmentFormBox } from '../workpapers/types.ts';
import type { ReturnWorkspace } from './types.ts';

type Annual = ReturnWorkspace['individual'];
type Issuer = NonNullable<Annual['scheduleK1s']>[number];

function privateIssuer(row: Issuer) {
  const digits = row.entityEin.replace('-', '');
  if (!/^(?!00)\d{9}$/.test(digits)) return undefined;
  return row.entityType + '/' + digits;
}

function uniqueRows(ids: readonly (string | undefined)[]) {
  const index = new Map<string, number | null>();
  ids.forEach((id, i) => {
    if (id?.trim()) index.set(id, index.has(id) ? null : i + 1);
  });
  return index;
}

function positions(current: readonly (string | undefined)[], prior: readonly (string | undefined)[]) {
  const earlier = uniqueRows(prior);
  const linked = new Map<number, number>();
  for (const [id, i] of uniqueRows(current)) {
    const row = earlier.get(id);
    if (i && row) linked.set(i, row);
  }
  return linked;
}

/** Only aligned numeric boxes leave this closure. The private issuer keys never enter the response. */
export function priorScheduleE(current: Annual, prior: Annual, boxes: readonly GovernmentFormBox[]) {
  const rentals = positions(current.scheduleEProperties.map(p => p.rentalId), prior.scheduleEProperties.map(p => p.rentalId));
  const issuers = positions((current.scheduleK1s ?? []).map(privateIssuer), (prior.scheduleK1s ?? []).map(privateIssuer));
  const values = new Map(boxes.filter(b => b.formId === 'schE').map(b => [b.line, b]));
  return (line: string) => {
    const match = /^(\d+[a-z]?)-([PKR])(\d+)$/.exec(line);
    if (!match) return values.get(line);
    const [, number, slot, index] = match;
    const old = (slot === 'P' ? rentals : issuers).get(Number(index));
    if (!old) return undefined;
    // 13 compares combined interest across years. No old 13a or 13b exists on a 2025 schedule.
    return values.get(String(number) + '-' + String(slot) + String(old));
  };
}
