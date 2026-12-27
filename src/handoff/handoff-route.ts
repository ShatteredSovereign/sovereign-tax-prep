/**
 * Resolve the federal return form for a sovereign.tax-handoff.v1 packet.
 * S-Corp / partnership / C-Corp packets never fall through to Form 1040 Schedule C.
 */
import { fail } from '../core/errors.ts';
import type { EntityProfile, EntityProfileEntityType } from '../profile/entity-profile-types.ts';

/** Federal forms that a tax handoff can compute. */
export type HandoffReturnForm = '1040' | '1120-S' | '1065' | '1120';

const FORM_ALIASES: ReadonlyMap<string, HandoffReturnForm> = new Map([
  ['1040', '1040'], ['form1040', '1040'], ['schedulec', '1040'], ['schedule_c', '1040'],
  ['1120s', '1120-S'], ['1120-s', '1120-S'], ['form1120s', '1120-S'],
  ['1065', '1065'], ['form1065', '1065'],
  ['1120', '1120'], ['form1120', '1120'],
]);

const ENTITY_TYPE_FORMS: ReadonlyMap<string, HandoffReturnForm> = new Map([
  ['s_corp', '1120-S'], ['scorp', '1120-S'], ['s_corporation', '1120-S'],
  ['partnership', '1065'], ['llc_multi', '1065'], ['multi_member_llc', '1065'],
  ['c_corp', '1120'], ['ccorp', '1120'], ['c_corporation', '1120'], ['corporation', '1120'],
  ['sole_prop', '1040'], ['sole_proprietor', '1040'], ['smllc', '1040'], ['llc', '1040'],
  ['individual', '1040'], ['schedule_c', '1040'],
]);

function normalizeToken(raw: string): string {
  return raw.trim().toLowerCase().replaceAll(/[\s-]+/g, '_');
}

function formFromToken(raw: string | undefined): HandoffReturnForm | undefined {
  if (raw === undefined) return undefined;
  const compact = raw.trim().toLowerCase().replaceAll(/[\s_]+/g, '');
  const dashed = raw.trim().toLowerCase();
  return FORM_ALIASES.get(compact) ?? FORM_ALIASES.get(dashed) ?? FORM_ALIASES.get(normalizeToken(raw));
}

function formFromEntityType(raw: string | undefined): HandoffReturnForm | undefined {
  if (raw === undefined) return undefined;
  return ENTITY_TYPE_FORMS.get(normalizeToken(raw));
}

function readStringField(obj: Record<string, unknown>, key: string): string | undefined {
  const value = obj[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function nestedRecord(obj: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const value = obj[key];
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

const HINT_NESTS: readonly string[] = ['entity', 'profile', 'entityProfile', 'company'];

function firstDefinedForm(candidates: readonly (HandoffReturnForm | undefined)[]): HandoffReturnForm | undefined {
  for (const form of candidates) {
    if (form !== undefined) return form;
  }
  return undefined;
}

function hintFrom(obj: Record<string, unknown>, key: string): string | undefined {
  const direct = readStringField(obj, key);
  if (direct !== undefined) return direct;
  for (const nest of HINT_NESTS) {
    const rec = nestedRecord(obj, nest);
    const nested = rec !== undefined ? readStringField(rec, key) : undefined;
    if (nested !== undefined) return nested;
  }
  return undefined;
}

function putHint(
  target: { form?: string; returnType?: string; entityType?: string },
  key: 'form' | 'returnType' | 'entityType',
  value: string | undefined,
): void {
  if (value !== undefined) target[key] = value;
}

/** Read form / returnType / entityType tokens from a handoff object. */
function readHandoffFormHints(obj: Record<string, unknown>): {
  readonly form?: string;
  readonly returnType?: string;
  readonly entityType?: string;
} {
  const hints: { form?: string; returnType?: string; entityType?: string } = {};
  putHint(hints, 'form', hintFrom(obj, 'form'));
  putHint(hints, 'returnType', hintFrom(obj, 'returnType'));
  putHint(hints, 'entityType', hintFrom(obj, 'entityType'));
  return hints;
}

function formFromHints(hints: { readonly form?: string; readonly returnType?: string; readonly entityType?: string }): HandoffReturnForm | undefined {
  return firstDefinedForm([
    formFromToken(hints.form),
    formFromToken(hints.returnType),
    formFromEntityType(hints.entityType),
    formFromToken(hints.entityType),
  ]);
}

function formFromProfile(profile: EntityProfile | undefined): HandoffReturnForm | undefined {
  if (profile?.entityType === undefined) return undefined;
  return formFromEntityType(profile.entityType);
}

function asHandoffRecord(payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return {};
  return payload as Record<string, unknown>;
}

/** Resolve the computation form. `--form` wins, then handoff tokens, then the entity profile. */
export function resolveHandoffReturnForm(
  payload: unknown,
  formOverride: string | undefined,
  profile: EntityProfile | undefined,
): HandoffReturnForm {
  const obj = asHandoffRecord(payload);
  if (formOverride !== undefined && formOverride.trim() !== '') {
    const overridden = formFromToken(formOverride) ?? formFromEntityType(formOverride);
    if (overridden === undefined) fail('INVALID_INPUT', `Unsupported --form override: "${formOverride}"`);
    return overridden;
  }
  const fromHandoff = formFromHints(readHandoffFormHints(obj));
  if (fromHandoff !== undefined) return fromHandoff;
  return formFromProfile(profile) ?? '1040';
}

/** Map a resolved form back to a canonical entityType token. */
export function entityTypeForForm(form: HandoffReturnForm, hinted?: string): EntityProfileEntityType | 'sole_prop' {
  if (hinted !== undefined) {
    const mapped = formFromEntityType(hinted);
    if (mapped === form) return normalizeToken(hinted) as EntityProfileEntityType;
  }
  if (form === '1120-S') return 's_corp';
  if (form === '1065') return 'partnership';
  if (form === '1120') return 'c_corp';
  return 'sole_prop';
}
