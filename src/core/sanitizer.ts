/**
 * Deterministic zero-LLM input sanitizer (FM-012, FM-014, FM-016, FM-019).
 */
import { fail } from './errors.ts';

const INVISIBLE_AND_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_JSON_DEPTH = 32;
const FORMULA_PREFIX = /^[\t\r\n ]*[=+\-@]/;

/** Operation `sanitizeText`. */
export function sanitizeText(input: string): string {
  return input.replace(INVISIBLE_AND_BIDI, '').trim();
}

/** Operation `neutralizeSpreadsheetCell`. */
export function neutralizeSpreadsheetCell(value: string): string {
  const clean = sanitizeText(value);
  return FORMULA_PREFIX.test(clean) ? `'${clean}` : clean;
}

function assertSafeRecord(obj: Record<string, unknown>, depth: number): void {
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      fail('INVALID_INPUT', `Rejected forbidden key "${key}" in input payload`);
    }
    assertSafeJsonObject(obj[key], depth + 1);
  }
}

/** Operation `assertSafeJsonObject`. */
export function assertSafeJsonObject(value: unknown, depth = 0): void {
  if (depth > MAX_JSON_DEPTH) fail('INVALID_INPUT', 'JSON nesting depth exceeded maximum limit (32)');
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) assertSafeJsonObject(item, depth + 1);
    return;
  }
  assertSafeRecord(value as Record<string, unknown>, depth);
}
