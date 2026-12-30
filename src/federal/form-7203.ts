/**
 * S corporation shareholder basis, default ordering and one debt per owner.
 * IRS Form 7203 (Rev. December 2022), https://www.irs.gov/instructions/i7203
 */
import { fail } from '../core/errors.ts';
import { clampMinZero, sumCents, type Cents } from '../core/money.ts';
import { FULL_OWNERSHIP_BPS, type Form7203Result, type GeneratedK1, type OwnerShareInput, type ScheduleM2Result } from './business-types.ts';
import { currentLosses, lossSchedule, priorLosses } from './form-7203-losses.ts';
import { netRental, nonnegative } from './separate-items.ts';

function hasBasisInputs(owner: OwnerShareInput): boolean {
  if (owner.basisPending) return false;
  return owner.beginningStockBasisCents !== undefined || owner.beginningDebtBasisCents !== undefined ||
    owner.capitalContributionsCents !== undefined || owner.shareholderLoanAdvancesCents !== undefined ||
    owner.beginningLoanBalanceCents !== undefined;
}

function positive(value: Cents | undefined): Cents {
  return clampMinZero(value ?? 0);
}

/** Lines 3a–3m. Separate positive K-1 items from Part III losses. */
function increases(owner: OwnerShareInput, k1: GeneratedK1): Cents[] {
  return [
    positive(k1.ordinaryBusinessIncomeCents), positive(k1.rentalRealEstateCents), positive(netRental(k1)),
    positive(k1.interestIncomeCents), positive(k1.dividendsCents), positive(k1.royaltiesCents),
    positive(k1.shortTermGainCents) + positive(k1.longTermGainCents), positive(k1.section1231Cents),
    positive(k1.separateOtherIncomeCents), nonnegative(owner.excessDepletionCents, 'Excess depletion'),
    positive(k1.taxExemptInterestCents) + positive(k1.otherTaxExemptCents),
    nonnegative(owner.creditRecaptureCents, 'Credit recapture'), nonnegative(owner.stockBasisIncreaseCents, 'Other increases'),
  ];
}

/** Round once, to the nearest cent, without rounding line 25 first. */
function proportion(amount: Cents, part: Cents, whole: Cents): Cents {
  if (whole === 0) return 0;
  return Number((BigInt(amount) * BigInt(part) + BigInt(whole) / 2n) / BigInt(whole));
}

function loanActivity(owner: OwnerShareInput) {
  const advances = nonnegative(owner.shareholderLoanAdvancesCents, 'Loan advances');
  const repayments = nonnegative(owner.shareholderLoanRepaymentsCents, 'Principal repayments');
  const net = owner.openAccountDebt ? Math.min(advances, repayments) : 0;
  return { advancesCents: advances - net, repaymentsCents: repayments - net };
}

function loanSchedule(owner: OwnerShareInput, netIncrease: Cents) {
  const beginningDebtBasisCents = nonnegative(owner.beginningDebtBasisCents, 'Beginning debt basis');
  // Legacy workpapers recorded basis and the amount of unrecovered reductions.
  const beginningLoanBalanceCents = owner.beginningLoanBalanceCents ??
    sumCents([beginningDebtBasisCents, nonnegative(owner.debtBasisReductionCarryforwardCents, 'Debt basis reduction')]);
  const capacity = beginningLoanBalanceCents - beginningDebtBasisCents;
  if (capacity < 0) fail('INVALID_INPUT', 'Beginning debt basis exceeds outstanding principal.');
  const { advancesCents, repaymentsCents } = loanActivity(owner);
  const face = sumCents([beginningLoanBalanceCents, advancesCents]);
  if (repaymentsCents > face) fail('INVALID_INPUT', 'Principal repayments exceed the outstanding loan.');
  const debtBasisRestorationCents = Math.min(capacity, clampMinZero(netIncrease));
  const basis = sumCents([beginningDebtBasisCents, advancesCents, debtBasisRestorationCents]);
  const nontaxableRepaymentCents = proportion(repaymentsCents, basis, face);
  return {
    beginningDebtBasisCents, beginningLoanBalanceCents, advancesCents, repaymentsCents,
    endingLoanBalanceCents: face - repaymentsCents, debtBasisRestorationCents, nontaxableRepaymentCents,
    basisAfterRepayment: basis - nontaxableRepaymentCents,
  };
}

