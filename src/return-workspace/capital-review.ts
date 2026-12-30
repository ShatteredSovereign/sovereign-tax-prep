/** Annual Schedule D special-rate worksheet results. A blank is not a reviewed zero. */
import { fail } from '../core/errors.ts';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import type { ReturnWorkspace } from './types.ts';

function reviewedRate(raw: unknown, line: string): number | undefined {
  const label = 'Schedule D line ' + line;
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Complete both Schedule D fields.');
  if (!raw.trim()) return undefined;
  if (!/\d/.test(raw)) fail('INVALID_INPUT', 'Check the amount for ' + label + '.');
  const amount = parseDollarAmountToCents(raw, label);
  if (amount < 0) fail('INVALID_INPUT', label + ' cannot be negative.');
  return amount;
}

/** Keep rate buckets separate from disposition income already included on lines 15 and 16. */
export function saveCapitalReview(ws: ReturnWorkspace, body: { readonly gain28?: unknown; readonly unrecaptured?: unknown }): ReturnWorkspace {
  if (ws.form !== '1040') fail('INVALID_INPUT', 'Use this workpaper on an individual return.');
  const gain28Cents = reviewedRate(body['gain28'], '18');
  const unrecapturedCents = reviewedRate(body['unrecaptured'], '19');
  const specialGains = { gain28Cents, unrecapturedCents };
  return {
    ...ws, individual: { ...ws.individual, specialGains },
    audit: [...ws.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Schedule D worksheet amounts' }],
  };
}
