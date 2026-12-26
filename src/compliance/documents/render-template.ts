/**
 * Strict, deterministic placeholder + conditional template renderer for compliance documents.
 * - Unknown or missing placeholders are errors, never empty strings.
 * - `{{#if flag}}...{{else}}...{{/if}}` and `{{#unless flag}}...{{/unless}}` conditionals.
 * - Mandatory statutory blocks are injected only from locked constants via `{{>BLOCK}}` tokens,
 *   so editing a template body can never alter mandatory language (FM-C1).
 * - Substituted values are escaped per output format and rejected if they carry hidden characters.
 * - No clock, randomness, or network access: identical inputs render byte-identical output.
 */
import { fail } from '../../core/errors.ts';
import { assertVisibleText } from './canonical.ts';

/** Scalar or flag value usable in a template. */
export type TemplateValue = string | number | boolean;

/** Rendering context: placeholder values, flags, and locked blocks. Conditionals treat a non-empty string as true. */
export interface RenderContext {
  readonly values: ReadonlyMap<string, TemplateValue>;
  readonly blocks: ReadonlyMap<string, string>;
  readonly escape: (value: string) => string;
}

type Node =
  | { readonly t: 'text'; readonly s: string }
  | { readonly t: 'var'; readonly name: string }
  | { readonly t: 'block'; readonly name: string }
  | { readonly t: 'if'; readonly name: string; readonly unless: boolean; readonly yes: Node[]; readonly no: Node[] };

const TOKEN = /\{\{([^{}]*)\}\}/g;
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
const MAX_TEMPLATE_DEPTH = 8;

interface Cursor { readonly tokens: readonly string[]; index: number }

function tokenize(template: string): string[] {
  const out: string[] = [];
  let last = 0;
  for (const m of template.matchAll(TOKEN)) {
    if (m.index > last) out.push(template.slice(last, m.index));
    out.push(`\u0001${(m[1] ?? '').trim()}`);
    last = m.index + m[0].length;
  }
  if (last < template.length) out.push(template.slice(last));
  if (out.some((t) => !t.startsWith('\u0001') && (t.includes('{{') || t.includes('}}')))) {
    fail('INVALID_INPUT', 'Template contains an unbalanced "{{" or "}}"');
  }
  return out;
}

function parseVar(tag: string): Node {
  if (tag.startsWith('>')) {
    const name = tag.slice(1);
    if (!NAME.test(name)) fail('INVALID_INPUT', `Invalid block token "{{>${name}}}"`);
    return { t: 'block', name };
  }
  if (!NAME.test(tag)) fail('INVALID_INPUT', `Invalid placeholder "{{${tag}}}"`);
  return { t: 'var', name: tag };
}

function parseConditional(cur: Cursor, tag: string, depth: number): Node {
  const unless = tag.startsWith('#unless ');
  const name = tag.slice(unless ? 8 : 4).trim();
  if (!NAME.test(name)) fail('INVALID_INPUT', `Invalid conditional "{{${tag}}}"`);
  const end = unless ? '/unless' : '/if';
  const yes = parseNodes(cur, depth + 1, true);
  let no: Node[] = [];
  if (cur.tokens[cur.index] === '\u0001else') {
    if (unless) fail('INVALID_INPUT', '{{else}} is not supported inside {{#unless}}');
    cur.index += 1;
    no = parseNodes(cur, depth + 1, true);
  }
  if (cur.tokens[cur.index] !== `\u0001${end}`) fail('INVALID_INPUT', `Missing {{/${unless ? 'unless' : 'if'}}} for "${name}"`);
  cur.index += 1;
  return { t: 'if', name, unless, yes, no };
}

function isClosingTag(tag: string): boolean {
  return tag === 'else' || tag.startsWith('/');
}

function isConditionalTag(tag: string): boolean {
  return tag.startsWith('#if ') || tag.startsWith('#unless ');
}

function parseTag(cur: Cursor, tag: string, depth: number): Node {
  cur.index += 1;
  return isConditionalTag(tag) ? parseConditional(cur, tag, depth) : parseVar(tag);
}

function consumeToken(cur: Cursor, tok: string, depth: number, nested: boolean): Node | 'close' | undefined {
  if (!tok.startsWith('\u0001')) {
    cur.index += 1;
    return { t: 'text', s: tok };
  }
  if (!isClosingTag(tok.slice(1))) return parseTag(cur, tok.slice(1), depth);
  if (!nested) fail('INVALID_INPUT', 'Unexpected template tag "{{' + tok.slice(1) + '}}"');
  return 'close';
}

function parseNodes(cur: Cursor, depth: number, nested: boolean): Node[] {
  if (depth > MAX_TEMPLATE_DEPTH) fail('INVALID_INPUT', 'Template conditional nesting too deep');
  const nodes: Node[] = [];
  while (cur.index < cur.tokens.length) {
    const tok = cur.tokens[cur.index] ?? '';
    const step = consumeToken(cur, tok, depth, nested);
    if (step === 'close') return nodes;
    if (step !== undefined) nodes.push(step);
  }
  if (nested) fail('INVALID_INPUT', 'Unclosed template conditional');
  return nodes;
}

function truthy(ctx: RenderContext, name: string): boolean {
  const v = ctx.values.get(name);
  if (v === undefined) fail('INVALID_INPUT', `Missing template flag "${name}"`);
  if (typeof v === 'boolean') return v;
  return String(v).trim().length > 0;
}

function renderVar(ctx: RenderContext, name: string): string {
  const v = ctx.values.get(name);
  if (v === undefined) fail('INVALID_INPUT', `Missing required placeholder "{{${name}}}"`);
  if (typeof v === 'boolean') fail('INVALID_INPUT', `Placeholder "{{${name}}}" is a flag, not a value`);
  const s = String(v);
  if (s.trim().length === 0) fail('INVALID_INPUT', `Placeholder "{{${name}}}" is blank`);
  return ctx.escape(assertVisibleText(s, `Placeholder "${name}"`));
}

function renderNodes(nodes: readonly Node[], ctx: RenderContext): string {
  let out = '';
  for (const n of nodes) {
    if (n.t === 'text') out += n.s;
    else if (n.t === 'var') out += renderVar(ctx, n.name);
    else if (n.t === 'block') out += renderBlock(ctx, n.name);
    else out += renderNodes(truthy(ctx, n.name) !== n.unless ? n.yes : n.no, ctx);
  }
  return out;
}

function renderBlock(ctx: RenderContext, name: string): string {
  const b = ctx.blocks.get(name);
  if (b === undefined) fail('INVALID_INPUT', `Unknown mandatory block "{{>${name}}}"`);
  return b;
}

/** Render a template strictly; throws on any unknown, missing, or blank placeholder. */
export function renderTemplate(template: string, ctx: RenderContext): string {
  const cur: Cursor = { tokens: tokenize(template), index: 0 };
  return renderNodes(parseNodes(cur, 0, false), ctx);
}

/** Escape a substituted value for HTML output. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escape a substituted value for Markdown output (inline markup and raw HTML neutralized). */
export function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}[\]<>#|]/g, (c) => `\\${c}`).replace(/\s*\n\s*/g, ' ');
}

/** Identity escape for plain-text output (newlines flattened so values cannot forge lines). */
export function escapePlain(value: string): string {
  return value.replace(/\s*\n\s*/g, ' ');
}
