/**
 * Schedule L beginning and ending amounts for Forms 1120-S and 1065.
 */
import type { ScheduleLColumnInput } from '../federal/business-types.ts';
import type { IrsCatalogLine } from '../ui/irs-form-lines.ts';
import type { GovernmentFormBox, GovernmentFormId } from '../workpapers/types.ts';
import { boxWithBeginning, type AmountMap } from './full-form-box-core.ts';

function n(value: number | undefined): number {
  return value ?? 0;
}

function scheduleLAssetTotal(col: ScheduleLColumnInput): number {
  return n(col.cashCents) + n(col.tradeNotesReceivableCents) + n(col.inventoriesCents)
    + n(col.otherCurrentAssetsCents) + n(col.loansToOwnersCents)
    + n(col.buildingsAndDepreciableAssetsCents) - n(col.accumulatedDepreciationCents)
    + n(col.landCents) + n(col.otherAssetsCents);
}

function scheduleLAmounts(col: ScheduleLColumnInput | undefined, partnership: boolean): AmountMap {
  const map = new Map<string, number>();
  if (col === undefined) col = {};
  const rows: ReadonlyArray<readonly [string, string, number]> = [
    ['1', '1', n(col.cashCents)],
    ['2a', '2a', n(col.tradeNotesReceivableCents)],
    ['3', '3', n(col.inventoriesCents)],
    ['6', '6', n(col.otherCurrentAssetsCents)],
    ['7', '7a', n(col.loansToOwnersCents)],
    ['10a', '9a', n(col.buildingsAndDepreciableAssetsCents)],
    ['10b', '9b', n(col.accumulatedDepreciationCents)],
    ['12', '11', n(col.landCents)],
    ['14', '13', n(col.otherAssetsCents)],
    ['15', '14', col.totalAssetsCents ?? scheduleLAssetTotal(col)],
    ['16', '15', n(col.accountsPayableCents)],
    ['18', '17', n(col.otherCurrentLiabilitiesCents)],
    ['19', '19a', n(col.loansFromOwnersCents)],
    ['20', '19b', n(col.mortgagesNotesBondsCents)],
    ['21', '20', n(col.otherLiabilitiesCents)],
  ];
  for (const [sLine, pLine, amount] of rows) map.set( partnership ? pLine : sLine, amount);
  if (partnership) {
    map.set( '21', n(col.partnersCapitalCents));
    map.set( '22', col.totalLiabilitiesAndEquityCents ?? (
      n(col.accountsPayableCents) + n(col.otherCurrentLiabilitiesCents) + n(col.loansFromOwnersCents)
      + n(col.mortgagesNotesBondsCents) + n(col.otherLiabilitiesCents) + n(col.partnersCapitalCents)
    ));
  } else {
    map.set( '22', n(col.capitalStockCents));
    map.set( '23', n(col.additionalPaidInCapitalCents));
    map.set( '24', n(col.retainedEarningsCents));
    map.set( '27', col.totalLiabilitiesAndEquityCents ?? (
      n(col.accountsPayableCents) + n(col.otherCurrentLiabilitiesCents) + n(col.loansFromOwnersCents)
      + n(col.mortgagesNotesBondsCents) + n(col.otherLiabilitiesCents) + n(col.capitalStockCents)
      + n(col.additionalPaidInCapitalCents) + n(col.retainedEarningsCents)
    ));
  }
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
    amount: end.has(line) ? end.get(line) ?? 0 : null,
    beginning: beg.has(line) ? beg.get(line) ?? 0 : null,
  }));
}

