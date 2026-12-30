/**
 * Form 7203 — S Corporation Shareholder Stock and Debt Basis Limitations.
 * Ordering: income increases, distributions, nondeductible expenses, then losses.
 * Excess distributions over stock basis are capital gain under IRC §1368(b)(2).
 */
import { clampMinZero, type Cents } from '../core/money.ts';
import type { Form7203Result, GeneratedK1, OwnerShareInput, ScheduleM2Result } from './business-types.ts';

const FULL_OWNERSHIP_BPS = 10_000;

function hasBasisInputs(owner: OwnerShareInput): boolean {
  return (
    owner.beginningStockBasisCents !== undefined ||
    owner.beginningDebtBasisCents !== undefined ||
    owner.capitalContributionsCents !== undefined
  );
}

function incomeIncreases(k1: GeneratedK1): Cents {
  return (
    clampMinZero(k1.ordinaryBusinessIncomeCents) +
    clampMinZero(k1.interestIncomeCents) +
    clampMinZero(k1.dividendsCents) +
    clampMinZero(k1.taxExemptInterestCents)
  );
}

function deductibleLossItems(k1: GeneratedK1, priorSuspended: Cents): Cents {
  return (
    clampMinZero(-k1.ordinaryBusinessIncomeCents) +
    clampMinZero(-k1.interestIncomeCents) +
    clampMinZero(-k1.dividendsCents) +
    priorSuspended
  );
}

function shareholderDistribution(owner: OwnerShareInput, k1: GeneratedK1): Cents {
  return owner.distributionsCents ?? k1.distributionsCents;
}

interface DistSplit {
  readonly nontaxableDistributionsCents: Cents;
  readonly dividendDistributionsCents: Cents;
  readonly excessDistributionGainCents: Cents;
}

function splitDistributions(
  distributionCents: Cents,
  basisBeforeDist: Cents,
  aaaShareCents: Cents,
  aepShareCents: Cents,
): DistSplit {
  const taxFreeAaa = Math.min(distributionCents, clampMinZero(aaaShareCents), clampMinZero(basisBeforeDist));
  let remaining = distributionCents - taxFreeAaa;
  const dividend = Math.min(remaining, clampMinZero(aepShareCents));
  remaining -= dividend;
  const basisAfterAaa = clampMinZero(basisBeforeDist - taxFreeAaa);
  const taxFreeBasis = Math.min(remaining, basisAfterAaa);
  remaining -= taxFreeBasis;
  return {
    nontaxableDistributionsCents: taxFreeAaa + taxFreeBasis,
    dividendDistributionsCents: dividend,
    excessDistributionGainCents: remaining,
  };
}

function aaaShareForOwner(m2: ScheduleM2Result | null, ownershipBps: number, fallbackAaa: Cents): Cents {
  if (m2 === null) return fallbackAaa;
  return Math.round((clampMinZero(m2.aaaBeforeDistributionsCents) * ownershipBps) / FULL_OWNERSHIP_BPS);
}

function aepShareForOwner(m2: ScheduleM2Result | null, ownershipBps: number): Cents {
  if (m2 === null) return 0;
  return Math.round((clampMinZero(m2.accumulatedEarningsAndProfitsCents) * ownershipBps) / FULL_OWNERSHIP_BPS);
}

interface LossApplication {
  readonly allowableLossCents: Cents;
  readonly endingStockBasisCents: Cents;
  readonly debtBasisAfterLossesCents: Cents;
  readonly suspendedLossCarryforwardCents: Cents;
}

function applyLosses(stockAfterNonded: Cents, debtBasis: Cents, totalLossCents: Cents): LossApplication {
  const stockLoss = Math.min(stockAfterNonded, totalLossCents);
  const remainingAfterStock = totalLossCents - stockLoss;
  const debtLoss = Math.min(debtBasis, remainingAfterStock);
  return {
    allowableLossCents: stockLoss + debtLoss,
    endingStockBasisCents: stockAfterNonded - stockLoss,
    debtBasisAfterLossesCents: debtBasis - debtLoss,
    suspendedLossCarryforwardCents: remainingAfterStock - debtLoss,
  };
}

function restoreDebtBasis(beginningDebt: Cents, carryforward: Cents, netIncrease: Cents): {
  readonly restorationCents: Cents;
  readonly stockIncreaseCents: Cents;
  readonly restoredDebtCents: Cents;
} {
  const restorationCents = Math.min(clampMinZero(carryforward), clampMinZero(netIncrease));
  return {
    restorationCents,
    stockIncreaseCents: clampMinZero(netIncrease) - restorationCents,
    restoredDebtCents: beginningDebt + restorationCents,
  };
}

