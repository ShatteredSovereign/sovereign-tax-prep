/**
 * Form 8582 — Passive Activity Loss Limitations.
 * Nets Schedule E rentals and passive K-1s, applies the $25,000 active-participation
 * rental real estate special allowance, and tracks suspended PAL carryforward.
 */
import { rentalsForPassiveLoss } from './rental-assets.ts';
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { allocateSuspension, passiveGroups } from './passive-allocation.ts';
import type { Form8582Result } from './passive-types.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { Form1040Input, ScheduleEPropertyInput, ScheduleK1Input } from './types.ts';

const SPECIAL_ALLOWANCE_CENTS = 2_500_000;
const SPECIAL_ALLOWANCE_MFS_CENTS = 1_250_000;
const PHASEOUT_START_CENTS = 10_000_000;
const PHASEOUT_START_MFS_CENTS = 5_000_000;
const FIRST_YEAR_SE_DEDUCTION = 2026;

export type { Form8582Result } from './passive-types.ts';

function rentalNet(property: ScheduleEPropertyInput): Cents {
  return property.rentsReceivedCents - property.expensesCents;
}

function isPassiveRental(property: ScheduleEPropertyInput): boolean {
  return property.passiveActivity === true || !!property.priorActiveRentalLossCents || !!property.priorOtherRentalLossCents;
}

function isPassiveK1(k1: ScheduleK1Input): boolean {
  return k1.passiveActivity === true || k1.rentalPassiveActivity === true;
}

function specialAllowanceCap(filingStatus: FilingStatus, livedApart: boolean): Cents {
  if (filingStatus !== 'mfs') return SPECIAL_ALLOWANCE_CENTS;
  return livedApart ? SPECIAL_ALLOWANCE_MFS_CENTS : 0;
}

function phaseoutStart(filingStatus: FilingStatus, livedApart: boolean): Cents {
  if (filingStatus !== 'mfs') return PHASEOUT_START_CENTS;
  return livedApart ? PHASEOUT_START_MFS_CENTS : 0;
}

/** $25,000 allowance reduced by 50% of MAGI over the statutory threshold. */
export function computeSpecialAllowanceCents(
  magiCents: Cents,
  filingStatus: FilingStatus,
  livedApart: boolean,
): Cents {
  const cap = specialAllowanceCap(filingStatus, livedApart);
  if (cap === 0) return 0;
  const start = phaseoutStart(filingStatus, livedApart);
  if (magiCents <= start) return cap;
  return clampMinZero(Math.round((start + 2 * cap - magiCents) / 2));
}

function priorSuspendedLoss(input: Form1040Input): Cents {
  return input.priorYearSaly?.passiveActivityLossCarryforwardCents ?? input.form8582?.priorYearSuspendedLossCents ?? 0;
}

function hasPassiveItems(input: Form1040Input): boolean {
  const rental = (input.scheduleEProperties ?? []).some(isPassiveRental);
  const k1 = (input.scheduleK1s ?? []).some(isPassiveK1);
  const prior = (input.priorYearSaly?.passiveActivityLossCarryforwardCents ?? 0) > 0;
  return rental || k1 || prior || input.form8582 !== undefined;
}

/** Compute Form 8582. MAGI should exclude the passive loss being limited. */
export function computeForm8582(input: Form1040Input, magiCents: Cents): Form8582Result | null {
  if (!hasPassiveItems(input)) return null;
  const prior = priorSuspendedLoss(input);
  const livedApart = input.form8582?.marriedFilingSeparatelyLivedApart === true;
  const cap = specialAllowanceCap(input.filingStatus, livedApart);
  const { rows, activeRentals, otherActivities, unassignedPriorCents } = passiveGroups(input, prior, cap > 0);
  const passiveIncomeCents = sumCents([activeRentals.incomeCents, otherActivities.incomeCents]);
  const passiveLossCents = sumCents([activeRentals.lossCents, otherActivities.lossCents,
    activeRentals.priorLossCents, otherActivities.priorLossCents]);
  const netPassiveCents = passiveIncomeCents - passiveLossCents;
  const magi = clampMinZero(input.form8582?.magiCents ?? magiCents);
  const eligibleLossCents = clampMinZero(Math.min(-activeRentals.netCents, -netPassiveCents));
  const maximumAllowanceCents = computeSpecialAllowanceCents(magi, input.filingStatus, livedApart);
  const specialAllowanceCents = Math.min(eligibleLossCents, maximumAllowanceCents);
  const disallowed = clampMinZero(-netPassiveCents - specialAllowanceCents);
  return {
    activeRentals, otherActivities, unassignedPriorCents,
    passiveIncomeCents, passiveLossCents, priorYearSuspendedLossCents: prior,
    netPassiveCents, eligibleLossCents, magiCents: magi,
    phaseoutEndCents: phaseoutStart(input.filingStatus, livedApart) + 2 * cap,
    maximumAllowanceCents, specialAllowanceCents,
    allowedPassiveLossCents: passiveLossCents - disallowed,
    disallowedPassiveLossCents: disallowed,
    suspendedPassiveLossCarryforwardCents: disallowed,
    ...allocateSuspension(rows, specialAllowanceCents, disallowed),
  };
}

function addPassiveRentalNet(properties: readonly ScheduleEPropertyInput[]): Cents {
  let net = 0;
  for (const property of properties) {
    if (property.passiveActivity === true) net += rentalNet(property);
    else {
      const prior = sumCents([property.priorActiveRentalLossCents ?? 0, property.priorOtherRentalLossCents ?? 0]);
      net += Math.min(prior, clampMinZero(rentalNet(property)));
    }
  }
  return net;
}

function addPassiveK1Net(k1s: readonly ScheduleK1Input[]): Cents {
  let net = 0;
  for (const k1 of k1s) {
    if (k1.passiveActivity) net += k1.ordinaryBusinessIncomeCents;
    if (k1.rentalPassiveActivity ?? k1.passiveActivity) net += k1.netRentalIncomeCents ?? 0;
  }
  return net;
}

/** Current-year passive net already included in AGI before Form 8582 limitation. */
function passiveNetIncludedInAgi(input: Form1040Input): Cents {
  return addPassiveRentalNet(rentalsForPassiveLoss(input)) + addPassiveK1Net(input.scheduleK1s ?? []);
}

/** Line 6 excludes net PAL and, through 2025, adds back the deductible part of SE tax. */
export function form8582MagiCents(input: Form1040Input, agiRawCents: Cents, deductibleHalfCents: Cents): Cents {
  const current = passiveNetIncludedInAgi(input);
  const addBack = input.taxYear < FIRST_YEAR_SE_DEDUCTION ? deductibleHalfCents : 0;
  return sumCents([agiRawCents, addBack, -Math.min(current, priorSuspendedLoss(input))]);
}

/**
 * Net Schedule E / AGI adjustment from Form 8582:
 * disallowed current-year passive loss minus any prior-year suspended loss released this year.
 * Prior-year suspended losses were never subtracted from current-year raw AGI, so adding
 * total disallowedPassiveLossCents directly would fabricate phantom current-year income.
 */
export function form8582AgiAdjustmentCents(result: Form8582Result | null): Cents {
  return result === null ? 0 : result.disallowedPassiveLossCents - result.priorYearSuspendedLossCents;
}
