/** Form 8582 Parts IV through VII. Keep each activity separate through both allocations. */
import { fail } from '../core/errors.ts';
import { assertCents, sumCents, type Cents } from '../core/money.ts';
import { rentalsForPassiveLoss } from './rental-assets.ts';
import type { PassiveGroup, RentalAllocation, RentalCarryover } from './passive-types.ts';
import type { Form1040Input, ScheduleK1Input } from './types.ts';

interface Activity {
  readonly rental?: { readonly rentalId: string; readonly propertyAddress: string; readonly activeOrigin: Cents };
  readonly released?: Cents;
  readonly k1?: boolean;
  readonly issuerIndex?: number;
  readonly k1Rental?: boolean;
  readonly k1Trust?: boolean;
  readonly eligible: boolean;
  readonly current: Cents;
  readonly prior: Cents;
}

function priorRental(value?: Cents): Cents {
  const prior = assertCents(value ?? 0, 'Prior rental loss');
  if (prior < 0) fail('INVALID_INPUT', 'Enter the prior rental loss as a positive amount.');
  return prior;
}

function rentalActivities(property: ReturnType<typeof rentalsForPassiveLoss>[number], permitted: boolean): Activity[] {
  const active = priorRental(property.priorActiveRentalLossCents);
  const other = priorRental(property.priorOtherRentalLossCents);
  const prior = sumCents([active, other]);
  const net = sumCents([property.rentsReceivedCents, -property.expensesCents]);
  const rental = { rentalId: property.rentalId, propertyAddress: property.propertyAddress, activeOrigin: active };
  if (!property.passiveActivity) {
    if (!prior) return [];
    // Only the same former activity can use nonpassive income before Part V.
    const released = Math.min(prior, Math.max(0, net));
    return [{ rental, eligible: false, current: 0, prior: prior - released, released }];
  }
  if (property.activeParticipation === false) return [{ rental, eligible: false, current: net, prior }];
  // Prior losses from nonqualifying years remain in Part V independently of this year's status.
  const activeOrigin = sumCents([active, Math.max(0, -net)]);
  const rows: Activity[] = [{ rental: { ...rental, activeOrigin }, eligible: permitted, current: net, prior: active }];
  if (other) rows.push({ rental: { ...rental, activeOrigin: 0 }, eligible: false, current: 0, prior: other });
  return rows;
}

function totals(rows: readonly Activity[]): PassiveGroup {
  const incomeCents = sumCents(rows.map(row => Math.max(0, row.current)));
  const lossCents = sumCents(rows.map(row => Math.max(0, -row.current)));
  const priorLossCents = sumCents(rows.map(row => row.prior));
  return { incomeCents, lossCents, priorLossCents, netCents: sumCents([incomeCents, -lossCents, -priorLossCents]) };
}

function priorK1(input: Form1040Input): Cents {
  const prior = assertCents(input.form8582?.priorK1LossCents ?? 0, 'Prior K-1 losses');
  if (prior < 0) fail('INVALID_INPUT', 'Enter prior K-1 losses as a positive amount.');
  return prior;
}

function rentalK1(k1: ScheduleK1Input): Cents {
  return (k1.rentalPassiveActivity ?? k1.passiveActivity) ? k1.netRentalIncomeCents ?? 0 : 0;
}

function k1Activities(input: Form1040Input): Activity[] {
  const prior = priorK1(input);
  const other = { eligible: false, k1: true, prior: 0 };
  const rows: Activity[] = prior ? [{ ...other, current: 0, prior }] : [];
  for (const [issuerIndex, k1] of (input.scheduleK1s ?? []).entries()) {
    const activity = { ...other, issuerIndex, k1Trust: k1.entityType === '1041' };
    if (k1.passiveActivity) rows.push({ ...activity, current: k1.ordinaryBusinessIncomeCents });
    const rent = rentalK1(k1);
    if (rent) rows.push({ ...activity, current: rent, k1Rental: true });
  }
  return rows;
}

/** The unassigned part of an opening PAL stays in Part V, outside the rental allowance. */
export function passiveGroups(input: Form1040Input, prior: Cents, permitted: boolean) {
  const rows = rentalsForPassiveLoss(input).flatMap(property => rentalActivities(property, permitted));
  rows.push(...k1Activities(input));
  const remainder = sumCents([prior, ...rows.map(row => -row.prior - (row.released ?? 0))]);
  if (remainder < 0) fail('INVALID_INPUT', 'Prior rental and K-1 losses exceed total suspended losses. Review Form 8582.');
  if (remainder) rows.push({ eligible: false, current: 0, prior: remainder });
  const activeRentals = totals(rows.filter(row => row.eligible));
  const otherActivities = totals(rows.filter(row => !row.eligible));
  return { rows, activeRentals, otherActivities, unassignedPriorCents: remainder };
}

