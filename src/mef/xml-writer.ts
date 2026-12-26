/**
 * Deterministic, injection-safe XML 1.0 serializer for IRS MeF and state e-file documents.
 * - Always starts at byte 0 with <?xml version="1.0" encoding="UTF-8"?> (IRS Pub 5830 §1.3).
 * - Omits empty optional elements (IRS & LDR requirement).
 * - Rejects invalid tag/attribute names, CDATA breakouts, and hidden/control characters (FM-012).
 */
import { hasHiddenCharacters } from '../compliance/documents/canonical.ts';
import { fail } from '../core/errors.ts';

/** Standard UTF-8 XML 1.0 declaration required at byte 0 of every MeF XML file. */
export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';

const XML_NAME_RE = /^[A-Za-z_][A-Za-z0-9._:-]{0,127}$/;
const UNSAFE_STRUCTURED_TEXT_RE = /<|>|\]\]>|<!|<\?/;

const ESCAPE_TABLE: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&apos;'],
]);

/** XML element node for deterministic serialization. */
export interface XmlNode {
  readonly tag: string;
  readonly attrs?: Readonly<Record<string, string | number | undefined>>;
  readonly text?: string | number | boolean;
  readonly children?: readonly (XmlNode | null | undefined)[];
}

/** Escape XML 1.0 special characters deterministically. */
export function escapeXmlText(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ESCAPE_TABLE.get(ch) ?? ch);
}

/** Detect disallowed XML markup, CDATA breakout sequences, or invisible/control chars. */
export function containsUnsafeXmlCharacters(value: string): boolean {
  return hasHiddenCharacters(value) || UNSAFE_STRUCTURED_TEXT_RE.test(value);
}

/** Assert a valid XML element or attribute name (fail-closed). */
function assertXmlName(name: string, kind: 'element' | 'attribute'): void {
  if (!XML_NAME_RE.test(name)) {
    fail('INVALID_INPUT', `Invalid XML ${kind} name: "${name}".`);
  }
}

/** Format element attributes in deterministic declaration order, omitting undefined entries. */
function formatAttrs(attrs: Readonly<Record<string, string | number | undefined>> | undefined): string {
  if (!attrs) return '';
  const parts: string[] = [];
  for (const [key, raw] of Object.entries(attrs)) {
    if (raw === undefined) continue;
    assertXmlName(key, 'attribute');
    const str = String(raw);
    if (hasHiddenCharacters(str)) {
      fail('INVALID_INPUT', `XML attribute "${key}" contains disallowed control or invisible characters.`);
    }
    parts.push(`${key}="${escapeXmlText(str)}"`);
  }
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

/** Helper to create an element node, returning null when an optional text value is empty/undefined. */
export function xmlEl(
  tag: string,
  text: string | number | boolean | undefined | null,
  attrs?: Readonly<Record<string, string | number | undefined>>,
): XmlNode | null {
  if (text === undefined || text === null) return null;
  const str = typeof text === 'string' ? text.trim() : String(text);
  if (str.length === 0) return null;
  return { tag, text: str, ...(attrs ? { attrs } : {}) };
}

/** Helper to create a container element node; omits container if all children are null/undefined and emitEmpty is false. */
export function xmlGroup(
  tag: string,
  children: readonly (XmlNode | null | undefined)[],
  attrs?: Readonly<Record<string, string | number | undefined>>,
  emitEmpty = false,
): XmlNode | null {
  const present = children.filter((c): c is XmlNode => c !== null && c !== undefined);
  if (present.length === 0 && !emitEmpty) return null;
  return { tag, children: present, ...(attrs ? { attrs } : {}) };
}

function serializeNode(node: XmlNode, depth: number): string {
  assertXmlName(node.tag, 'element');
  const indent = '  '.repeat(depth);
  const attrStr = formatAttrs(node.attrs);

  if (node.text !== undefined) {
    const raw = String(node.text);
    if (hasHiddenCharacters(raw)) {
      fail('INVALID_INPUT', `XML element <${node.tag}> contains disallowed control or invisible characters.`);
    }
    return `${indent}<${node.tag}${attrStr}>${escapeXmlText(raw)}</${node.tag}>`;
  }

  const children = (node.children ?? []).filter((c): c is XmlNode => c !== null && c !== undefined);
  if (children.length === 0) {
    return `${indent}<${node.tag}${attrStr}/>`;
  }
  const inner = children.map((child) => serializeNode(child, depth + 1)).join('\n');
  return `${indent}<${node.tag}${attrStr}>\n${inner}\n${indent}</${node.tag}>`;
}

/** Serialize an XML document starting with <?xml version="1.0" encoding="UTF-8"?> at byte 0. */
export function serializeXmlDocument(root: XmlNode): string {
  return `${XML_DECLARATION}\n${serializeNode(root, 0)}\n`;
}
