/**
 * Canonical text normalization and invisible-character detection for compliance documents.
 * Canonicalization (spec 4.2): Unicode NFC, LF line endings, collapse runs of spaces/tabs within a
 * line to one space, trim line ends. Punctuation, capitalization, and quote characters are preserved.
 */
import { fail } from '../../core/errors.ts';

const INVISIBLE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160], [0x17b4, 0x17b5],
  [0x180b, 0x180e], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x206f], [0x3164, 0x3164],
  [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xe0000, 0xe0fff],
];

function isControlCodePoint(cp: number): boolean {
  if (cp === 0x09 || cp === 0x0a || cp === 0x0d) return false;
  return cp < 0x20 || (cp >= 0x7f && cp <= 0x9f);
}

/** True when text contains invisible, bidi, or disallowed control characters. */
export function hasHiddenCharacters(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (isControlCodePoint(cp) || INVISIBLE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi)) return true;
  }
  return false;
}

/** Reject text carrying invisible, bidi, or control characters; returns the text unchanged otherwise. */
export function assertVisibleText(text: string, label: string): string {
  if (hasHiddenCharacters(text)) {
    fail('INVALID_INPUT', `${label} contains invisible, bidirectional, or control characters`);
  }
  return text;
}

/** Normalize displayed text for hashing and mandatory-block verification. */
export function canonicalizeText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').replace(/ +$/, ''))
    .join('\n');
}

/** Count non-overlapping occurrences of needle in haystack. */
export function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx >= 0) {
    count += 1;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}
