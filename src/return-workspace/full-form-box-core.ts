/**
 * Shared Government Form box builders for live business and investment sheets.
 */
import { crossFootColumns } from '../workpapers/crossfoot.ts';
import type { GovernmentFormBox, GovernmentFormId } from '../workpapers/types.ts';
import type { IrsCatalogLine } from '../ui/irs-form-lines.ts';

export type { GovernmentFormBox } from '../workpapers/types.ts';

export type AmountMap = ReadonlyMap<string, number>;

/** Build one numbered form box. A null amount marks the official line unsupported. */
export function box(
  formId: GovernmentFormId,
  line: string,
  label: string,
  amount: number | null,
): GovernmentFormBox {
  return boxWithBeginning({ formId, line, label, amount, beginning: null });
}

/** Inputs for a Schedule L box with beginning and ending amounts. */
export interface ScheduleLBoxInput {
  readonly formId: GovernmentFormId;
  readonly line: string;
  readonly label: string;
  readonly amount: number | null;
  readonly beginning: number | null;
}

/** Build a Schedule L box with beginning-of-year and end-of-year amounts. */
export function boxWithBeginning(input: ScheduleLBoxInput): GovernmentFormBox {
  const { formId, line, label, amount, beginning } = input;
  const unsupported = amount === null;
  return {
    formId,
    boxId: `${formId}:${line}`,
    line,
    label,
    irsCitation: unsupported ? `${label} — unsupported` : label,
    columns: crossFootColumns(beginning, amount ?? 0, null),
    drillDown: { kind: 'workpaper', workpaperId: `wp:${formId}:${line}`, sources: [] },
    reviewBadge: false,
    pyFlags: [],
    unsupported,
  };
}

/** Emit every catalog line, marking lines absent from the amount map unsupported. */
export function catalogBoxes(formId: GovernmentFormId, lines: readonly IrsCatalogLine[], amounts: AmountMap): GovernmentFormBox[] {
  return lines.map(([line, label]) => box(formId, line, label, amounts.has(line) ? amounts.get(line) ?? 0 : null));
}
