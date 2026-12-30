/**
 * Fill Forms 4562, 4797, 8582, 6781, and 8949 from the live Form 1040 return.
 */
import { dispositionRows, type DispositionRow } from '../federal/dispositions.ts';
import { section1256Totals } from '../federal/form-6781.ts';
import type { Form1040Result, Form6781Input } from '../federal/types.ts';
import {
  form4562Lines,
  FORM_4797_LINES,
  FORM_6781_LINES,
  FORM_8582_LINES,
  FORM_8949_LINES,
} from '../ui/irs-form-lines-invest.ts';
import { catalogBoxes, type AmountMap } from './full-form-box-core.ts';
import { workspaceToForm1040Input } from './map-input.ts';
import { form4562Amounts } from './business-assets.ts';
import { individualAssets } from './individual-summary.ts';
import type { ReturnWorkspace } from './types.ts';

function contractAmounts(form: Form6781Input | undefined, result: Form1040Result): AmountMap {
  const lines = new Map<string, number>();
  if (!form) return lines;
  const net = form.section1256GainLossCents;
  // A single combined net cannot establish either of the two gross totals.
  if (form.accounts) {
    const detail = section1256Totals(form.accounts, form.adjustment);
    lines.set('2b', detail.lossCents);
    lines.set('2c', detail.gainCents);
    lines.set('3', detail.line3);
    lines.set('4', detail.line4);
  } else {
    lines.set('3', net);
    lines.set('4', 0);
  }
  lines.set('5', net);
  if (net <= 0) lines.set('6', 0);
  lines.set('7', net);
  lines.set('8', result.form6781ShortTermCents);
  lines.set('9', result.form6781LongTermCents);
  return lines;
}

function contractBoxes(form: Form6781Input | undefined, amounts: AmountMap) {
  return catalogBoxes('f6781', FORM_6781_LINES, amounts).map((box) => {
    if (!form || box.line !== '3' || form.accounts) return box;
    const label = 'Manually entered Section 1256 net. Account totals unavailable';
    return { ...box, label, irsCitation: label };
  });
}

/** Parts I–III use the same pre-limitation MAGI and loss allocations already used on Form 1040. */
function passiveAmounts(pal: Form1040Result['form8582']): AmountMap {
  const lines = new Map<string, number>();
  if (!pal) return lines;
  function partOne(prefix: string, group: NonNullable<typeof pal>['activeRentals']) {
    lines.set(prefix + 'a', group.incomeCents);
    lines.set(prefix + 'b', -group.lossCents || 0);
    lines.set(prefix + 'c', -group.priorLossCents || 0);
    lines.set(prefix + 'd', group.netCents);
  }
  partOne('1', pal.activeRentals);
  partOne('2', pal.otherActivities);
  lines.set('3', pal.netPassiveCents);
  if (pal.netPassiveCents >= 0) return lines;
  if (pal.eligibleLossCents > 0) {
    lines.set('4', pal.eligibleLossCents);
    lines.set('5', pal.phaseoutEndCents);
    lines.set('6', pal.magiCents);
    if (pal.magiCents < pal.phaseoutEndCents) {
      lines.set('7', pal.phaseoutEndCents - pal.magiCents);
      lines.set('8', pal.maximumAllowanceCents);
    }
    lines.set('9', pal.specialAllowanceCents);
  }
  lines.set('10', pal.passiveIncomeCents);
  lines.set('11', pal.allowedPassiveLossCents);
  return lines;
}

function investmentAmounts(workspace: ReturnWorkspace, result: Form1040Result): {
  readonly f4562: AmountMap;
  readonly f4797: AmountMap;
  readonly f8582: AmountMap;
  readonly f6781: AmountMap;
  readonly f8949: AmountMap;
} {
  const input = workspaceToForm1040Input(workspace);
  const gain = input.form4797OrdinaryGainLossCents ?? 0;
  return {
    f4562: form4562Amounts(workspace, individualAssets(workspace)),
    f4797: new Map([['17', gain], ['18b', gain]]),
    f8582: passiveAmounts(result.form8582),
    f6781: contractAmounts(input.form6781, result),
    f8949: form8949Totals(dispositionRows(input)),
  };
}

function form8949Totals(lots: readonly DispositionRow[]): AmountMap {
  const map = new Map<string, number>();
  const sum = (rows: typeof lots, pick: (lot: DispositionRow) => number) => rows.reduce((n, row) => n + pick(row), 0);
  for (const part of ['I', 'II']) {
    const rows = lots.filter((lot) => lot.term === (part === 'I' ? 'short' : 'long'));
    map.set(part + '-2d', sum(rows, (lot) => lot.proceedsCents));
    map.set(part + '-2e', sum(rows, (lot) => lot.costBasisCents ?? 0));
    map.set(part + '-2g', sum(rows, (lot) => lot.adjustmentCents ?? 0));
    map.set(part + '-2h', sum(rows, (lot) => lot.gainOrLossCents));
  }
  map.set('gain', sum(lots, (lot) => lot.gainOrLossCents));
  return map;
}

/** Boxes for Forms 4562, 4797, 8582, 6781, and 8949 on a live 1040. */
export function buildInvestmentFullFormBoxes(workspace: ReturnWorkspace, result: Form1040Result): ReturnType<typeof catalogBoxes> {
  const amounts = investmentAmounts(workspace, result);
  return [
    ...catalogBoxes('f4562', form4562Lines(workspace.taxYear), amounts.f4562),
    ...catalogBoxes('f4797', FORM_4797_LINES, amounts.f4797),
    ...catalogBoxes('f8582', FORM_8582_LINES, amounts.f8582),
    ...contractBoxes(workspace.individual.form6781, amounts.f6781),
    ...catalogBoxes('f8949', FORM_8949_LINES, amounts.f8949),
  ];
}
