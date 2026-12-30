/**
 * IRC §705 / §752 partner outside basis, §731 excess-distribution gain,
 * and §704(d) loss limitation with suspended-loss carryforward.
 */
import { positiveItems, negativeItems } from './separate-items.ts';
import { clampMinZero, type Cents } from '../core/money.ts';
import type { GeneratedK1, OwnerShareInput, PartnerBasisResult } from './business-types.ts';

function hasPartnerBasisInputs(owner: OwnerShareInput): boolean {
  return (
    owner.beginningOutsideBasisCents !== undefined ||
    owner.capitalContributionsCents !== undefined ||
    owner.recourseLiabilitiesShareCents !== undefined ||
    owner.nonrecourseLiabilitiesShareCents !== undefined ||
    owner.qualifiedNonrecourseLiabilitiesShareCents !== undefined
  );
}

function liabilityShare(recourse: Cents, nonrecourse: Cents, qualified: Cents): Cents {
  return recourse + nonrecourse + qualified;
}

function currentLiabilityShare(owner: OwnerShareInput): {
  readonly recourse: Cents;
  readonly nonrecourse: Cents;
  readonly qualified: Cents;
  readonly total: Cents;
} {
  const recourse = owner.recourseLiabilitiesShareCents ?? 0;
  const nonrecourse = owner.nonrecourseLiabilitiesShareCents ?? 0;
  const qualified = owner.qualifiedNonrecourseLiabilitiesShareCents ?? 0;
  return { recourse, nonrecourse, qualified, total: liabilityShare(recourse, nonrecourse, qualified) };
}

function beginningLiabilityShare(owner: OwnerShareInput): Cents {
  return liabilityShare(
    owner.beginningRecourseLiabilitiesShareCents ?? 0,
    owner.beginningNonrecourseLiabilitiesShareCents ?? 0,
    owner.beginningQualifiedNonrecourseLiabilitiesShareCents ?? 0,
  );
}

function incomeIncreases(k1: GeneratedK1): Cents {
  return (
    clampMinZero(k1.ordinaryBusinessIncomeCents) +
    clampMinZero(k1.interestIncomeCents) +
    clampMinZero(k1.dividendsCents) +
    clampMinZero(k1.taxExemptInterestCents) +
    positiveItems(k1) + clampMinZero(k1.otherTaxExemptCents ?? 0)
  );
}

function currentYearLosses(k1: GeneratedK1, nondeductibleShare: Cents, priorSuspended: Cents): Cents {
  return (
    clampMinZero(-k1.ordinaryBusinessIncomeCents) +
    clampMinZero(-k1.interestIncomeCents) +
    clampMinZero(-k1.dividendsCents) +
    negativeItems(k1) + nondeductibleShare +
    priorSuspended
  );
}

/** Compute §705 outside basis for one partner when basis inputs are present. */
export function computePartnerBasisForOwner(
  owner: OwnerShareInput,
  k1: GeneratedK1,
  nondeductibleShareCents: Cents,
): PartnerBasisResult | null {
  if (!hasPartnerBasisInputs(owner)) return null;
  const beginningOutsideBasisCents = owner.beginningOutsideBasisCents ?? 0;
  const capitalContributionsCents = owner.capitalContributionsCents ?? 0;
  const current = currentLiabilityShare(owner);
  const beginLiab = beginningLiabilityShare(owner);
  const liabilityDelta = current.total - beginLiab;
  const liabilityShareIncreaseCents = clampMinZero(liabilityDelta);
  const liabilityShareDecreaseCents = clampMinZero(-liabilityDelta);
  const incomeIncreasesCents = incomeIncreases(k1);
  const distributionsCents = owner.distributionsCents ?? k1.distributionsCents;
  const basisBeforeDist =
    beginningOutsideBasisCents +
    capitalContributionsCents +
    liabilityShareIncreaseCents +
    incomeIncreasesCents;
  const deemedDist = distributionsCents + liabilityShareDecreaseCents;
  const excessDistributionGainCents = clampMinZero(deemedDist - basisBeforeDist);
  const basisAfterDist = clampMinZero(basisBeforeDist - deemedDist);
  const priorSuspended = owner.priorYearSuspendedLossCents ?? 0;
  const totalLoss = currentYearLosses(k1, nondeductibleShareCents, priorSuspended);
  const allowableLossCents = Math.min(basisAfterDist, totalLoss);
  return {
    ownerName: owner.name,
    ownerTin: owner.tin,
    beginningOutsideBasisCents,
    capitalContributionsCents,
    liabilityShareIncreaseCents,
    liabilityShareDecreaseCents,
    recourseLiabilitiesShareCents: current.recourse,
    nonrecourseLiabilitiesShareCents: current.nonrecourse,
    qualifiedNonrecourseLiabilitiesShareCents: current.qualified,
    incomeIncreasesCents,
    distributionsCents,
    excessDistributionGainCents,
    nondeductibleExpensesCents: nondeductibleShareCents,
    allowableLossCents,
    endingOutsideBasisCents: basisAfterDist - allowableLossCents,
    suspendedLossCarryforwardCents: totalLoss - allowableLossCents,
  };
}

/** Compute partner basis for every partner that supplied basis inputs. */
export function computePartnerBasisBatch(
  owners: readonly OwnerShareInput[],
  k1s: readonly GeneratedK1[],
  nondeductibleShares: readonly Cents[],
): PartnerBasisResult[] {
  const out: PartnerBasisResult[] = [];
  for (const [i, owner] of owners.entries()) {
    const k1 = k1s[i];
    if (k1 === undefined) continue;
    const row = computePartnerBasisForOwner(owner, k1, nondeductibleShares[i] ?? 0);
    if (row) out.push(row);
  }
  return out;
}
