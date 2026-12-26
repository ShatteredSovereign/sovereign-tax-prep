/**
 * Linked Entity-to-Owner K-1 Flow-Through Planning & Multi-Owner Quarterly Estimates Engine.
 * Evaluates Baseline + up to 6 Business What-If scenarios for an 1120-S or 1065 entity, allocates
 * exact-cent pro-forma K-1s across all linked owners, merges each K-1 into the owner's linked
 * Form 1040 without clobbering spouse/personal items, and recalculates federal/state tax, NIIT,
 * IRMAA cliffs, and per-owner Q1-Q4 1040-ES & State ES schedules.
 */
import {
  applyRateBps, assertCents, clampMinZero, sumCents, type Cents, type RateBracket,
} from '../core/money.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { computeNiit } from '../federal/schedules-tax.ts';
import { getStatePlugin } from '../states/catalog.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';
import { computeQuarterlyEstimates } from './estimates.ts';
import { computeProFormaK1s, validateFlowThroughInput } from './flow-through-k1.ts';
import { mergeK1IntoOwner1040 } from './flow-through-merge.ts';
import type {
  EntityFlowThroughInput,
  EntityFlowThroughResult,
  EntityScenarioOutcome,
  EntityWhatIfScenario,
  GroupScenarioTotals,
  LinkedEntityProfile,
  LinkedOwnerProfile,
  OwnerScenarioOutcome,
  ProFormaOwnerK1,
  FlowThroughForm1040Result,
  FlowThroughEstimatesInput,
  FlowThroughEstimatesResult,
} from './flow-through-types.ts';
import { assessIrmaa } from './irmaa.ts';

const BPS_SCALE = 10_000;
const QBI_W2_FIFTY_PCT_BPS = 5_000;
const QBI_W2_TWENTYFIVE_PCT_BPS = 2_500;
const QBI_UBIA_RATE_BPS = 250;

function findMarginalBracketBps(ordinaryTaxableCents: Cents, brackets: readonly RateBracket[]): number {
  const base = clampMinZero(ordinaryTaxableCents);
  for (const b of brackets) {
    if (b.upToCents === null || base <= b.upToCents) return b.rateBps;
  }
  return brackets[brackets.length - 1]?.rateBps ?? 0;
}

function computePassiveK1NiitDelta(owner: LinkedOwnerProfile, k1: ProFormaOwnerK1, federal: FlowThroughForm1040Result): Cents {
  if (owner.isActiveMaterialParticipant || k1.netOrdinaryAfter179Cents <= 0) return 0;
  const pack = getFederalTaxPack(federal.taxYear);
  const baseRental = sumCents((owner.individualBaseline.scheduleEProperties ?? []).map((p) => p.rentsReceivedCents - p.expensesCents));
  const baseK1Rental = sumCents((owner.individualBaseline.scheduleK1s ?? []).map((k) => k.netRentalIncomeCents ?? 0));
  const baseNii = federal.taxableInterestCents + federal.ordinaryDividendsCents
    + clampMinZero(federal.capitalGainOrLossCents) + clampMinZero(baseRental + baseK1Rental);
  const withPassive = computeNiit(federal.agiCents, baseNii + k1.netOrdinaryAfter179Cents, federal.filingStatus, pack);
  return clampMinZero(withPassive - federal.niitCents);
}

function computeOwnerStateTax(federal: FlowThroughForm1040Result, stateCode: string | null): Cents {
  if (!stateCode) return 0;
  return getStatePlugin(stateCode).computeIndividual({
    taxYear: federal.taxYear,
    filingStatus: federal.filingStatus,
    federal,
    stateLongTermCapGainsCents: clampMinZero(federal.capitalGainOrLossCents),
  }).stateTaxCents;
}

function sumStateRemainingEs(est: FlowThroughEstimatesResult | undefined): Cents {
  return est?.stateSchedule?.installments.reduce((acc, q) => acc + q.remainingDueCents, 0) ?? 0;
}

function buildStateEstimateFields(
  owner: LinkedOwnerProfile,
  netStateTaxCents: Cents,
  stateCode: string | null,
): Partial<FlowThroughEstimatesInput> {
  if (!stateCode) return {};
  const ep = owner.estimateProfile;
  return {
    stateCode,
    statePriorYearTaxCents: ep.statePriorYearTaxCents ?? 0,
    stateCurrentYearProjectedTaxCents: netStateTaxCents,
    stateProjectedWithholdingCents: ep.stateProjectedWithholdingCents ?? 0,
    statePriorYearOverpaymentAppliedCents: ep.statePriorYearOverpaymentAppliedCents ?? 0,
  };
}

