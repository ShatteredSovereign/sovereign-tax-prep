/**
 * Form 1120-S / Form 1065 Schedule L balance sheet per books.
 * Beginning and ending columns; Assets must equal Liabilities + Equity to the cent.
 */
import { assertCents, type Cents } from '../core/money.ts';
import type { ScheduleLColumnInput, ScheduleLColumnResult, ScheduleLResult } from './business-types.ts';
import type { TaxDiagnostic } from './types.ts';

function centsOrZero(value: Cents | undefined, label: string): Cents {
  if (value === undefined) return 0;
  return assertCents(value, label);
}

function sumAssetLines(col: ScheduleLColumnInput): Cents {
  return (
    centsOrZero(col.cashCents, 'cashCents') +
    centsOrZero(col.tradeNotesReceivableCents, 'tradeNotesReceivableCents') +
    centsOrZero(col.inventoriesCents, 'inventoriesCents') +
    centsOrZero(col.otherCurrentAssetsCents, 'otherCurrentAssetsCents') +
    centsOrZero(col.loansToOwnersCents, 'loansToOwnersCents') +
    centsOrZero(col.buildingsAndDepreciableAssetsCents, 'buildingsAndDepreciableAssetsCents') -
    centsOrZero(col.accumulatedDepreciationCents, 'accumulatedDepreciationCents') +
    centsOrZero(col.landCents, 'landCents') +
    centsOrZero(col.intangibleAssetsCents, 'intangibleAssetsCents') -
    centsOrZero(col.accumulatedAmortizationCents, 'accumulatedAmortizationCents') +
    centsOrZero(col.otherAssetsCents, 'otherAssetsCents')
  );
}

function sumLiabilityLines(col: ScheduleLColumnInput): Cents {
  return (
    centsOrZero(col.accountsPayableCents, 'accountsPayableCents') +
    centsOrZero(col.otherCurrentLiabilitiesCents, 'otherCurrentLiabilitiesCents') +
    centsOrZero(col.loansFromOwnersCents, 'loansFromOwnersCents') +
    centsOrZero(col.mortgagesNotesBondsCents, 'mortgagesNotesBondsCents') +
    centsOrZero(col.otherLiabilitiesCents, 'otherLiabilitiesCents')
  );
}

function sumEquityLines(col: ScheduleLColumnInput): Cents {
  return (
    centsOrZero(col.capitalStockCents, 'capitalStockCents') +
    centsOrZero(col.partnersCapitalCents, 'partnersCapitalCents') +
    centsOrZero(col.additionalPaidInCapitalCents, 'additionalPaidInCapitalCents') +
    centsOrZero(col.retainedEarningsCents, 'retainedEarningsCents') +
    centsOrZero(col.otherEquityCents, 'otherEquityCents')
  );
}

function resolveTotal(explicit: Cents | undefined, computed: Cents, label: string): Cents {
  if (explicit === undefined) return computed;
  return assertCents(explicit, label);
}

/** Compute one Schedule L column and the Assets vs Liabilities + Equity tie-out. */
export function computeScheduleLColumn(col: ScheduleLColumnInput, label: string): ScheduleLColumnResult {
  const totalAssetsCents = resolveTotal(col.totalAssetsCents, sumAssetLines(col), `${label}.totalAssetsCents`);
  const totalLiabilitiesCents = resolveTotal(
    col.totalLiabilitiesCents,
    sumLiabilityLines(col),
    `${label}.totalLiabilitiesCents`,
  );
  const totalEquityCents = resolveTotal(col.totalEquityCents, sumEquityLines(col), `${label}.totalEquityCents`);
  const summedLie = totalLiabilitiesCents + totalEquityCents;
  const totalLiabilitiesAndEquityCents = resolveTotal(
    col.totalLiabilitiesAndEquityCents,
    summedLie,
    `${label}.totalLiabilitiesAndEquityCents`,
  );
  const imbalanceCents = totalAssetsCents - totalLiabilitiesAndEquityCents;
  return {
    cashCents: centsOrZero(col.cashCents, `${label}.cashCents`),
    totalAssetsCents,
    totalLiabilitiesCents,
    totalEquityCents,
    totalLiabilitiesAndEquityCents,
    balanced: imbalanceCents === 0,
    imbalanceCents,
  };
}

function columnDiagnostic(column: ScheduleLColumnResult, which: string): TaxDiagnostic | null {
  if (column.balanced) return null;
  return {
    severity: 'error',
    code: 'SCHEDULE_L_OUT_OF_BALANCE',
    message: `Schedule L ${which} is out of balance by ${String(column.imbalanceCents)} cents (assets ${String(column.totalAssetsCents)} !== liabilities and equity ${String(column.totalLiabilitiesAndEquityCents)}).`,
  };
}

function maybeColumn(col: ScheduleLColumnInput | undefined, label: string): ScheduleLColumnResult | null {
  return col === undefined ? null : computeScheduleLColumn(col, label);
}

function pushDiag(diagnostics: TaxDiagnostic[], column: ScheduleLColumnResult | null, which: string): void {
  if (column === null) return;
  const diag = columnDiagnostic(column, which);
  if (diag) diagnostics.push(diag);
}

function columnBalanced(column: ScheduleLColumnResult | null): boolean {
  return column === null || column.balanced;
}

/** Compute beginning and ending Schedule L when either column is supplied. */
export function computeScheduleL(
  beginning: ScheduleLColumnInput | undefined,
  ending: ScheduleLColumnInput | undefined,
): { readonly scheduleL: ScheduleLResult | null; readonly diagnostics: readonly TaxDiagnostic[] } {
  if (beginning === undefined && ending === undefined) {
    return { scheduleL: null, diagnostics: [] };
  }
  const beginningCol = maybeColumn(beginning, 'beginning');
  const endingCol = maybeColumn(ending, 'ending');
  const diagnostics: TaxDiagnostic[] = [];
  pushDiag(diagnostics, beginningCol, 'beginning');
  pushDiag(diagnostics, endingCol, 'ending');
  return {
    scheduleL: {
      beginning: beginningCol,
      ending: endingCol,
      balanced: columnBalanced(beginningCol) && columnBalanced(endingCol),
    },
    diagnostics,
  };
}
