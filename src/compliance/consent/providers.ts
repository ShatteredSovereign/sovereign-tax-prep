/**
 * AI provider registry for the section 7216 consent gate. Recipient names are the legal names printed
 * on consents. Cloud providers are treated as possibly offshore unless the firm documents US-only
 * processing and access. Lookups use a Map so untrusted provider ids cannot reach object prototypes (FM-026).
 */
import type { ProviderId } from '../documents/types.ts';

/** Static description of an AI provider: its consent recipient names, locality, and offshore exposure. */
export interface ProviderDescriptor {
  readonly id: ProviderId;
  readonly recipientNames: readonly string[];
  readonly locality: 'local' | 'cloud';
  readonly offshorePossible: boolean;
}

const REGISTRY: ReadonlyMap<string, ProviderDescriptor> = new Map<string, ProviderDescriptor>([
  ['openai', { id: 'openai', recipientNames: ['OpenAI, L.L.C.'], locality: 'cloud', offshorePossible: true }],
  ['anthropic', { id: 'anthropic', recipientNames: ['Anthropic, PBC'], locality: 'cloud', offshorePossible: true }],
  ['xai', { id: 'xai', recipientNames: ['X.AI LLC'], locality: 'cloud', offshorePossible: true }],
  ['gemini', { id: 'gemini', recipientNames: ['Google LLC'], locality: 'cloud', offshorePossible: true }],
  ['openrouter', { id: 'openrouter', recipientNames: ['OpenRouter, Inc.'], locality: 'cloud', offshorePossible: true }],
  ['ollama-local', { id: 'ollama-local', recipientNames: ['Local Ollama (same machine)'], locality: 'local', offshorePossible: false }],
]);

/** Fixed identifiers for offline checks. No socket or provider account is used. */
export const REVIEW_HOSTS: ReadonlyMap<string, string> = new Map([
  ['openai', 'api.openai.com'], ['anthropic', 'api.anthropic.com'], ['xai', 'api.x.ai'],
  ['gemini', 'generativelanguage.googleapis.com'], ['openrouter', 'openrouter.ai'],
  ['ollama-local', '127.0.0.1'], ['deterministic', '127.0.0.1'], ['named-recipient', 'paper'],
]);

/** Look up a provider descriptor; undefined for unknown ids. */
export function lookupProvider(id: unknown): ProviderDescriptor | undefined {
  return typeof id === 'string' ? REGISTRY.get(id) : undefined;
}

/** List registered providers. */
export function listProviders(): ProviderDescriptor[] {
  return [...REGISTRY.values()];
}

/** Normalize a recipient name for comparison (NFC, collapsed whitespace, case-insensitive). */
export function normalizeRecipient(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

const MAX_IPV4_OCTET = 255;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', '::1', '[::1]', 'localhost']);

/** True only for exact loopback hosts (FM-C4: a remote endpoint labeled local is not local). */
export function isLoopbackHost(host: unknown): boolean {
  if (typeof host !== 'string') return false;
  const h = host.trim().toLowerCase();
  if (LOOPBACK_HOSTS.has(h)) return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) && h.split('.').every((p) => Number(p) <= MAX_IPV4_OCTET);
}