/** Round cumulative shares to cents so each allocation adds back to the exact form total. */
function allocate(total: Cents, weights: readonly Cents[]): Cents[] {
  const denominator = BigInt(sumCents(weights));
  if (!denominator) return weights.map(() => 0);
  let cumulative = 0n;
  let previous = 0;
  return weights.map(weight => {
    cumulative += BigInt(weight);
    const target = Number((BigInt(total) * cumulative + denominator / 2n) / denominator);
    const share = target - previous;
    previous = target;
    return share;
  });
}

function carryRental(carries: Map<string, RentalCarryover>, row: Activity, suspended: Cents) {
  if (!row.rental || !suspended) return;
  const { rentalId, propertyAddress, activeOrigin } = row.rental;
  const original = sumCents([row.prior, row.released ?? 0, Math.max(0, -row.current)]);
  const active = allocate(suspended, [activeOrigin, original - activeOrigin])[0] ?? 0;
  const existing = carries.get(rentalId) ?? { activeLossCents: 0, otherLossCents: 0 };
  carries.set(rentalId, {
    rentalId, propertyAddress,
    activeLossCents: sumCents([existing.activeLossCents, active]),
    otherLossCents: sumCents([existing.otherLossCents, suspended - active]),
  });
}

function rentalDetail(rows: readonly Activity[], held: readonly Cents[], special: readonly Cents[]) {
  const carries = new Map<string, RentalCarryover>();
  const rentalAllocations: RentalAllocation[] = [];
  rows.forEach((row, i) => {
    if (!row.rental) return;
    const { propertyAddress } = row.rental;
    const suspendedCents = held[i] ?? 0;
    const formerReleaseCents = row.released ?? 0;
    rentalAllocations.push({
      propertyAddress, eligible: row.eligible, currentCents: row.current, priorCents: row.prior,
      formerReleaseCents, allowanceCents: special[i] ?? 0, suspendedCents,
    });
    carryRental(carries, row, suspendedCents);
  });
  return { rentalAllocations, rentalCarryovers: [...carries.values()] };
}

function issuerDetail(rows: readonly Activity[], held: readonly Cents[]) {
  return rows.flatMap(({ issuerIndex, k1Rental }, index) => {
    if (issuerIndex === undefined) return [];
    return [{ issuerIndex, rental: k1Rental === true, suspendedCents: held[index] ?? 0 }];
  });
}

function unlinkedRelease(rows: readonly Activity[], adjustments: readonly Cents[]) {
  return sumCents(adjustments.filter((_, i) => !rows[i]?.rental && rows[i]?.issuerIndex === undefined));
}

/** Part VI applies the special allowance first. Part VII allocates the remaining suspension. */
export function allocateSuspension(rows: readonly Activity[], allowance: Cents, suspended: Cents) {
  const losses = rows.map(row => Math.max(0, row.prior - row.current));
  const special = allocate(allowance, losses.map((loss, i) => rows[i]?.eligible ? loss : 0));
  const held = allocate(suspended, losses.map((loss, i) => loss - (special[i] ?? 0)));
  const adjustments = rows.map((row, i) => (held[i] ?? 0) - row.prior - (row.released ?? 0));
  const net = rows.map((row, i) => row.current + (adjustments[i] ?? 0));
  return {
    ...rentalDetail(rows, held, special),
    k1Allocations: issuerDetail(rows, held),
    unlinkedAdjustmentCents: unlinkedRelease(rows, adjustments),
    rentalAllowedCents: sumCents(net.filter((_, i) => !rows[i]?.k1)),
    k1PassiveAllowedCents: sumCents(net.filter((_, i) => rows[i]?.k1)),
    rentalAdjustmentCents: sumCents(adjustments.filter((_, i) => !rows[i]?.k1)),
    k1AdjustmentCents: sumCents(adjustments.filter((_, i) => rows[i]?.k1)),
    k1RentalAdjustmentCents: sumCents(adjustments.filter((_, i) => rows[i]?.k1Rental)),
    k1TrustAdjustmentCents: sumCents(adjustments.filter((_, i) => rows[i]?.k1Trust)),
    k1CarryforwardCents: sumCents(held.filter((_, i) => rows[i]?.k1)),
  };
}
