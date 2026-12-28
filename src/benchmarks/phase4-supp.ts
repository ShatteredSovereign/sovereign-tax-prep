/**
 * Supplemental Form 8995-A, Form 8582, workstation, and two-year comparison calls.
 */
import { computeForm8995A } from '../federal/form-8995-a.ts';
import { computeForm8582, form8582MagiCents, passiveNetIncludedInAgi } from '../federal/form-8582.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import { buildGovernmentFormWorkstation } from '../workpapers/government-form.ts';
import { buildTwoYearComparison } from '../packages/comparison.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { FtcCarryforwardVintage } from '../workpapers/types.ts';
import type { Phase4MappedReturn } from './phase4-types.ts';
import { PACK } from './phase4-seed.ts';

/** Compute Form 8995-A and Form 8582 supplemental results. */
export function computePhase4Supplemental(mapped: Phase4MappedReturn, current: Form1040Result) {
  const pack = getFederalTaxPack(PACK.currentTaxYear);
  const taxableBeforeQbi = Math.max(0, current.agiCents - current.deductionAmountCents - current.seniorDeductionCents);
  const form8995A = computeForm8995A({
    activities: mapped.qbiActivities, taxableBeforeQbiCents: taxableBeforeQbi,
    netCapitalGainCents: current.qualifiedDividendsCents + Math.max(0, current.capitalGainOrLossCents),
    filingStatus: current.filingStatus, pack,
  });
  const magi = form8582MagiCents(current.agiCents, passiveNetIncludedInAgi(mapped.form1040));
  return { form8995A, form8582: computeForm8582(mapped.form1040, magi) };
}

/** Build the government-form workstation for the current-year packet. */
export function buildPhase4Workstation(
  mapped: Phase4MappedReturn,
  priorBoxes: Readonly<Record<string, number>>,
  carryforwards: readonly FtcCarryforwardVintage[],
) {
  return buildGovernmentFormWorkstation({
    current: mapped.form1040, priorBoxes, form1116Lines: mapped.form1116Lines, carryforwards,
    oilGas: mapped.source.oilGasLos, adjustments: [], audit: [], payerTemplates: mapped.payerTemplates, showPyColumn: true,
  });
}

/** Run the two-year comparison used by the proforma benchmark. */
export function comparePhase4Years(current: Form1040Result, prior: Form1040Result): void {
  buildTwoYearComparison(current, {
    taxYear: PACK.priorTaxYear, totalIncomeCents: prior.totalIncomeCents, agiCents: prior.agiCents,
    deductionsCents: prior.deductionAmountCents, taxableIncomeCents: prior.taxableIncomeCents,
    totalTaxCents: prior.totalTaxCents, totalPaymentsCents: prior.totalPaymentsCents,
    refundCents: prior.refundCents, amountOwedCents: prior.amountOwedCents,
  });
}
