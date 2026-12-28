/**
 * Prior-year comparison, drop-to-zero, and FTC/PAL carryforward summary.
 */
import { pyVarianceFlags } from '../workpapers/py-compare.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { FtcCarryforwardVintage } from '../workpapers/types.ts';
import { buildPhase4Workstation } from './phase4-supp.ts';
import type { Phase4MappedReturn, Phase4YoySummary } from './phase4-types.ts';
import { PACK } from './phase4-seed.ts';

/** Opening FTC carryforward vintages, including a 10-year expired passive vintage. */
export function expiredAndLiveCarryforwards(): readonly FtcCarryforwardVintage[] {
  return [
    { originYear: PACK.ftcExpiredYear, basket: 'passive', unusedCents: PACK.ftcExpiredCents },
    { originYear: PACK.ftcGeneralYear, basket: 'general', unusedCents: PACK.ftcGeneralCents },
    { originYear: PACK.ftcGiltiYear, basket: '951A', unusedCents: PACK.ftcGiltiCents },
  ];
}

/** Prior-year Form 1040 boxes used by the workstation PY column. */
export function priorBoxes(prior: Form1040Result): Readonly<Record<string, number>> {
  return {
    '1040:1a': prior.wagesCents, '1040:2b': prior.taxableInterestCents, '1040:3b': prior.ordinaryDividendsCents,
    '1040:7': prior.capitalGainOrLossCents, '1040:11': prior.agiCents, '1040:15': prior.taxableIncomeCents,
    '1040:24': prior.totalTaxCents, 'schB:2': prior.taxableInterestCents, 'schC:31': prior.scheduleCNetProfitCents,
    'schE:26': prior.scheduleENetIncomeCents, 'schF:34': prior.scheduleFNetProfitCents, 'f1116:credit': prior.foreignTaxCreditCents,
  };
}

/** Summarize drop-to-zero, YoY variance, and PAL/FTC carryforward rollover. */
export function yoySummary(opts: {
  readonly priorMapped: Phase4MappedReturn;
  readonly currentMapped: Phase4MappedReturn;
  readonly prior: Form1040Result;
  readonly current: Form1040Result;
  readonly ftcIn: number;
  readonly ftcOut: number;
}): Phase4YoySummary {
  const dropFlags = pyVarianceFlags(opts.priorMapped.source.forms1099[0]?.ordinaryDividendsCents ?? 0, 0);
  const wageFlags = pyVarianceFlags(opts.prior.wagesCents, opts.current.wagesCents);
  const boxes = buildPhase4Workstation(opts.currentMapped, priorBoxes(opts.prior), expiredAndLiveCarryforwards());
  const boxFlags = boxes.boxes.flatMap((box) => box.pyFlags);
  return {
    dropToZeroCount: [...dropFlags, ...boxFlags].filter((flag) => flag === 'drop_to_zero').length,
    yoyVarianceCount: [...wageFlags, ...boxFlags].filter((flag) => flag === 'yoy_variance').length,
    newThisYearCount: boxFlags.filter((flag) => flag === 'new_this_year').length,
    palCarryforwardInCents: opts.prior.salyCarryforwards.passiveActivityLossCents,
    palCarryforwardOutCents: opts.current.salyCarryforwards.passiveActivityLossCents,
    ftcCarryforwardInCents: opts.ftcIn, ftcCarryforwardOutCents: opts.ftcOut,
  };
}
