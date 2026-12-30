/**
 * Exact-cent Schedule K-1 allocation for Forms 1120-S and 1065.
 * Actual per-owner distributions win over ownership-percentage pro-rata.
 * Tax-exempt interest is never mixed into taxable interest.
 */
import { SEPARATE_KEYS } from './separate-items.ts';
import { fail } from '../core/errors.ts';
import { assertCents, sumCents, type Cents } from '../core/money.ts';
import { FULL_OWNERSHIP_BPS, type BusinessIncomeInput, type GeneratedK1, type OwnerShareInput } from './business-types.ts';

/** Validate that owner basis points sum to 100.00%. */
export function validateOwnershipBps(owners: readonly OwnerShareInput[]): void {
  if (owners.length === 0) return;
  const total = sumCents(owners.map((o) => o.ownershipBps));
  if (total !== FULL_OWNERSHIP_BPS) {
    fail('INVALID_INPUT', `Owner ownership basis points must sum to 10000 (100%); received ${total}`);
  }
}

function largestRemainderOrder(absTotal: Cents, owners: readonly OwnerShareInput[]): number[] {
  return owners
    .map((o, i) => ({ i, frac: (absTotal * o.ownershipBps) % FULL_OWNERSHIP_BPS }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
    .map((row) => row.i);
}

/** Allocate integer cents by ownership bps so the shares sum to the total. */
export function allocateByOwnershipBps(totalCents: Cents, owners: readonly OwnerShareInput[]): Cents[] {
  const total = assertCents(totalCents, 'totalCents');
  if (owners.length === 0) return [];
  if (total === 0) return owners.map(() => 0);
  const sign = total < 0 ? -1 : 1;
  const absTotal = Math.abs(total);
  const shares = owners.map((o) => Math.floor((absTotal * o.ownershipBps) / FULL_OWNERSHIP_BPS));
  let remainder = absTotal - sumCents(shares);
  for (const idx of largestRemainderOrder(absTotal, owners)) {
    if (remainder <= 0) break;
    shares[idx] = (shares[idx] ?? 0) + 1;
    remainder -= 1;
  }
  return shares.map((v) => sign * v);
}

function anyActualDistributions(owners: readonly OwnerShareInput[]): boolean {
  return owners.some((o) => o.distributionsCents !== undefined);
}

function ownerDistributions(
  owners: readonly OwnerShareInput[],
  aggregateCents: Cents,
): Cents[] {
  if (anyActualDistributions(owners)) {
    return owners.map((o) => o.distributionsCents ?? 0);
  }
  return allocateByOwnershipBps(aggregateCents, owners);
}

function computePartnerSe(isPartnership: boolean, o: OwnerShareInput, shareOrdinary: Cents, gp: Cents): Cents {
  if (!isPartnership || o.generalPartner === false) return 0;
  return shareOrdinary + gp;
}

function shareAt(shares: readonly Cents[], index: number): Cents {
  return shares[index] ?? 0;
}

function investmentShares(input: BusinessIncomeInput, owners: readonly OwnerShareInput[]) {
  return {
    interest: allocateByOwnershipBps(input.separatelyStatedInterestCents ?? 0, owners),
    dividends: allocateByOwnershipBps(input.separatelyStatedDividendsCents ?? 0, owners),
    taxExempt: allocateByOwnershipBps(input.separatelyStatedTaxExemptInterestCents ?? 0, owners),
  };
}

/** Build Schedule K-1s for every owner. */
export function allocateK1s(
  input: BusinessIncomeInput,
  ordinaryIncomeCents: Cents,
  isPartnership: boolean,
): GeneratedK1[] {
  const owners = input.owners ?? [];
  validateOwnershipBps(owners);
  const ordinary = allocateByOwnershipBps(ordinaryIncomeCents, owners);
  const { interest, dividends, taxExempt } = investmentShares(input, owners);
  const separate = SEPARATE_KEYS.map(key => [key, allocateByOwnershipBps(input[key] ?? 0, owners)] as const);
  const distributions = ownerDistributions(owners, input.distributionsCents ?? 0);
  return owners.map((o, i) => {
    const shareOrdinary = shareAt(ordinary, i);
    const gp = isPartnership ? (o.guaranteedPaymentsCents ?? 0) : 0;
    return {
      ...Object.fromEntries(separate.map(([key, values]) => [key, shareAt(values, i)])),
      ownerName: o.name,
      ownerTin: o.tin,
      ownershipBps: o.ownershipBps,
      ordinaryBusinessIncomeCents: shareOrdinary,
      interestIncomeCents: shareAt(interest, i),
      dividendsCents: shareAt(dividends, i),
      taxExemptInterestCents: shareAt(taxExempt, i),
      guaranteedPaymentsCents: gp,
      selfEmploymentEarningsCents: computePartnerSe(isPartnership, o, shareOrdinary, gp),
      distributionsCents: shareAt(distributions, i),
    };
  });
}
