/**
 * Assemble a GeneratedDocument from canonical Markdown into the requested output format.
 */
import { canonicalizeText } from './canonical.ts';
import { renderHtml, renderPdf, renderPlainText } from './layout.ts';
import { sha256Hex } from './verbatim.ts';
import type { GeneratedDocument, MandatoryVariant, OutputFormat } from './types.ts';

/** Metadata describing the document being assembled. */
export interface DocumentMeta {
  readonly templateId: string;
  readonly templateVersion: string;
  readonly title: string;
  readonly consent: boolean;
  readonly electronic: boolean;
  readonly signerLabels: readonly string[];
  readonly mandatoryBlocks?: readonly string[];
  readonly mandatoryVariant?: MandatoryVariant;
  readonly warnings: readonly string[];
}

function contentFor(markdown: string, format: OutputFormat, meta: DocumentMeta): string | Uint8Array {
  if (format === 'markdown') return markdown;
  if (format === 'text') return renderPlainText(markdown);
  if (format === 'pdf') return renderPdf(markdown);
  return renderHtml(markdown, {
    title: meta.title,
    consent: meta.consent,
    electronic: meta.electronic,
    signerLabels: meta.signerLabels,
  });
}

/** Build the generated document with deterministic id and content hashes. */
export function assembleDocument(markdown: string, format: OutputFormat, meta: DocumentMeta): GeneratedDocument {
  const canonicalText = canonicalizeText(markdown).trim() + '\n';
  const canonicalTextSha256 = sha256Hex(canonicalText);
  const doc: GeneratedDocument = {
    documentId: `${meta.templateId}-${canonicalTextSha256.slice(0, 16)}`,
    templateId: meta.templateId,
    templateVersion: meta.templateVersion,
    format,
    content: contentFor(canonicalText, format, meta),
    canonicalText,
    canonicalTextSha256,
    warnings: meta.warnings,
    ...(meta.mandatoryBlocks ? { mandatoryBlocksSha256: meta.mandatoryBlocks.map((b) => sha256Hex(b)) } : {}),
    ...(meta.mandatoryVariant ? { mandatoryVariant: meta.mandatoryVariant } : {}),
  };
  return doc;
}
