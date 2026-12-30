/**
 * Schedule L beginning and ending amounts for Forms 1120-S and 1065.
 */
import type { ScheduleLColumnInput } from '../federal/business-types.ts';
import { BALANCE_SHEET } from '../federal/schedule-l-lines.ts';
import { computeScheduleLColumn } from '../federal/schedule-l.ts';
import type { IrsCatalogLine } from '../ui/irs-form-lines.ts';
import type { GovernmentFormBox, GovernmentFormId } from '../workpapers/types.ts';
import { boxWithBeginning, type AmountMap } from './full-form-box-core.ts';

function scheduleLAmounts(col: ScheduleLColumnInput | undefined, partnership: boolean): AmountMap {
  const map = new Map<string, number>();
  if (!col) return map;
  const lineIndex = partnership ? 1 : 0;
  for (const row of BALANCE_SHEET) {
    const line = row[lineIndex];
    const field = row[2];
    if (line !== '') map.set(line, col[field] ?? 0);
  }
  const totals = computeScheduleLColumn(col, 'Schedule L');
  const [assets, liabilitiesAndEquity] = partnership ? ['14', '22'] as const : ['15', '27'] as const;
  map.set(assets, totals.totalAssetsCents);
  map.set(liabilitiesAndEquity, totals.totalLiabilitiesAndEquityCents);
  return map;
}

/** Build Schedule L boxes with beginning and ending columns. */
export function scheduleLBoxes(
  formId: GovernmentFormId,
  lines: readonly IrsCatalogLine[],
  columns: { readonly beginning: ScheduleLColumnInput | undefined; readonly ending: ScheduleLColumnInput | undefined },
  partnership: boolean,
): GovernmentFormBox[] {
  const beg = scheduleLAmounts(columns.beginning, partnership);
  const end = scheduleLAmounts(columns.ending, partnership);
  return lines.map(([line, label]) => boxWithBeginning({
    formId,
    line,
    label,
    amount: end.get(line) ?? null,
    beginning: beg.get(line) ?? null,
  }));
}

