/**
 * GLBA / FTC Privacy Rule simplified client privacy notice generator (16 C.F.R. sections 313.4-313.6).
 * Refuses the simplified notice when the firm shares beyond the sections 313.14/313.15 exceptions.
 */
import { fail } from '../../core/errors.ts';
import { assertFormat, assertSafeComplianceInput, requireYear, validateFirm } from './input-guards.ts';
import { assembleDocument } from './output.ts';
import { escapeMarkdown, escapePlain, renderTemplate, type TemplateValue } from './render-template.ts';
import { GLBA_NOTICE_TEMPLATE, GLBA_TEMPLATE_VERSION } from './templates-engagement.ts';
import type { GeneratedDocument, GlbaNoticeInput, OutputFormat } from './types.ts';

const NO_BLOCKS: ReadonlyMap<string, string> = new Map();

/** Message returned when the simplified notice is not available to the firm. */
export const FULL_NOTICE_REQUIRED =
  'This firm shares nonpublic personal information beyond the GLBA sections 313.14 and 313.15 exceptions, so the simplified notice is not permitted. A full privacy notice with 16 C.F.R. section 313.6(a)(2)-(6) content, including opt-out rights, is required (the Appendix A model form is the safer format).';

function escapeFor(format: OutputFormat): (value: string) => string {
  if (format === 'html') return escapePlain;
  if (format === 'markdown') return escapeMarkdown;
  return escapePlain;
}

/** Generate the simplified annual or initial GLBA privacy notice. */
export function generateGlbaPrivacyNotice(input: GlbaNoticeInput, format: OutputFormat = 'markdown'): GeneratedDocument {
  assertSafeComplianceInput(input);
  const fmt = assertFormat(format);
  const firm = validateFirm(input.firm);
  if (firm.sharesBeyondExceptions) fail('INVALID_INPUT', FULL_NOTICE_REQUIRED);
  if (typeof input.annual !== 'boolean') fail('INVALID_INPUT', 'annual must be a boolean');
  const v = new Map<string, TemplateValue>([
    ['firmName', firm.firmName],
    ['firmEmail', firm.firmEmail],
    ['noticeYear', requireYear(input.noticeYear, 'noticeYear')],
    ['noticeKind', input.annual ? 'Annual' : 'Initial'],
    ['cloudAiUsed', input.cloudAiUsed],
    ['firmPhone', typeof firm.firmPhone === 'string' && firm.firmPhone.trim().length > 0 ? firm.firmPhone : false],
  ]);
  const markdown = renderTemplate(GLBA_NOTICE_TEMPLATE, { values: v, blocks: NO_BLOCKS, escape: escapeMarkdown });
  const rendered = fmt === 'markdown' ? markdown : renderTemplate(GLBA_NOTICE_TEMPLATE, { values: v, blocks: NO_BLOCKS, escape: escapeFor(fmt) });
  const meta = {
    templateId: 'glba-privacy-notice-simplified',
    templateVersion: GLBA_TEMPLATE_VERSION,
    title: 'Client Privacy Notice',
    consent: false,
    electronic: false,
    signerLabels: [],
    warnings: ['Draft for CPA/counsel review. Not legal advice.'],
  };
  const base = assembleDocument(rendered, fmt, meta);
  const md = assembleDocument(markdown, 'markdown', meta);
  return { ...base, canonicalText: md.canonicalText, canonicalTextSha256: md.canonicalTextSha256, documentId: md.documentId };
}
