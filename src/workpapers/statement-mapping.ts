/**
 * Click-to-map fields on arbitrary non-standard statements (talent / NIL / IP royalty
 * recaps, custom CSV/PDF text) saved as reusable local Payer Templates.
 */
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import { neutralizeSpreadsheetCell, sanitizeText } from '../core/sanitizer.ts';
import type { PayerTemplate, StatementFieldMapping } from './types.ts';

const MAX_STATEMENT_CHARS = 200_000;
const MAX_TOKENS = 4_000;
const MONEY_TOKEN = /^-?\$?\d{1,3}(?:,\d{3})*(?:\.\d{2})?$|^-?\$?\d+(?:\.\d{2})?$/;

/** Tokenized statement ready for click-to-map. */
export interface TokenizedStatement {
  readonly tokens: readonly string[];
  readonly sourceKind: PayerTemplate['statementKind'];
}

function assertStatementText(text: string): string {
  if (text.length > MAX_STATEMENT_CHARS) fail('INVALID_INPUT', 'Statement text exceeds the 200,000 character limit.');
  return text.replaceAll('\u0000', '');
}

/** Tokenize CSV, PDF-extracted text, or pasted recap statements. */
export function tokenizeStatement(text: string, sourceKind: PayerTemplate['statementKind']): TokenizedStatement {
  const clean = assertStatementText(text);
  const raw = sourceKind === 'csv'
    ? clean.split(/[\n,;\t]+/)
    : clean.split(/[\s;|]+/);
  const tokens = raw.map((token) => sanitizeText(token)).filter((token) => token.length > 0);
  if (tokens.length > MAX_TOKENS) fail('INVALID_INPUT', 'Statement produced more tokens than the mapper allows.');
  return { tokens, sourceKind };
}

/** Parse a money token into integer cents. Fail closed on non-money tokens. */
export function parseMoneyTokenToCents(token: string): Cents {
  const trimmed = sanitizeText(token);
  if (!MONEY_TOKEN.test(trimmed)) fail('INVALID_INPUT', `Token "${token}" is not a money amount.`);
  const negative = trimmed.startsWith('-') || trimmed.startsWith('-$');
  const digits = trimmed.replaceAll(/[-$,]/g, '');
  const [wholeRaw, fracRaw] = digits.split('.');
  const whole = Number(wholeRaw ?? '0');
  const frac = Number((fracRaw ?? '00').padEnd(2, '0').slice(0, 2));
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) {
    fail('INVALID_INPUT', `Token "${token}" is not a safe money amount.`);
  }
  const cents = whole * 100 + frac;
  return assertCents(negative ? -cents : cents, 'mappedAmount');
}

/** Map a clicked token onto a tax field. */
export function mapStatementField(input: {
  readonly fieldId: string;
  readonly tokenIndex: number;
  readonly tokens: readonly string[];
  readonly taxField: string;
}): StatementFieldMapping {
  if (!Number.isInteger(input.tokenIndex) || input.tokenIndex < 0 || input.tokenIndex >= input.tokens.length) {
    fail('INVALID_INPUT', 'Click-to-map token index is out of range.');
  }
  const tokenText = input.tokens[input.tokenIndex] ?? '';
  const taxField = sanitizeText(input.taxField);
  if (taxField.length === 0) fail('INVALID_INPUT', 'Mapped tax field is required.');
  return {
    fieldId: sanitizeText(input.fieldId) || `map_${String(input.tokenIndex)}`,
    tokenIndex: input.tokenIndex,
    tokenText: neutralizeSpreadsheetCell(tokenText),
    taxField,
    amountCents: parseMoneyTokenToCents(tokenText),
  };
}

/** Save a reusable local payer template from click-to-map results. */
export function savePayerTemplate(input: {
  readonly templateId: string;
  readonly payerName: string;
  readonly statementKind: PayerTemplate['statementKind'];
  readonly mappings: readonly StatementFieldMapping[];
}): PayerTemplate {
  const payerName = sanitizeText(input.payerName);
  const templateId = sanitizeText(input.templateId);
  if (payerName.length === 0 || templateId.length === 0) {
    fail('INVALID_INPUT', 'Payer template requires templateId and payerName.');
  }
  if (input.mappings.length === 0) fail('INVALID_INPUT', 'Payer template requires at least one mapped field.');
  return { templateId, payerName, statementKind: input.statementKind, mappings: input.mappings };
}

/** Re-apply a saved template to a newly tokenized statement of the same layout. */
export function applyPayerTemplate(template: PayerTemplate, tokens: readonly string[]): readonly StatementFieldMapping[] {
  return template.mappings.map((mapping) => mapStatementField({
    fieldId: mapping.fieldId,
    tokenIndex: mapping.tokenIndex,
    tokens,
    taxField: mapping.taxField,
  }));
}