function computeOwnerEstimates(params: {
  readonly owner: LinkedOwnerProfile;
  readonly federal: FlowThroughForm1040Result;
  readonly effectiveFederalTaxCents: Cents;
  readonly netStateTaxCents: Cents;
  readonly stateCode: string | null;
}): FlowThroughEstimatesResult {
  const { owner, federal, effectiveFederalTaxCents, netStateTaxCents, stateCode } = params;
  const ep = owner.estimateProfile;
  return computeQuarterlyEstimates({
    taxYear: federal.taxYear,
    filingStatus: federal.filingStatus,
    priorYearAgiCents: ep.priorYearAgiCents,
    priorYearTaxCents: ep.priorYearTaxCents,
    currentYearProjectedTaxCents: effectiveFederalTaxCents,
    projectedWithholdingCents: ep.projectedWithholdingCents ?? federal.federalWithholdingCents,
    priorYearOverpaymentAppliedCents: ep.priorYearOverpaymentAppliedCents ?? 0,
    ...(ep.actualPaymentsMade ? { actualPaymentsMade: ep.actualPaymentsMade } : {}),
    ...(ep.completedQuarters !== undefined ? { completedQuarters: ep.completedQuarters } : {}),
    ...buildStateEstimateFields(owner, netStateTaxCents, stateCode),
  });
}

function computeQbiW2UbiaLimit(k1: ProFormaOwnerK1): Cents {
  return Math.max(
    applyRateBps(k1.qbiW2WagesCents, QBI_W2_FIFTY_PCT_BPS),
    applyRateBps(k1.qbiW2WagesCents, QBI_W2_TWENTYFIVE_PCT_BPS) + applyRateBps(k1.qbiUbiaCents, QBI_UBIA_RATE_BPS),
  );
}

function computeIrmaaOutcome(owner: LinkedOwnerProfile, federal: FlowThroughForm1040Result, baselineTier: number | null) {
  const medCount = owner.medicareEnrolledCount ?? 0;
  const irmaa = assessIrmaa({
    magiCents: federal.agiCents,
    filingStatus: federal.filingStatus,
    taxYear: federal.taxYear,
    bothSpousesOnMedicare: medCount >= 2,
  });
  let annualSurcharge = 0;
  if (medCount === 1) annualSurcharge = irmaa.totalAnnualPerPersonCents;
  if (medCount >= 2) annualSurcharge = irmaa.householdAnnualCents;
  const cliffCrossed = medCount > 0 && baselineTier !== null && irmaa.tier > baselineTier;
  return { irmaa, annualSurcharge, cliffCrossed };
}

function computeBaselineDeltas(
  totalCombinedTaxCents: Cents,
  estimates: FlowThroughEstimatesResult,
  baselineOwner: OwnerScenarioOutcome | null,
) {
  if (baselineOwner === null) return { taxDelta: 0, fedEsDelta: 0, stateEsDelta: 0 };
  return {
    taxDelta: totalCombinedTaxCents - baselineOwner.totalCombinedTaxCents,
    fedEsDelta: estimates.remainingRequiredCents - baselineOwner.quarterlyEstimates.remainingRequiredCents,
    stateEsDelta: sumStateRemainingEs(estimates) - sumStateRemainingEs(baselineOwner.quarterlyEstimates),
  };
}

function evaluateOwnerOutcome(
  entity: LinkedEntityProfile,
  owner: LinkedOwnerProfile,
  k1: ProFormaOwnerK1,
  baselineOwner: OwnerScenarioOutcome | null,
): OwnerScenarioOutcome {
  const federal = computeForm1040(mergeK1IntoOwner1040(entity, owner, k1));
  const pack = getFederalTaxPack(federal.taxYear);
  const passiveK1NiitDeltaCents = computePassiveK1NiitDelta(owner, k1, federal);
  const effectiveNiitCents = assertCents(federal.niitCents + passiveK1NiitDeltaCents, 'effectiveNiit');
  const effectiveFederalTaxCents = assertCents(federal.totalTaxCents + passiveK1NiitDeltaCents, 'effectiveFederalTax');
  const stateCode = owner.stateCode ?? entity.stateCode ?? null;
  const grossStateTaxCents = computeOwnerStateTax(federal, stateCode);
  const ptetCreditAppliedCents = Math.min(grossStateTaxCents, k1.ptetCreditCents);
  const netStateTaxCents = clampMinZero(grossStateTaxCents - ptetCreditAppliedCents);
  const totalCombinedTaxCents = assertCents(effectiveFederalTaxCents + netStateTaxCents, 'ownerCombinedTax');
  const irmaaOut = computeIrmaaOutcome(owner, federal, baselineOwner ? baselineOwner.irmaa.tier : null);
  const estimates = computeOwnerEstimates({ owner, federal, effectiveFederalTaxCents, netStateTaxCents, stateCode });
  const deltas = computeBaselineDeltas(totalCombinedTaxCents, estimates, baselineOwner);
  const prefIncome = Math.min(federal.taxableIncomeCents, clampMinZero(federal.capitalGainOrLossCents) + clampMinZero(federal.qualifiedDividendsCents));
  const grossCash = assertCents(federal.totalIncomeCents + k1.allocatedSaleProceedsCents, 'ownerGrossCash');
  return {
    ownerId: owner.ownerId,
    ownerName: owner.ownerName,
    ownershipBps: owner.ownershipBps,
    isActiveMaterialParticipant: owner.isActiveMaterialParticipant,
    stateCode,
    k1,
    federal,
    passiveK1NiitDeltaCents,
    effectiveNiitCents,
    effectiveFederalTaxCents,
    grossStateTaxCents,
    ptetCreditAppliedCents,
    netStateTaxCents,
    totalCombinedTaxCents,
    deltaTaxVsBaselineCents: deltas.taxDelta,
    effectiveRateBps: federal.totalIncomeCents > 0 ? Math.round((totalCombinedTaxCents * BPS_SCALE) / federal.totalIncomeCents) : 0,
    marginalBracketBps: findMarginalBracketBps(clampMinZero(federal.taxableIncomeCents - prefIncome), pack.ordinaryBrackets[federal.filingStatus]),
    qbiW2UbiaLimitCents: computeQbiW2UbiaLimit(k1),
    irmaa: irmaaOut.irmaa,
    irmaaHouseholdAnnualCents: irmaaOut.annualSurcharge,
    irmaaCliffCrossed: irmaaOut.cliffCrossed,
    quarterlyEstimates: estimates,
    federalRemainingEsDeltaCents: deltas.fedEsDelta,
    stateRemainingEsDeltaCents: deltas.stateEsDelta,
    netAfterTaxCashCents: assertCents(grossCash - totalCombinedTaxCents - irmaaOut.annualSurcharge, 'ownerNetCash'),
  };
}

