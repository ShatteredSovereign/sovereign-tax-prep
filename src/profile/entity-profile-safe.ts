/**
 * Prototype-safe property writes for entity-profile documents (FM-014).
 */
import { fail } from '../core/errors.ts';
import type { EntityProfileRawDoc } from './entity-profile-types.ts';

/** Assign an own enumerable property after rejecting forbidden keys. */
export function assignOwn(target: EntityProfileRawDoc, key: string, value: unknown): void {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    fail('INVALID_INPUT', `Rejected forbidden key "${key}" in input payload`);
  }
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** Build a document from entries after rejecting forbidden keys. */
export function recordFromEntries(entries: Iterable<readonly [string, unknown]>): EntityProfileRawDoc {
  const safe: Array<readonly [string, unknown]> = [];
  for (const [key, value] of entries) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      fail('INVALID_INPUT', `Rejected forbidden key "${key}" in input payload`);
    }
    safe.push([key, value]);
  }
  return Object.fromEntries(safe);
}
