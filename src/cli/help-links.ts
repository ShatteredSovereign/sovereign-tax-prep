/**
 * Interactive --help Star + Feedback links and neutral diagnostic cross-hints on unsupported inputs.
 */
import { extname } from 'node:path';
import { REPO_URL } from './update-notice.ts';

/** Local update and support actions shown together in the command list. */
export const MAINTENANCE_HELP = [
  '  check-update [--from <version>]              Show zero-telemetry update guide + local changelog delta',
  '  whats-new [--all] [--peek] [--json]          Show dismissible local What\'s New notes',
  '  feedback                                     Print feedback & bug report link',
] as const;

const UNSUPPORTED_EXT_HINTS: ReadonlyMap<string, string> = new Map([
  ['.pdf', 'Unsupported .pdf input for stax. Extract text from PDFs with sovereign-pdf-extract (https://github.com/ShatteredSovereign/sovereign-pdf-extract) or convert PDF tables with sovereign-pdf-to-xlsx.'],
  ['.docx', 'Unsupported .docx input for stax. Extract OOXML documents with sovereign-ooxml-text-extract (https://github.com/ShatteredSovereign/sovereign-ooxml-text-extract).'],
  ['.xlsx', 'Unsupported .xlsx input for stax. Extract OOXML spreadsheets with sovereign-ooxml-text-extract (https://github.com/ShatteredSovereign/sovereign-ooxml-text-extract).'],
  ['.pptx', 'Unsupported .pptx input for stax. Extract OOXML decks with sovereign-ooxml-text-extract (https://github.com/ShatteredSovereign/sovereign-ooxml-text-extract).'],
  ['.txf', 'For .txf / UltraTax / Drake / CCH / Lacerte export adapters, use sovereign-tax-export (https://github.com/ShatteredSovereign/sovereign-tax-export).'],
]);

/** Operation `getCrossHintForInputPath`. */
export function getCrossHintForInputPath(filePath: string): string | null {
  const ext = extname(filePath).toLowerCase();
  return UNSUPPORTED_EXT_HINTS.get(ext) ?? null;
}

/** Operation `formatInteractiveHelpFooter`. */
export function formatInteractiveHelpFooter(interactive: boolean): string {
  if (!interactive) return '';
  return [
    '',
    `Star on GitHub: ${REPO_URL}`,
    `Send Feedback:  ${REPO_URL}/issues/new`,
  ].join('\n');
}
