/**
 * Fill Forms 4562, 4797, 8582, 6781, and 8949 from the live Form 1040 return.
 */
import { dispositionRows, type DispositionRow } from '../federal/dispositions.ts';
import { computeForm8582 } from '../federal/form-8582.ts';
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
  const input = workspaceToForm1040Input(workspace);
  const gain = input.form4797OrdinaryGainLossCents ?? 0;
  const passive = computeForm8582(input, input.form8582?.magiCents ?? result.agiCents);
  const fixed = input.fixedAssets ?? [];
  const elected = fixed.reduce((total, asset) => total + asset.section179Cents, 0);
  const bonus = fixed.reduce((total, asset) => total + asset.bonusDepreciationCents, 0);
  const section1256 = workspace.individual.form6781?.section1256GainLossCents ?? 0;
  return {
    f4562: new Map([['12', elected], ['14', bonus], ['22', dep]]),
    f4797: new Map([['17', gain], ['18b', gain]]),
    f8582: new Map(passive ? [
      ['3', passive.netPassiveCents], ['6', passive.magiCents], ['9', passive.specialAllowanceCents],
      ['10', passive.passiveIncomeCents], ['11', passive.allowedPassiveLossCents],
    ] : []),
    f6781: new Map([
      ['3', section1256],
      ['5', section1256],
      ['7', section1256],
      ['8', result.form6781ShortTermCents],
      ['9', result.form6781LongTermCents],
    ]),
    f8949: form8949Totals(dispositionRows(input)),
  };
}

function form8949Totals(lots: readonly DispositionRow[]): AmountMap {
  const map = new Map<string, number>();
  const sum = (rows: typeof lots, pick: (lot: DispositionRow) => number) => rows.reduce((n, row) => n + pick(row), 0);
  for (const part of ['I', 'II']) {
    const rows = lots.filter((lot) => lot.term === (part === 'I' ? 'short' : 'long'));
    map.set(part + '-2d', sum(rows, (lot) => lot.proceedsCents));
    map.set(part + '-2e', sum(rows, (lot) => lot.costBasisCents));
    map.set(part + '-2g', sum(rows, (lot) => lot.adjustmentCents));
    map.set(part + '-2h', sum(rows, (lot) => lot.gainOrLossCents));
  }
  map.set('gain', sum(lots, (lot) => lot.gainOrLossCents));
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
