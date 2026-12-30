/**
 * Safe readers for working-return request bodies.
 */
export function readText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function readFlag(value: unknown): boolean {
  return value === true;
}
