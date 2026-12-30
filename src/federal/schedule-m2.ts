/**
 * Form 1120-S Schedule M-2: Accumulated Adjustments Account (AAA),
 * Other Adjustments Account (OAA), and Previously Taxed Income (PTI).
 * Distribution ordering follows IRC §1368.
 */
import { positiveItems, negativeItems, nonnegative } from './separate-items.ts';
import { clampMinZero, type Cents } from '../core/money.ts';
import type { BusinessIncomeInput, ScheduleM2Result } from './business-types.ts';

function separatelyStatedIncome(input: BusinessIncomeInput): Cents {
  const interest = input.separatelyStatedInterestCents ?? 0;
  const dividends = input.separatelyStatedDividendsCents ?? 0;
  return clampMinZero(interest) + clampMinZero(dividends) + positiveItems(input);
}

function separatelyStatedLoss(input: BusinessIncomeInput): Cents {
  const interest = input.separatelyStatedInterestCents ?? 0;
  const dividends = input.separatelyStatedDividendsCents ?? 0;
  return clampMinZero(-interest) + clampMinZero(-dividends) + negativeItems(input);
}

function taxExemptIncome(input: BusinessIncomeInput): Cents {
  const m2 = input.scheduleM2?.taxExemptIncomeCents;
  if (m2 !== undefined) return m2;
  return (input.separatelyStatedTaxExemptInterestCents ?? 0) + (input.otherTaxExemptCents ?? 0);
}

interface AaaOps {
  readonly beginningAaaCents: Cents;
  readonly ordinaryIncomeCents: Cents;
  readonly separatelyStatedIncomeCents: Cents;
  readonly otherAdditionsCents: Cents;
  readonly ordinaryLossCents: Cents;
  readonly separatelyStatedLossCents: Cents;
  readonly nondeductibleExpensesCents: Cents;
  readonly otherReductionsCents: Cents;
  readonly aaaBeforeDistributionsCents: Cents;
}

function m2Cents(input: BusinessIncomeInput, key: keyof NonNullable<BusinessIncomeInput['scheduleM2']>): Cents {
  return input.scheduleM2?.[key] ?? 0;
}

function computeAaaOps(input: BusinessIncomeInput, ordinaryBusinessIncomeCents: Cents): AaaOps {
  const m2 = input.scheduleM2 ?? {};
  const beginningAaaCents = m2.beginningAaaCents ?? 0;
  const ordinaryIncomeCents = clampMinZero(ordinaryBusinessIncomeCents);
  const ordinaryLossCents = clampMinZero(-ordinaryBusinessIncomeCents);
  const separatelyStatedIncomeCents = separatelyStatedIncome(input);
  const separatelyStatedLossCents = separatelyStatedLoss(input);
  const otherAdditionsCents = m2.otherAdditionsCents ?? 0;
  const nondeductibleExpensesCents = nonnegative(input.nondeductibleExpensesCents, 'Nondeductible expenses');
  const otherReductionsCents = m2.otherReductionsCents ?? 0;
  const aaaBeforeDistributionsCents =
    beginningAaaCents +
    ordinaryIncomeCents +
    separatelyStatedIncomeCents +
    otherAdditionsCents -
    ordinaryLossCents -
    separatelyStatedLossCents -
    nondeductibleExpensesCents -
    otherReductionsCents;
  return {
    beginningAaaCents,
    ordinaryIncomeCents,
    separatelyStatedIncomeCents,
    otherAdditionsCents,
    ordinaryLossCents,
    separatelyStatedLossCents,
    nondeductibleExpensesCents,
    otherReductionsCents,
    aaaBeforeDistributionsCents,
  };
}

function distributionsFromPositiveAccount(availableCents: Cents, remainingDistCents: Cents): Cents {
  return Math.min(clampMinZero(availableCents), remainingDistCents);
}

/** Compute Schedule M-2 AAA / OAA / PTI rollforward for Form 1120-S. */
export function computeScheduleM2(
  input: BusinessIncomeInput,
  ordinaryBusinessIncomeCents: Cents,
): ScheduleM2Result {
  const ops = computeAaaOps(input, ordinaryBusinessIncomeCents);
  // Distributions draw on AAA before the year's net negative adjustment.
  const ordered = orderDistributions(input, Math.max(ops.beginningAaaCents, ops.aaaBeforeDistributionsCents));
  return {
    ...ops,
    distributionsFromAaaCents: ordered.distributionsFromAaaCents,
    endingAaaCents: ops.aaaBeforeDistributionsCents - ordered.distributionsFromAaaCents,
    beginningOaaCents: ordered.beginningOaaCents,
    taxExemptIncomeCents: ordered.taxExemptIncomeCents,
    taxExemptExpensesCents: ordered.taxExemptExpensesCents,
    endingOaaCents: ordered.endingOaaCents,
    beginningPtiCents: ordered.beginningPtiCents,
    distributionsFromPtiCents: ordered.distributionsFromPtiCents,
    endingPtiCents: ordered.beginningPtiCents - ordered.distributionsFromPtiCents,
    dividendDistributionsCents: ordered.dividendDistributionsCents,
    accumulatedEarningsAndProfitsCents: ordered.accumulatedEarningsAndProfitsCents,
  };
}

function orderDistributions(input: BusinessIncomeInput, aaaBeforeDistributionsCents: Cents): {
  readonly distributionsFromAaaCents: Cents;
  readonly dividendDistributionsCents: Cents;
  readonly beginningPtiCents: Cents;
  readonly distributionsFromPtiCents: Cents;
  readonly beginningOaaCents: Cents;
  readonly taxExemptIncomeCents: Cents;
  readonly taxExemptExpensesCents: Cents;
  readonly endingOaaCents: Cents;
  readonly accumulatedEarningsAndProfitsCents: Cents;
} {
  const totalDist = nonnegative(input.distributionsCents, 'Distributions');
  const distributionsFromAaaCents = distributionsFromPositiveAccount(aaaBeforeDistributionsCents, totalDist);
  let remaining = totalDist - distributionsFromAaaCents;
  // Default order, absent a special election. See Schedule M-2 in https://www.irs.gov/instructions/i1120s.
  const beginningPtiCents = m2Cents(input, 'beginningPtiCents');
  const distributionsFromPtiCents = distributionsFromPositiveAccount(beginningPtiCents, remaining);
  remaining -= distributionsFromPtiCents;
  const aep = m2Cents(input, 'accumulatedEarningsAndProfitsCents');
  const dividendDistributionsCents = distributionsFromPositiveAccount(aep, remaining);
  remaining -= dividendDistributionsCents;
  const beginningOaaCents = m2Cents(input, 'beginningOaaCents');
  const taxExemptIncomeCents = taxExemptIncome(input);
  const taxExemptExpensesCents = m2Cents(input, 'taxExemptExpensesCents');
  const oaaBeforeDist = beginningOaaCents + taxExemptIncomeCents - taxExemptExpensesCents;
  const distributionsFromOaa = distributionsFromPositiveAccount(oaaBeforeDist, remaining);
  return {
    distributionsFromAaaCents,
    dividendDistributionsCents,
    beginningPtiCents,
    distributionsFromPtiCents,
    beginningOaaCents,
    taxExemptIncomeCents,
    taxExemptExpensesCents,
    endingOaaCents: oaaBeforeDist - distributionsFromOaa,
    accumulatedEarningsAndProfitsCents: aep,
  };
}
