/**
 * Exact-cent Schedule K-1 allocation for Forms 1120-S and 1065.
 * Actual per-owner distributions win over ownership-percentage pro-rata.
 * Tax-exempt interest is never mixed into taxable interest.
 */
import { nonnegative, SEPARATE_KEYS } from './separate-items.ts';
import { partnerK1 } from './partner-capital.ts';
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
    return owners.map((o) => nonnegative(o.distributionsCents, 'Distributions'));
  }
  return allocateByOwnershipBps(aggregateCents, owners);
}

// The Form 1065 self-employment worksheet reverses signed Form 4797 line 17
// on lines 1d and 2. Allocate the adjusted total once to avoid rounding drift.
function seShares(input: BusinessIncomeInput, ordinary: Cents, shares: Cents[]): Cents[] {
  const disposition = input.ordinaryDispositionCents ?? 0;
  if (disposition === 0) return shares;
  return allocateByOwnershipBps(sumCents([ordinary, -disposition]), input.owners ?? []);
}

function computePartnerSe(isPartnership: boolean, o: OwnerShareInput, seShare: Cents, gp: Cents): Cents {
  if (!isPartnership) return 0;
  if (o.generalPartner === false) return o.guaranteedPaymentsCents ?? 0;
  return sumCents([seShare, gp]);
}

/** Service payments include partner health insurance. Capital payments are separate. */
export function guaranteedTotal(owner: OwnerShareInput): Cents {
  const services = nonnegative(owner.guaranteedPaymentsCents, 'Guaranteed service payments');
  const capital = nonnegative(owner.guaranteedCapitalCents, 'Guaranteed capital payments');
  if (nonnegative(owner.partnerMedicalCents, 'Medical insurance') > services) {
    fail('INVALID_INPUT', 'Include the medical insurance amount in guaranteed service payments.');
  }
  return sumCents([services, capital]);
}

function shareAt(shares: readonly Cents[], index: number): Cents {
  return shares[index] ?? 0;
}

function investmentShares(input: BusinessIncomeInput, owners: readonly OwnerShareInput[]) {
  return {
    interest: allocateByOwnershipBps(input.separatelyStatedInterestCents ?? 0, owners),
    dividends: allocateByOwnershipBps(input.separatelyStatedDividendsCents ?? 0, owners),
    taxExempt: allocateByOwnershipBps(input.separatelyStatedTaxExemptInterestCents ?? 0, owners),
    nondeductible: allocateByOwnershipBps(nonnegative(input.nondeductibleExpensesCents, 'Nondeductible expenses'), owners),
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
  const employment = isPartnership ? seShares(input, ordinaryIncomeCents, ordinary) : [];
  const { interest, dividends, taxExempt, nondeductible } = investmentShares(input, owners);
  const separate = SEPARATE_KEYS.map(key => [key, allocateByOwnershipBps(input[key] ?? 0, owners)] as const);
  const distributions = ownerDistributions(owners, nonnegative(input.distributionsCents, 'Distributions'));
  return owners.map((o, i) => {
    const shareOrdinary = shareAt(ordinary, i);
    const gp = isPartnership ? guaranteedTotal(o) : 0;
    const k1: GeneratedK1 = {
      ...Object.fromEntries(separate.map(([key, values]) => [key, shareAt(values, i)])),
      ownerName: o.name,
      ownerTin: o.tin,
      ownershipBps: o.ownershipBps,
      ordinaryBusinessIncomeCents: shareOrdinary,
      interestIncomeCents: shareAt(interest, i),
      dividendsCents: shareAt(dividends, i),
      taxExemptInterestCents: shareAt(taxExempt, i),
      guaranteedPaymentsCents: gp,
      nondeductibleExpensesCents: shareAt(nondeductible, i),
      shareholderLoanRepaymentsCents: o.shareholderLoanRepaymentsCents,
      selfEmploymentEarningsCents: computePartnerSe(isPartnership, o, shareAt(employment, i), gp),
      distributionsCents: shareAt(distributions, i),
    };
    return isPartnership ? partnerK1(o, k1) : k1;
  });
}
