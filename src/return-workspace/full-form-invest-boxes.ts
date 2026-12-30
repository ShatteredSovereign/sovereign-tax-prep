/**
 * Fill Forms 4562, 4797, 8582, 6781, and 8949 from the live Form 1040 return.
 */
import type { Form1040Result } from '../federal/types.ts';
import type { GovernmentFormBox } from '../workpapers/types.ts';
import {
  FORM_4562_LINES,
  FORM_4797_LINES,
  FORM_6781_LINES,
  FORM_8582_LINES,
  FORM_8949_LINES,
} from '../ui/irs-form-lines-invest.ts';
import { catalogBoxes, type AmountMap } from './full-form-box-core.ts';
import { workspaceToForm1040Input } from './map-input.ts';
import type { ReturnWorkspace } from './types.ts';

function investmentAmounts(workspace: ReturnWorkspace, result: Form1040Result): {
  readonly f4562: AmountMap;
  readonly f4797: AmountMap;
  readonly f8582: AmountMap;
  readonly f6781: AmountMap;
  readonly f8949: AmountMap;
} {
  const dep = result.form4562TotalDepreciationCents;
  const gain = workspace.dispositions.reduce(
    (sum, row) => sum + (row.proceedsCents - (row.costCents - row.accumulatedDepreciationCents)),
    0,
  );
  const section1256 = workspace.individual.form6781?.section1256GainLossCents ?? 0;
  return {
    f4562: new Map([['12', 0], ['14', 0], ['22', dep]]),
    f4797: new Map([['17', gain], ['18b', gain]]),
    f8582: new Map([['6', workspace.individual.form8582?.magiCents ?? 0], ['11', 0]]),
    f6781: new Map([
      ['3', section1256],
      ['5', section1256],
      ['7', section1256],
      ['8', result.form6781ShortTermCents],
      ['9', result.form6781LongTermCents],
    ]),
    f8949: form8949Totals(workspace),
  };
}

function form8949Totals(workspace: ReturnWorkspace): AmountMap {
  const map = new Map<string, number>();
  const lots = workspaceToForm1040Input(workspace).forms1099B ?? [];
  const short = lots.filter((lot) => lot.term !== 'long');
  const long = lots.filter((lot) => lot.term === 'long');
  const sum = (rows: typeof lots, pick: (lot: (typeof lots)[number]) => number): number => rows.reduce((total, lot) => total + pick(lot), 0);
  map.set( 'I-2d', sum(short, (lot) => lot.proceedsCents));
  map.set( 'I-2e', sum(short, (lot) => lot.costBasisCents));
  map.set( 'I-2g', sum(short, (lot) => lot.washSaleDisallowedCents ?? 0));
  map.set( 'I-2h', sum(short, (lot) => lot.proceedsCents - lot.costBasisCents + (lot.washSaleDisallowedCents ?? 0)));
  map.set( 'II-2d', sum(long, (lot) => lot.proceedsCents));
  map.set( 'II-2e', sum(long, (lot) => lot.costBasisCents));
  map.set( 'II-2g', sum(long, (lot) => lot.washSaleDisallowedCents ?? 0));
  map.set( 'II-2h', sum(long, (lot) => lot.proceedsCents - lot.costBasisCents + (lot.washSaleDisallowedCents ?? 0)));
  map.set( 'gain', sum(lots, (lot) => lot.proceedsCents - lot.costBasisCents + (lot.washSaleDisallowedCents ?? 0)));
  return map;
}

/** Boxes for Forms 4562, 4797, 8582, 6781, and 8949 on a live 1040. */
export function buildInvestmentFullFormBoxes(workspace: ReturnWorkspace, result: Form1040Result): GovernmentFormBox[] {
  const amounts = investmentAmounts(workspace, result);
  return [
    ...catalogBoxes('f4562', FORM_4562_LINES, amounts.f4562),
    ...catalogBoxes('f4797', FORM_4797_LINES, amounts.f4797),
    ...catalogBoxes('f8582', FORM_8582_LINES, amounts.f8582),
    ...catalogBoxes('f6781', FORM_6781_LINES, amounts.f6781),
    ...catalogBoxes('f8949', FORM_8949_LINES, amounts.f8949),
  ];
}
