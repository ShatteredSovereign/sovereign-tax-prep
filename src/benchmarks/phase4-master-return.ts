/**
 * Phase 4 Obscene Master Return generator and deterministic engine runner.
 * Exercises 100 K-1s, 100 consolidated 1099s, Oil & Gas LOS, payer templates,
 * Form 1040 schedules, and the prior-year companion through the real engine.
 */
import type { Form1040Result } from '../federal/types.ts';
import { mapPhase4Return, phase4OilGasNets } from './phase4-map.ts';
import { countPhase4Documents } from './phase4-counts.ts';
import { buildPhase4TieOuts, phase4TieOutsPass } from './phase4-tieout.ts';
import { computePhase4States } from './phase4-states.ts';
import { computePhase4Amt, computePhase4Form1040, computePhase4Form1116 } from './phase4-engine.ts';
import { buildPhase4Workstation, comparePhase4Years, computePhase4Supplemental } from './phase4-supp.ts';
import { expiredAndLiveCarryforwards, priorBoxes, yoySummary } from './phase4-yoy.ts';
import type { Phase4Computation, Phase4MappedReturn } from './phase4-types.ts';
import { PACK } from './phase4-seed.ts';

function salyFromPrior(prior: Form1040Result) {
  return {
    priorYearAgiCents: prior.agiCents,
    shortTermCapitalLossCarryforwardCents: prior.salyCarryforwards.shortTermCapitalLossCents,
    longTermCapitalLossCarryforwardCents: prior.salyCarryforwards.longTermCapitalLossCents,
    qbiLossCarryforwardCents: prior.salyCarryforwards.qbiLossCents,
    iraBasisCarryforwardCents: prior.salyCarryforwards.iraBasisCents,
    passiveActivityLossCarryforwardCents: prior.salyCarryforwards.passiveActivityLossCents,
  };
}

function remainingFtcCents(rows: readonly { readonly unusedCents: number }[]): number {
  return rows.reduce((acc, row) => acc + row.unusedCents, 0);
}

/** Throw when any Phase 4 tie-out delta is non-zero. */
export function assertPhase4TieOuts(tieOuts: ReturnType<typeof buildPhase4TieOuts>): void {
  if (phase4TieOutsPass(tieOuts)) return;
  const failed = tieOuts.filter((row) => !row.ok).map((row) => `${row.name}:${String(row.deltaCents)}`).join(',');
  throw new Error(`Phase 4 tie-out failed: ${failed}`);
}

function currentYearPacket(prior: Form1040Result): { readonly mapped: Phase4MappedReturn; readonly result: Form1040Result } {
  const mapped = mapPhase4Return(false, salyFromPrior(prior));
  return { mapped, result: computePhase4Form1040(mapped) };
}

/** Generate, map, and compute the full Phase 4 master return plus prior-year companion. */
export function computePhase4MasterReturn(): Phase4Computation {
  const priorMapped = mapPhase4Return(true);
  const prior = computePhase4Form1040(priorMapped);
  const prior1116 = computePhase4Form1116(PACK.priorTaxYear, prior, priorMapped, expiredAndLiveCarryforwards());
  const currentYear = currentYearPacket(prior);
  const currentMapped = currentYear.mapped;
  const current = currentYear.result;
  const form1116 = computePhase4Form1116(PACK.currentTaxYear, current, currentMapped, prior1116.remainingCarryforwards);
  const extra = computePhase4Supplemental(currentMapped, current);
  const workstation = buildPhase4Workstation(currentMapped, priorBoxes(prior), prior1116.remainingCarryforwards);
  comparePhase4Years(current, prior);
  const states = computePhase4States(current, currentMapped.form1040.stateWithheldCents ?? 0);
  const oilGas = phase4OilGasNets(currentMapped);
  const tieOuts = [...buildPhase4TieOuts(priorMapped.form1040, prior), ...buildPhase4TieOuts(currentMapped.form1040, current)];
  assertPhase4TieOuts(tieOuts);
  return {
    prior, current, form1116, form6251: computePhase4Amt(currentMapped, current), form8995A: extra.form8995A, form8582: extra.form8582,
    scheduleF: currentMapped.scheduleF, louisiana: states.louisiana, texas: states.texas, apportionment: states.apportionment,
    yoy: yoySummary({
      priorMapped, currentMapped, prior, current,
      ftcIn: remainingFtcCents(prior1116.remainingCarryforwards), ftcOut: remainingFtcCents(form1116.remainingCarryforwards),
    }),
    tieOuts, counts: countPhase4Documents(currentMapped, current),
    workstationFormCount: workstation.forms.length, workstationBoxCount: workstation.boxes.length,
    oilGasNetScheduleCCents: oilGas.scheduleCCents, oilGasNetScheduleECents: oilGas.scheduleECents,
  };
}

/** Deterministic JSON payload excluding wall-clock metrics. */
export function phase4DeterministicPayload(computation: Phase4Computation): unknown {
  return {
    counts: computation.counts, tieOuts: computation.tieOuts,
    current: {
      agiCents: computation.current.agiCents, taxableIncomeCents: computation.current.taxableIncomeCents,
      totalTaxCents: computation.current.totalTaxCents, refundCents: computation.current.refundCents,
      amountOwedCents: computation.current.amountOwedCents, qbiDeductionCents: computation.current.qbiDeductionCents,
      niitCents: computation.current.niitCents, additionalMedicareTaxCents: computation.current.additionalMedicareTaxCents,
      amtCents: computation.current.amtCents, scheduleFNetProfitCents: computation.current.scheduleFNetProfitCents,
      form8582DisallowedLossCents: computation.current.form8582DisallowedLossCents,
    },
    prior: {
      agiCents: computation.prior.agiCents, totalTaxCents: computation.prior.totalTaxCents,
      palCarryforwardCents: computation.prior.salyCarryforwards.passiveActivityLossCents,
    },
    form1116: {
      creditAllowedCents: computation.form1116.creditAllowedCents, unusedCarryforwardCents: computation.form1116.unusedCarryforwardCents,
      limitationByBasket: computation.form1116.limitationByBasket,
    },
    form6251: computation.form6251, form8995ADeductionCents: computation.form8995A.deductionCents, form8582: computation.form8582,
    scheduleF: computation.scheduleF, louisianaTaxCents: computation.louisiana.stateTaxCents, texasTaxCents: computation.texas.stateTaxCents,
    apportionment: computation.apportionment, yoy: computation.yoy,
    workstationFormCount: computation.workstationFormCount, workstationBoxCount: computation.workstationBoxCount,
    oilGasNetScheduleCCents: computation.oilGasNetScheduleCCents, oilGasNetScheduleECents: computation.oilGasNetScheduleECents,
  };
}
