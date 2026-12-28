/**
 * Unified Form 1116 FTC reconciliation table:
 * Basket -> Country Code (incl. RIC) -> Source, with PY | Auto-Flow | Override | Delta | Final.
 */
import { fail } from '../core/errors.ts';
import { sumCents } from '../core/money.ts';
import { computeForm1116, normalizeCountryCode } from '../federal/form-1116.ts';
import { crossFootColumns, footWorkpaperRows, totalsCrossFoot } from './crossfoot.ts';
import type {
  Form1116Reconciliation,
  Form1116SourceLine,
  Form1116TableRow,
  FtcCarryforwardVintage,
  WorkpaperRow,
} from './types.ts';

function sortKey(line: Form1116SourceLine): string {
  return `${line.basket}|${normalizeCountryCode(line.countryCode)}|${line.sourceKind}|${line.sourceId}`;
}

function toTableRow(line: Form1116SourceLine, carryforwardCents: number): Form1116TableRow {
  const autoFlow = line.foreignTaxPaidCents + line.foreignTaxAccruedCents;
  const columns = crossFootColumns(line.pyForeignTaxCents, autoFlow, line.overrideForeignTaxCents);
  return {
    rowId: `${line.basket}:${normalizeCountryCode(line.countryCode)}:${line.sourceId}`,
    basket: line.basket,
    countryCode: normalizeCountryCode(line.countryCode),
    sourceKind: line.sourceKind,
    sourceId: line.sourceId,
    sourceLabel: line.sourceLabel,
    foreignGrossIncomeCents: line.foreignGrossIncomeCents,
    apportionedDeductionsCents: line.apportionedDeductionsCents,
    foreignTaxableIncomeCents: line.foreignGrossIncomeCents - line.apportionedDeductionsCents,
    foreignTaxPaidCents: line.foreignTaxPaidCents,
    foreignTaxAccruedCents: line.foreignTaxAccruedCents,
    columns,
    carryforwardCents,
    jumpSourceId: line.sourceId,
  };
}

function asWorkpaperRows(rows: readonly Form1116TableRow[]): readonly WorkpaperRow[] {
  return rows.map((row) => ({
    rowId: row.rowId,
    label: row.sourceLabel,
    source: null,
    columns: row.columns,
    status: 'active' as const,
    origin: 'auto_flow' as const,
  }));
}

function carryforwardForBasket(vintages: readonly FtcCarryforwardVintage[], basket: Form1116SourceLine['basket']): number {
  return sumCents(vintages.filter((v) => v.basket === basket).map((v) => v.unusedCents));
}

/** Build the unified Form 1116 table grouped by basket, country, and source. */
export function buildForm1116Reconciliation(input: {
  readonly taxYear: number;
  readonly usTaxCents: number;
  readonly worldwideTaxableIncomeCents: number;
  readonly lines: readonly Form1116SourceLine[];
  readonly carryforwards: readonly FtcCarryforwardVintage[];
}): Form1116Reconciliation {
  const ordered = [...input.lines].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const rows = ordered.map((line) => toTableRow(line, carryforwardForBasket(input.carryforwards, line.basket)));
  const totals = footWorkpaperRows(asWorkpaperRows(rows));
  if (!totalsCrossFoot(totals)) {
    fail('INVALID_INPUT', 'Form 1116 table failed cross-foot');
  }
  const computed = computeForm1116(input);
  return {
    rows,
    totals,
    limitationByBasket: computed.limitationByBasket,
    creditAllowedCents: computed.creditAllowedCents,
    unusedCarryforwardCents: computed.unusedCarryforwardCents,
    remainingCarryforwards: computed.remainingCarryforwards,
  };
}
