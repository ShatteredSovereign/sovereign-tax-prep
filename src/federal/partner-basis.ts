/**
 * IRC §705 / §752 partner outside basis, §731 excess-distribution gain,
 * and §704(d) loss limitation with suspended-loss carryforward.
 */
import { positiveItems, negativeItems, nonnegative } from './separate-items.ts';
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import type { GeneratedK1, OwnerShareInput, PartnerBasisResult } from './business-types.ts';

function hasPartnerBasisInputs(owner: OwnerShareInput): boolean {
  if (owner.basisPending || owner.debtSharesPending) return false;
  return (
    owner.beginningOutsideBasisCents !== undefined ||
    owner.priorNondeductibleCents !== undefined ||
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

/** A decrease in the partner's liability share is deemed money under §752(b). */
export function partnerLiabilityChange(owner: OwnerShareInput): number {
  return currentLiabilityShare(owner).total - beginningLiabilityShare(owner);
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

function deductibleLosses(k1: GeneratedK1, priorSuspended: Cents): Cents {
  return (
    clampMinZero(-k1.ordinaryBusinessIncomeCents) +
    clampMinZero(-k1.interestIncomeCents) +
    clampMinZero(-k1.dividendsCents) +
    negativeItems(k1) +
    priorSuspended
  );
}

/**
 * Partner basis worksheet, lines 12 through 16. Use basis for nondeductible
 * expenses before losses. Each unused amount retains its own character.
 * https://www.irs.gov/instructions/i1065sk1
 */
function applyBasisLimits(owner: OwnerShareInput, k1: GeneratedK1, basis: Cents, current: Cents) {
  const expenses = sumCents([
    nonnegative(owner.priorNondeductibleCents, 'Prior nondeductible expenses'),
    nonnegative(current, 'Nondeductible expenses'),
  ]);
  const nondeductibleExpensesCents = Math.min(basis, expenses);
  const available = basis - nondeductibleExpensesCents;
  const losses = deductibleLosses(k1, nonnegative(owner.priorYearSuspendedLossCents, 'Prior suspended loss'));
  const allowableLossCents = Math.min(available, losses);
  return {
    nondeductibleExpensesCents,
    suspendedNondeductibleCents: expenses - nondeductibleExpensesCents,
    allowableLossCents,
    endingOutsideBasisCents: available - allowableLossCents,
    suspendedLossCarryforwardCents: losses - allowableLossCents,
  };
}

/** Compute §705 outside basis for one partner when basis inputs are present. */
export function computePartnerBasisForOwner(
  owner: OwnerShareInput,
  k1: GeneratedK1,
  nondeductibleShareCents: Cents,
): PartnerBasisResult | null {
  if (!hasPartnerBasisInputs(owner)) return null;
  const beginningOutsideBasisCents = owner.beginningOutsideBasisCents ?? 0;
  const capitalContributionsCents = sumCents([owner.capitalContributionsCents ?? 0, owner.propertyContributionCents ?? 0]);
  const current = currentLiabilityShare(owner);
  const liabilityDelta = partnerLiabilityChange(owner);
  const liabilityShareIncreaseCents = clampMinZero(liabilityDelta);
  const liabilityShareDecreaseCents = clampMinZero(-liabilityDelta);
  const incomeIncreasesCents = incomeIncreases(k1);
  const cash = owner.distributionsCents ?? k1.distributionsCents;
  const basisBeforeDist =
    beginningOutsideBasisCents +
    capitalContributionsCents +
    liabilityShareIncreaseCents +
    incomeIncreasesCents;
  const deemedDist = cash + liabilityShareDecreaseCents;
  const excessDistributionGainCents = clampMinZero(deemedDist - basisBeforeDist);
  // For ordinary nonliquidating distributions, property basis is limited to
  // available outside basis after money. Only excess money triggers §731 gain.
  const afterMoney = clampMinZero(basisBeforeDist - deemedDist);
  const property = Math.min(afterMoney, nonnegative(owner.propertyDistributionCents, 'Property distributions'));
  const distributionsCents = cash + property;
  const basisAfterDist = afterMoney - property;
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
    ...applyBasisLimits(owner, k1, basisAfterDist, nondeductibleShareCents),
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
