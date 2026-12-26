/**
 * Mandatory-block selection and post-render verification for IRC section 7216 consents (FM-C1).
 */
import { canonicalizeText, countOccurrences, hasHiddenCharacters } from './canonical.ts';
import {
  DISCLOSE_OTHER_P1, DISCLOSE_OTHER_P2, DISCLOSE_PREP_P1, DISCLOSE_PREP_P2, OFFSHORE_MASKED,
  OFFSHORE_UNMASKED_SSN, TIGTA_STATEMENT, USE_P1, USE_P2, verifyMandatoryStatementPins,
} from './verbatim.ts';
import type { ConsentKind, DisclosureContext, MandatoryVariant } from './types.ts';

/** Ordered mandatory statements for a consent variant, plus the offshore statement when applicable. */
export interface MandatoryPlan {
  readonly variant: MandatoryVariant;
  readonly blocks: readonly string[];
}

/** Choose the Rev. Proc. 2013-14 section 5.04 variant. */
export function mandatoryVariantFor(kind: ConsentKind, context: DisclosureContext | undefined): MandatoryVariant {
  if (kind === 'use') return '5.04(1)(c)';
  return context === 'preparation-or-auxiliary' ? '5.04(1)(b)' : '5.04(1)(a)';
}

const VARIANT_PARAGRAPHS: ReadonlyMap<MandatoryVariant, readonly [string, string]> = new Map([
  ['5.04(1)(a)', [DISCLOSE_OTHER_P1, DISCLOSE_OTHER_P2] as const],
  ['5.04(1)(b)', [DISCLOSE_PREP_P1, DISCLOSE_PREP_P2] as const],
  ['5.04(1)(c)', [USE_P1, USE_P2] as const],
]);

/** Offshore statement: the unmasked-SSN wording only when unmasked SSNs are authorized offshore with safeguards. */
export function offshoreStatementFor(includesUnmaskedSsn: boolean): string {
  return includesUnmaskedSsn ? OFFSHORE_UNMASKED_SSN : OFFSHORE_MASKED;
}

/** Build the ordered mandatory plan: variant paragraphs, optional offshore statement, then TIGTA. */
export function mandatoryPlan(variant: MandatoryVariant, offshore: string | undefined): MandatoryPlan {
  const [p1, p2] = VARIANT_PARAGRAPHS.get(variant) ?? [DISCLOSE_OTHER_P1, DISCLOSE_OTHER_P2];
  const blocks = offshore === undefined ? [p1, p2, TIGTA_STATEMENT] : [p1, p2, offshore, TIGTA_STATEMENT];
  return { variant, blocks };
}

/** Locked blocks map for the template renderer. */
export function lockedBlocks(plan: MandatoryPlan, offshore: string | undefined): ReadonlyMap<string, string> {
  const [p1, p2] = VARIANT_PARAGRAPHS.get(plan.variant) ?? [DISCLOSE_OTHER_P1, DISCLOSE_OTHER_P2];
  const m = new Map<string, string>([['MANDATORY_P1', p1], ['MANDATORY_P2', p2], ['TIGTA', TIGTA_STATEMENT]]);
  if (offshore !== undefined) m.set('OFFSHORE', offshore);
  return m;
}

/** Every mandatory statement known, used to detect foreign mandatory text (e.g. a use paragraph on a disclosure). */
const ALL_STATEMENTS: readonly string[] = [
  DISCLOSE_OTHER_P1, DISCLOSE_OTHER_P2, DISCLOSE_PREP_P1, DISCLOSE_PREP_P2, USE_P1, USE_P2,
  OFFSHORE_MASKED, OFFSHORE_UNMASKED_SSN,
];

function blocksAppearOnceInOrder(text: string, blocks: readonly string[]): boolean {
  let cursor = 0;
  for (const block of blocks) {
    const canon = canonicalizeText(block);
    if (countOccurrences(text, canon) !== 1) return false;
    const idx = text.indexOf(canon);
    if (idx < cursor) return false;
    cursor = idx + canon.length;
  }
  return true;
}

function hasForeignStatement(text: string, blocks: readonly string[]): boolean {
  return ALL_STATEMENTS.some((s) => !blocks.includes(s) && text.includes(canonicalizeText(s)));
}

/**
 * Verify rendered consent text: pins intact, no hidden characters, each required mandatory block present
 * exactly once and in the required sequence, and no mandatory statement from another variant.
 */
export function verifyMandatoryBlocks(text: string, plan: MandatoryPlan): boolean {
  if (!verifyMandatoryStatementPins()) return false;
  if (hasHiddenCharacters(text)) return false;
  const canon = canonicalizeText(text);
  if (!blocksAppearOnceInOrder(canon, plan.blocks.map(canonicalizeText))) return false;
  return !hasForeignStatement(canon, plan.blocks);
}