function stockSchedule(owner: OwnerShareInput, k1: GeneratedK1, nondeductible: Cents, dividend: Cents) {
  const beginningStockBasisCents = nonnegative(owner.beginningStockBasisCents, 'Beginning stock basis');
  const capitalContributionsCents = nonnegative(owner.capitalContributionsCents, 'Contributions');
  const income = increases(owner, k1);
  const incomeIncreasesCents = sumCents(income);
  const stockBasisBeforeDistributionsCents = sumCents([beginningStockBasisCents, capitalContributionsCents, incomeIncreasesCents]);
  const distributions = nonnegative(k1.distributionsCents - dividend, 'Nondividend distributions');
  const reductions = [
    nonnegative(nondeductible, 'Nondeductible expenses'), nonnegative(owner.oilGasDepletionCents, 'Oil and gas depletion'),
    nonnegative(owner.businessCreditReductionCents, 'Credit reduction'),
  ];
  const afterDistribution = clampMinZero(stockBasisBeforeDistributionsCents - distributions);
  const applied = Math.min(afterDistribution, sumCents(reductions));
  const stockBasisDecreaseCents = nonnegative(owner.stockBasisDecreaseCents, 'Other decreases');
  return {
    beginningStockBasisCents, capitalContributionsCents, incomeIncreasesCents, stockBasisBeforeDistributionsCents,
    increases: income, reductions, stockBasisDecreaseCents,
    nontaxableDistributionsCents: Math.min(stockBasisBeforeDistributionsCents, distributions),
    dividendDistributionsCents: dividend,
    excessDistributionGainCents: clampMinZero(distributions - stockBasisBeforeDistributionsCents),
    stockBeforeLosses: afterDistribution - applied, applied,
    // Line 23. Contributions do not restore basis. Subtract Part III losses before restoring.
    netBeforeLosses: incomeIncreasesCents - distributions - sumCents(reductions) - stockBasisDecreaseCents,
    excessNondeductible: clampMinZero(sumCents(reductions) - afterDistribution),
  };
}

/** Compute the stock, debt, and loss schedules together for one shareholder. */
export function computeForm7203ForOwner(
  owner: OwnerShareInput,
  k1: GeneratedK1,
  nondeductibleShareCents: Cents,
  m2: ScheduleM2Result | null,
): Form7203Result | null {
  const dividend = proportion(m2?.dividendDistributionsCents ?? 0, owner.ownershipBps, FULL_OWNERSHIP_BPS);
  return shareholderBasis(owner, k1, nondeductibleShareCents, dividend);
}

function shareholderBasis(
  owner: OwnerShareInput,
  k1: GeneratedK1,
  nondeductibleShareCents: Cents,
  dividend: Cents,
): Form7203Result | null {
  if (!hasBasisInputs(owner)) return null;
  const { stockBeforeLosses, applied, netBeforeLosses, excessNondeductible, ...stock } =
    stockSchedule(owner, k1, nondeductibleShareCents, dividend);
  const current = currentLosses(k1);
  const prior = priorLosses(owner);
  const { basisAfterRepayment, ...loan } = loanSchedule(owner, netBeforeLosses - sumCents(current) - sumCents(prior));
  const nondeductibleDebtCents = Math.min(basisAfterRepayment, excessNondeductible);
  const debtBeforeLosses = basisAfterRepayment - nondeductibleDebtCents;
  const losses = lossSchedule(current, prior, stockBeforeLosses, debtBeforeLosses);
  const totals = losses.at(-1);
  if (!totals) fail('INVALID_INPUT', 'Loss columns are incomplete.');
  const endingStockBasisCents = clampMinZero(stockBeforeLosses - totals.stock - loan.debtBasisRestorationCents - stock.stockBasisDecreaseCents);
  const endingDebtBasisCents = debtBeforeLosses - totals.debt;
  return {
    ...stock, ...loan, ownerName: owner.name, ownerTin: owner.tin, losses, nondeductibleDebtCents,
    nondeductibleExpensesCents: applied + nondeductibleDebtCents,
    allowableLossCents: totals.stock + totals.debt,
    endingStockBasisCents, endingDebtBasisCents, debtBasisAfterLossesCents: endingDebtBasisCents,
    suspendedLossCarryforwardCents: totals.carry,
  };
}

/** Allocate the dividend tier by actual distributions without losing a rounding cent. */
export function dividendShares(k1s: readonly GeneratedK1[], dividend: Cents): Cents[] {
  const total = sumCents(k1s.map(k1 => nonnegative(k1.distributionsCents, 'Distributions')));
  let cumulative = 0;
  let assigned = 0;
  return k1s.map(k1 => {
    cumulative += k1.distributionsCents;
    const share = proportion(dividend, cumulative, total) - assigned;
    assigned += share;
    return share;
  });
}

/** Compute Form 7203 for every shareholder that supplied basis inputs. */
export function computeForm7203Batch(
  owners: readonly OwnerShareInput[],
  k1s: readonly GeneratedK1[],
  nondeductibleShares: readonly Cents[],
  m2: ScheduleM2Result | null,
): Form7203Result[] {
  const dividends = dividendShares(k1s, m2?.dividendDistributionsCents ?? 0);
  const out: Form7203Result[] = [];
  for (const [i, owner] of owners.entries()) {
    const k1 = k1s[i];
    if (k1 === undefined) continue;
    const row = shareholderBasis(owner, k1, nondeductibleShares[i] ?? 0, dividends[i] ?? 0);
    if (row) out.push(row);
  }
  return out;
}
