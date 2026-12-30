/** Part III of Form 7203. Allocate allowed cents pro rata in stable line order. */
import { fail } from '../core/errors.ts';
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { FIRST_LOSS_LINE, TOTAL_LOSS_LINE, type BasisLossRow, type GeneratedK1, type OwnerShareInput } from './business-types.ts';
import { netRental, nonnegative, separateDeductions } from './separate-items.ts';

function loss(value: Cents | undefined): Cents {
  return clampMinZero(-(value ?? 0));
}

/** Lines 35–46, before application of the basis limits. */
export function currentLosses(k1: GeneratedK1): Cents[] {
  return [
    loss(k1.ordinaryBusinessIncomeCents),
    loss(k1.rentalRealEstateCents),
    loss(netRental(k1)),
    loss(k1.shortTermGainCents) + loss(k1.longTermGainCents),
    loss(k1.section1231Cents),
    loss(k1.separateOtherIncomeCents) + loss(k1.interestIncomeCents) + loss(k1.dividendsCents) + loss(k1.royaltiesCents),
    ...separateDeductions(k1),
  ];
}

/** Map legacy aggregate carryover to ordinary loss, preserving detailed carryovers when available. */
export function priorLosses(owner: OwnerShareInput): readonly Cents[] {
  const detail = owner.suspendedLossesByLine;
  if (!detail) return [nonnegative(owner.priorYearSuspendedLossCents, 'Prior suspended loss')];
  if (detail.length !== TOTAL_LOSS_LINE - FIRST_LOSS_LINE) fail('INVALID_INPUT', 'Specify each loss carryover on lines 35 through 46.');
  return detail.map(value => nonnegative(value, 'Loss carryover'));
}

function allocateLoss(basis: Cents, items: readonly Cents[]): Cents[] {
  const total = sumCents(items);
  if (total <= basis) return [...items];
  const numerator = BigInt(basis);
  const divisor = BigInt(total);
  const shares = items.map(value => Number((BigInt(value) * numerator) / divisor));
  let remainder = basis - sumCents(shares);
  const order = items.map((value, i) => ({ i, fraction: Number((BigInt(value) * numerator) % divisor) }));
  order.sort((a, b) => b.fraction - a.fraction || a.i - b.i);
  for (const { i } of order) {
    if (!remainder) break;
    shares[i] = (shares[i] ?? 0) + 1;
    remainder--;
  }
  return shares;
}

/** Current and suspended losses use stock basis first, then debt basis. */
export function lossSchedule(
  current: readonly Cents[], prior: readonly Cents[], stockBasis: Cents, debtBasis: Cents,
): BasisLossRow[] {
  const claims = current.map((value, i) => sumCents([value, prior[i] ?? 0]));
  const stock = allocateLoss(stockBasis, claims);
  const remaining = claims.map((value, i) => value - (stock[i] ?? 0));
  const debt = allocateLoss(debtBasis, remaining);
  const rows = current.map((value, i) => ({
    current: value, prior: prior[i] ?? 0, stock: stock[i] ?? 0, debt: debt[i] ?? 0,
    carry: (remaining[i] ?? 0) - (debt[i] ?? 0),
  }));
  const total = (key: keyof BasisLossRow): Cents => sumCents(rows.map(row => row[key]));
  return [...rows, {
    current: total('current'), prior: total('prior'), stock: total('stock'), debt: total('debt'), carry: total('carry'),
  }];
}