function restoreOwnerDebt(owner: OwnerShareInput, netIncrease: Cents): {
  readonly restorationCents: Cents;
  readonly stockIncreaseCents: Cents;
  readonly restoredDebtCents: Cents;
} {
  const beginningDebt = (owner.beginningDebtBasisCents ?? 0) + (owner.shareholderLoanAdvancesCents ?? 0);
  return restoreDebtBasis(beginningDebt, owner.debtBasisReductionCarryforwardCents ?? 0, netIncrease);
}

/** Compute Form 7203 for one shareholder when basis inputs are present. */
export function computeForm7203ForOwner(
  owner: OwnerShareInput,
  k1: GeneratedK1,
  nondeductibleShareCents: Cents,
  m2: ScheduleM2Result | null,
): Form7203Result | null {
  if (!hasBasisInputs(owner)) return null;
  const beginningStockBasisCents = owner.beginningStockBasisCents ?? 0;
  const capitalContributionsCents = owner.capitalContributionsCents ?? 0;
  const incomeIncreasesCents = incomeIncreases(k1);
  const dist = shareholderDistribution(owner, k1);
  const nondeductibleExpensesCents = nondeductibleShareCents;
  const restored = restoreOwnerDebt(owner, capitalContributionsCents + incomeIncreasesCents - dist - nondeductibleExpensesCents);
  const stockBasisBeforeDistributionsCents = beginningStockBasisCents + capitalContributionsCents + incomeIncreasesCents - restored.restorationCents;
  const split = splitDistributions(
    dist,
    stockBasisBeforeDistributionsCents,
    aaaShareForOwner(m2, owner.ownershipBps, stockBasisBeforeDistributionsCents),
    aepShareForOwner(m2, owner.ownershipBps),
  );
  const afterDist = clampMinZero(stockBasisBeforeDistributionsCents - split.nontaxableDistributionsCents);
  const nondedStock = Math.min(afterDist, nondeductibleExpensesCents);
  const afterNonded = afterDist - nondedStock;
  // IRC §1367(b)(2)(A): nondeductible expenses exceeding remaining stock basis reduce debt basis (not below zero).
  const nondedDebt = Math.min(restored.restoredDebtCents, nondeductibleExpensesCents - nondedStock);
  const nondedApplied = nondedStock + nondedDebt;
  const debtAfterNonded = restored.restoredDebtCents - nondedDebt;
  const priorSuspended = owner.priorYearSuspendedLossCents ?? 0;
  const losses = applyLosses(afterNonded, debtAfterNonded, deductibleLossItems(k1, priorSuspended));
  const repayments = owner.shareholderLoanRepaymentsCents ?? 0;
  return {
    ownerName: owner.name,
    ownerTin: owner.tin,
    beginningStockBasisCents,
    capitalContributionsCents,
    incomeIncreasesCents,
    stockBasisBeforeDistributionsCents,
    nontaxableDistributionsCents: split.nontaxableDistributionsCents,
    dividendDistributionsCents: split.dividendDistributionsCents,
    excessDistributionGainCents: split.excessDistributionGainCents,
    nondeductibleExpensesCents: nondedApplied,
    allowableLossCents: losses.allowableLossCents,
    endingStockBasisCents: losses.endingStockBasisCents,
    beginningDebtBasisCents: owner.beginningDebtBasisCents ?? 0,
    debtBasisRestorationCents: restored.restorationCents,
    debtBasisAfterLossesCents: losses.debtBasisAfterLossesCents,
    endingDebtBasisCents: clampMinZero(losses.debtBasisAfterLossesCents - repayments),
    suspendedLossCarryforwardCents: losses.suspendedLossCarryforwardCents,
  };
}

/** Compute Form 7203 for every shareholder that supplied basis inputs. */
export function computeForm7203Batch(
  owners: readonly OwnerShareInput[],
  k1s: readonly GeneratedK1[],
  nondeductibleShares: readonly Cents[],
  m2: ScheduleM2Result | null,
): Form7203Result[] {
  const out: Form7203Result[] = [];
  for (const [i, owner] of owners.entries()) {
    const k1 = k1s[i];
    if (k1 === undefined) continue;
    const row = computeForm7203ForOwner(owner, k1, nondeductibleShares[i] ?? 0, m2);
    if (row) out.push(row);
  }
  return out;
}
