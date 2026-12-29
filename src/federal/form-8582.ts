/**
 * Form 8582 — Passive Activity Loss Limitations.
 * Nets Schedule E rentals and passive K-1s, applies the $25,000 active-participation
 * rental real estate special allowance, and tracks suspended PAL carryforward.
 */
import { clampMinZero, type Cents } from '../core/money.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { Form1040Input, ScheduleEPropertyInput, ScheduleK1Input } from './types.ts';

const SPECIAL_ALLOWANCE_CENTS = 2_500_000;
const SPECIAL_ALLOWANCE_MFS_CENTS = 1_250_000;
const PHASEOUT_START_CENTS = 10_000_000;
const PHASEOUT_START_MFS_CENTS = 5_000_000;
const PHASEOUT_RATE_BPS_HALF = 5_000;

/** Type `Form8582Result`. */
export interface Form8582Result {
  readonly passiveIncomeCents: Cents;
  readonly passiveLossCents: Cents;
  readonly priorYearSuspendedLossCents: Cents;
  readonly netPassiveCents: Cents;
  readonly magiCents: Cents;
  readonly specialAllowanceCents: Cents;
  readonly allowedPassiveLossCents: Cents;
  readonly disallowedPassiveLossCents: Cents;
  readonly suspendedPassiveLossCarryforwardCents: Cents;
  readonly rentalAllowedCents: Cents;
  readonly k1PassiveAllowedCents: Cents;
}

function rentalNet(property: ScheduleEPropertyInput): Cents {
  return property.rentsReceivedCents - property.expensesCents;
}

function isPassiveRental(property: ScheduleEPropertyInput): boolean {
  return property.passiveActivity === true;
}

function isPassiveK1(k1: ScheduleK1Input): boolean {
  return k1.passiveActivity === true;
}

function collectRentalBuckets(properties: readonly ScheduleEPropertyInput[]): {
  readonly rentalIncome: Cents;
  readonly rentalLoss: Cents;
  readonly activeRentalLoss: Cents;
} {
  let rentalIncome = 0;
  let rentalLoss = 0;
  let activeRentalLoss = 0;
  for (const property of properties) {
    if (!isPassiveRental(property)) continue;
    const net = rentalNet(property);
    if (net >= 0) rentalIncome += net;
    else {
      rentalLoss += -net;
      if (property.activeParticipation !== false) activeRentalLoss += -net;
    }
  }
  return { rentalIncome, rentalLoss, activeRentalLoss };
}

function collectK1Buckets(k1s: readonly ScheduleK1Input[]): { readonly k1Income: Cents; readonly k1Loss: Cents } {
  let k1Income = 0;
  let k1Loss = 0;
  for (const k1 of k1s) {
    if (!isPassiveK1(k1)) continue;
    const ordinary = k1.ordinaryBusinessIncomeCents + (k1.netRentalIncomeCents ?? 0);
    if (ordinary >= 0) k1Income += ordinary;
    else k1Loss += -ordinary;
  }
  return { k1Income, k1Loss };
}

function collectPassiveBuckets(input: Form1040Input): {
  readonly rentalIncome: Cents;
  readonly rentalLoss: Cents;
  readonly k1Income: Cents;
  readonly k1Loss: Cents;
  readonly activeRentalLoss: Cents;
} {
  return {
    ...collectRentalBuckets(input.scheduleEProperties ?? []),
    ...collectK1Buckets(input.scheduleK1s ?? []),
  };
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
  const excess = magiCents - start;
  const reduction = Math.round((excess * PHASEOUT_RATE_BPS_HALF) / 10_000);
  return clampMinZero(cap - reduction);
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
  const buckets = collectPassiveBuckets(input);
  const prior = priorSuspendedLoss(input);
  const passiveIncomeCents = buckets.rentalIncome + buckets.k1Income;
  const passiveLossCents = buckets.rentalLoss + buckets.k1Loss + prior;
  const netPassiveCents = passiveIncomeCents - passiveLossCents;
  const magi = input.form8582?.magiCents ?? magiCents;
  const livedApart = input.form8582?.marriedFilingSeparatelyLivedApart === true;
  const allowanceRaw = computeSpecialAllowanceCents(magi, input.filingStatus, livedApart);
  const specialAllowanceCents = Math.min(allowanceRaw, buckets.activeRentalLoss);
  if (netPassiveCents >= 0) {
    return allowedAll({
      passiveIncomeCents, passiveLossCents, prior, netPassiveCents, magiCents: magi, specialAllowanceCents,
    });
  }
  const netLoss = -netPassiveCents;
  const allowedFromAllowance = Math.min(netLoss, specialAllowanceCents);
  const allowedPassiveLossCents = passiveIncomeCents + allowedFromAllowance;
  const disallowed = netLoss - allowedFromAllowance;
  return {
    passiveIncomeCents,
    passiveLossCents,
    priorYearSuspendedLossCents: prior,
    netPassiveCents,
    magiCents: magi,
    specialAllowanceCents,
    allowedPassiveLossCents,
    disallowedPassiveLossCents: disallowed,
    suspendedPassiveLossCarryforwardCents: disallowed,
    rentalAllowedCents: buckets.rentalIncome - buckets.rentalLoss + Math.min(buckets.rentalLoss, allowedPassiveLossCents),
    k1PassiveAllowedCents: buckets.k1Income - buckets.k1Loss,
  };
}

function allowedAll(p: {
  readonly passiveIncomeCents: Cents;
  readonly passiveLossCents: Cents;
  readonly prior: Cents;
  readonly netPassiveCents: Cents;
  readonly magiCents: Cents;
  readonly specialAllowanceCents: Cents;
}): Form8582Result {
  return {
    passiveIncomeCents: p.passiveIncomeCents,
    passiveLossCents: p.passiveLossCents,
    priorYearSuspendedLossCents: p.prior,
    netPassiveCents: p.netPassiveCents,
    magiCents: p.magiCents,
    specialAllowanceCents: p.specialAllowanceCents,
    allowedPassiveLossCents: p.passiveLossCents,
    disallowedPassiveLossCents: 0,
    suspendedPassiveLossCarryforwardCents: 0,
    rentalAllowedCents: 0,
    k1PassiveAllowedCents: 0,
  };
}

function addPassiveRentalNet(properties: readonly ScheduleEPropertyInput[]): Cents {
  let net = 0;
  for (const property of properties) {
    if (property.passiveActivity === true) net += rentalNet(property);
  }
  return net;
}

function addPassiveK1Net(k1s: readonly ScheduleK1Input[]): Cents {
  let net = 0;
  for (const k1 of k1s) {
    if (k1.passiveActivity === true) net += k1.ordinaryBusinessIncomeCents + (k1.netRentalIncomeCents ?? 0);
  }
  return net;
}

/** Current-year passive net already included in AGI before Form 8582 limitation. */
export function passiveNetIncludedInAgi(input: Form1040Input): Cents {
  return addPassiveRentalNet(input.scheduleEProperties ?? []) + addPassiveK1Net(input.scheduleK1s ?? []);
}

/** MAGI for Form 8582: AGI with current-year passive losses added back. */
export function form8582MagiCents(agiRawCents: Cents, currentPassiveNetCents: Cents): Cents {
  return currentPassiveNetCents < 0 ? agiRawCents - currentPassiveNetCents : agiRawCents;
}

/** Total Form 8582 disallowed passive loss carried forward to the next tax year. */
export function disallowedPassiveLossCents(result: Form8582Result | null): Cents {
  return result === null ? 0 : result.disallowedPassiveLossCents;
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