function aggregateGroupTotals(owners: readonly OwnerScenarioOutcome[], baselineGroupTax: Cents | null): GroupScenarioTotals {
  const totalCombinedTaxCents = sumCents(owners.map((o) => o.totalCombinedTaxCents));
  return {
    totalIncomeCents: sumCents(owners.map((o) => o.federal.totalIncomeCents)),
    totalFederalTaxCents: sumCents(owners.map((o) => o.effectiveFederalTaxCents)),
    totalStateTaxCents: sumCents(owners.map((o) => o.netStateTaxCents)),
    totalSelfEmploymentTaxCents: sumCents(owners.map((o) => o.federal.selfEmploymentTaxCents)),
    totalNiitCents: sumCents(owners.map((o) => o.effectiveNiitCents)),
    totalIrmaaSurchargeCents: sumCents(owners.map((o) => o.irmaaHouseholdAnnualCents)),
    totalCombinedTaxCents,
    deltaCombinedTaxVsBaselineCents: baselineGroupTax === null ? 0 : totalCombinedTaxCents - baselineGroupTax,
    totalNetAfterTaxCashCents: sumCents(owners.map((o) => o.netAfterTaxCashCents)),
    totalRemainingFederalEsCents: sumCents(owners.map((o) => o.quarterlyEstimates.remainingRequiredCents)),
    totalRemainingStateEsCents: sumCents(owners.map((o) => sumStateRemainingEs(o.quarterlyEstimates))),
  };
}

function evaluateEntityScenario(params: {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isBaseline: boolean;
  readonly entity: LinkedEntityProfile;
  readonly owners: readonly LinkedOwnerProfile[];
  readonly scenario?: EntityWhatIfScenario;
  readonly baselineOutcome: EntityScenarioOutcome | null;
}): EntityScenarioOutcome {
  const k1Batch = computeProFormaK1s(params.entity, params.owners, params.scenario);
  const ownerOutcomes = params.owners.map((owner, idx) => evaluateOwnerOutcome(
    params.entity,
    owner,
    k1Batch.ownerK1s[idx] as ProFormaOwnerK1,
    params.baselineOutcome?.owners[idx] ?? null,
  ));
  return {
    id: params.id,
    name: params.name,
    description: params.description,
    isBaseline: params.isBaseline,
    k1Batch,
    owners: ownerOutcomes,
    groupTotals: aggregateGroupTotals(ownerOutcomes, params.baselineOutcome?.groupTotals.totalCombinedTaxCents ?? null),
  };
}

/**
 * Run Linked Entity-to-Owner K-1 Flow-Through Planning & Multi-Owner Quarterly Estimates.
 * Evaluates Baseline + up to 6 Business What-If scenarios across all linked owners.
 */
export function runEntityFlowThroughPlanning(input: EntityFlowThroughInput): EntityFlowThroughResult {
  validateFlowThroughInput(input);
  const baseline = evaluateEntityScenario({
    id: 'baseline',
    name: 'Baseline',
    description: 'Current-law linked entity and multi-owner baseline',
    isBaseline: true,
    entity: input.entity,
    owners: input.owners,
    baselineOutcome: null,
  });
  const scenarios = input.scenarios.map((sc) => evaluateEntityScenario({
    id: sc.id,
    name: sc.name,
    description: sc.description ?? '',
    isBaseline: false,
    entity: input.entity,
    owners: input.owners,
    scenario: sc,
    baselineOutcome: baseline,
  }));
  return {
    entityId: input.entity.entityId,
    entityName: input.entity.entityName,
    entityType: input.entity.entityType,
    taxYear: input.entity.taxYear,
    stateCode: input.entity.stateCode ?? null,
    ownerCount: input.owners.length,
    baseline,
    scenarios,
    allScenarios: [baseline, ...scenarios],
  };
}
