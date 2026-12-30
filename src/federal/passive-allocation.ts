/** Form 8582 Parts IV through VII. Keep each activity separate through both allocations. */
import { fail } from '../core/errors.ts';
import { assertCents, sumCents, type Cents } from '../core/money.ts';
import { rentalsForPassiveLoss } from './rental-assets.ts';
import type { PassiveGroup } from './passive-types.ts';
import type { Form1040Input, ScheduleEPropertyInput, ScheduleK1Input } from './types.ts';

interface Activity {
  readonly rental?: string;
  readonly k1?: boolean;
  readonly k1Rental?: boolean;
  readonly k1Trust?: boolean;
  readonly eligible: boolean;
  readonly current: Cents;
  readonly prior: Cents;
}

function rentalActivity(property: ScheduleEPropertyInput, permitted: boolean): Activity {
  const prior = assertCents(property.priorActiveRentalLossCents ?? 0, 'Prior active rental loss');
  if (prior < 0) fail('INVALID_INPUT', 'Enter the prior active rental loss as a positive amount.');
  const net = sumCents([property.rentsReceivedCents, -property.expensesCents]);
  const passive = property.passiveActivity === true;
  // A former passive activity first uses its own income against its prior suspended balance.
  const current = passive ? net : Math.min(prior, Math.max(0, net));
  const eligible = permitted && passive && property.activeParticipation !== false;
  return { rental: property.propertyAddress, eligible, current, prior };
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
  for (const k1 of input.scheduleK1s ?? []) {
    const activity = { ...other, k1Trust: k1.entityType === '1041' };
    if (k1.passiveActivity) rows.push({ ...activity, current: k1.ordinaryBusinessIncomeCents });
    const rent = rentalK1(k1);
    if (rent) rows.push({ ...activity, current: rent, k1Rental: true });
  }
  return rows;
}

/** The unassigned part of an opening PAL stays in Part V, outside the rental allowance. */
export function passiveGroups(input: Form1040Input, prior: Cents, permitted: boolean) {
  const rows = rentalsForPassiveLoss(input).map(property => rentalActivity(property, permitted));
  rows.push(...k1Activities(input));
  const remainder = sumCents([prior, ...rows.map(row => -row.prior)]);
  if (remainder < 0) fail('INVALID_INPUT', 'Prior rental and K-1 losses exceed total suspended losses. Review Form 8582.');
  if (remainder) rows.push({ eligible: false, current: 0, prior: remainder });
  const activeRentals = totals(rows.filter(row => row.eligible));
  const otherActivities = totals(rows.filter(row => !row.eligible));
  return { rows, activeRentals, otherActivities };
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

function activeOrigin(row: Activity, suspended: Cents): Cents {
  if (row.eligible) return suspended;
  if (!row.prior || !suspended) return 0;
  // The current loss did not qualify. Only the loss-year portion can qualify again.
  return allocate(suspended, [row.prior, Math.max(0, -row.current)])[0] ?? 0;
}

/** Part VI applies the special allowance first. Part VII allocates the remaining suspension. */
export function allocateSuspension(rows: readonly Activity[], allowance: Cents, suspended: Cents) {
  const losses = rows.map(row => Math.max(0, row.prior - row.current));
  const special = allocate(allowance, losses.map((loss, i) => rows[i]?.eligible ? loss : 0));
  const held = allocate(suspended, losses.map((loss, i) => loss - (special[i] ?? 0)));
  const adjustments = rows.map((row, i) => (held[i] ?? 0) - row.prior);
  const net = rows.map((row, i) => row.current + (adjustments[i] ?? 0));
  const rentalCarryovers = rows.flatMap((row, i) => {
    const activeLossCents = activeOrigin(row, held[i] ?? 0);
    return row.rental && activeLossCents ? [{ propertyAddress: row.rental, activeLossCents }] : [];
  });
  return {
    rentalCarryovers,
    rentalAllowedCents: sumCents(net.filter((_, i) => !rows[i]?.k1)),
    k1PassiveAllowedCents: sumCents(net.filter((_, i) => rows[i]?.k1)),
    rentalAdjustmentCents: sumCents(adjustments.filter((_, i) => !rows[i]?.k1)),
    k1AdjustmentCents: sumCents(adjustments.filter((_, i) => rows[i]?.k1)),
    k1RentalAdjustmentCents: sumCents(adjustments.filter((_, i) => rows[i]?.k1Rental)),
    k1TrustAdjustmentCents: sumCents(adjustments.filter((_, i) => rows[i]?.k1Trust)),
    k1CarryforwardCents: sumCents(held.filter((_, i) => rows[i]?.k1)),
  };
}
