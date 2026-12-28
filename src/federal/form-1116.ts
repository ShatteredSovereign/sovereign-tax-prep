/**
 * Form 1116 Foreign Tax Credit limitation by basket (IRC §904).
 * All money is integer cents (FM-023). Fail-closed on unsafe numerics (FM-029).
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, sumCents, type Cents } from '../core/money.ts';
import type { FtcBasket, FtcCarryforwardVintage, Form1116SourceLine } from '../workpapers/types.ts';

const FTC_CARRYFORWARD_YEARS = 10;
const LIMITATION_BPS = 10_000;
const VALID_BASKETS: ReadonlySet<string> = new Set(['passive', 'general', 'branch', '951A']);

/** Form 1116 computation result for one tax year. */
export interface Form1116ComputeResult {
  readonly limitationByBasket: Readonly<Record<FtcBasket, Cents>>;
  readonly creditAllowedCents: Cents;
  readonly unusedCarryforwardCents: Cents;
  readonly remainingCarryforwards: readonly FtcCarryforwardVintage[];
}

/** Assert a Form 1116 basket identifier. */
export function assertFtcBasket(value: string): FtcBasket {
  if (!VALID_BASKETS.has(value)) {
    fail('INVALID_INPUT', `Invalid Form 1116 basket "${value}". Expected passive, general, branch, or 951A.`);
  }
  return value as FtcBasket;
}

/** Normalize a country code, including the RIC regulated-investment-company code. */
export function normalizeCountryCode(code: string): string {
  const clean = code.trim().toUpperCase();
  if (clean === 'RIC') return 'RIC';
  if (!/^[A-Z]{2}$/.test(clean)) {
    fail('INVALID_INPUT', `Invalid Form 1116 country code "${code}". Use ISO-2 or RIC.`);
  }
  return clean;
}

function basketForeignTaxable(lines: readonly Form1116SourceLine[], basket: FtcBasket): Cents {
  const inBasket = lines.filter((line) => line.basket === basket);
  const gross = sumCents(inBasket.map((line) => assertCents(line.foreignGrossIncomeCents, 'foreignGrossIncomeCents')));
  const deductions = sumCents(inBasket.map((line) => assertCents(line.apportionedDeductionsCents, 'apportionedDeductionsCents')));
  return clampMinZero(gross - deductions);
}

function basketForeignTax(lines: readonly Form1116SourceLine[], basket: FtcBasket): Cents {
  return sumCents(lines.filter((line) => line.basket === basket).map((line) => {
    const paid = assertCents(line.foreignTaxPaidCents, 'foreignTaxPaidCents');
    const accrued = assertCents(line.foreignTaxAccruedCents, 'foreignTaxAccruedCents');
    return paid + accrued;
  }));
}

function limitationForBasket(usTaxCents: Cents, foreignTaxableCents: Cents, worldwideTaxableCents: Cents): Cents {
  if (usTaxCents <= 0 || foreignTaxableCents <= 0 || worldwideTaxableCents <= 0) return 0;
  const ratioBps = Math.round((foreignTaxableCents * LIMITATION_BPS) / worldwideTaxableCents);
  return Math.min(usTaxCents, applyRateBps(usTaxCents, Math.min(LIMITATION_BPS, Math.max(0, ratioBps))));
}

function usableCarryforward(
  vintages: readonly FtcCarryforwardVintage[],
  basket: FtcBasket,
  taxYear: number,
): Cents {
  return sumCents(vintages
    .filter((v) => v.basket === basket && taxYear - v.originYear <= FTC_CARRYFORWARD_YEARS && taxYear > v.originYear)
    .map((v) => clampMinZero(assertCents(v.unusedCents, 'unusedCents'))));
}

function consumeCarryforwards(
  vintages: readonly FtcCarryforwardVintage[],
  usedByBasket: Readonly<Record<FtcBasket, Cents>>,
  taxYear: number,
): readonly FtcCarryforwardVintage[] {
  const remainingUsed: Record<FtcBasket, Cents> = { ...usedByBasket };
  const kept: FtcCarryforwardVintage[] = [];
  const ordered = [...vintages].sort((a, b) => a.originYear - b.originYear);
  for (const vintage of ordered) {
    if (taxYear - vintage.originYear > FTC_CARRYFORWARD_YEARS) continue;
    const available = clampMinZero(vintage.unusedCents);
    const take = Math.min(available, remainingUsed[vintage.basket]);
    remainingUsed[vintage.basket] = remainingUsed[vintage.basket] - take;
    const leftover = available - take;
    if (leftover > 0) kept.push({ ...vintage, unusedCents: leftover });
  }
  return kept;
}

const BASKETS: readonly FtcBasket[] = ['passive', 'general', 'branch', '951A'];

function emptyBasketMap(): Record<FtcBasket, Cents> {
  return { passive: 0, general: 0, branch: 0, '951A': 0 };
}

/** Compute Form 1116 credit, limitation, and 10-year carryforwards. */
export function computeForm1116(input: {
  readonly taxYear: number;
  readonly usTaxCents: Cents;
  readonly worldwideTaxableIncomeCents: Cents;
  readonly lines: readonly Form1116SourceLine[];
  readonly carryforwards: readonly FtcCarryforwardVintage[];
}): Form1116ComputeResult {
  const usTaxCents = clampMinZero(assertCents(input.usTaxCents, 'usTaxCents'));
  const worldwide = clampMinZero(assertCents(input.worldwideTaxableIncomeCents, 'worldwideTaxableIncomeCents'));
  const limitationByBasket = emptyBasketMap();
  const usedCarry = emptyBasketMap();
  let creditAllowedCents = 0;
  let unusedCarryforwardCents = 0;
  const nextCarry: FtcCarryforwardVintage[] = [];

  for (const basket of BASKETS) {
    const foreignTaxable = basketForeignTaxable(input.lines, basket);
    const limitation = limitationForBasket(usTaxCents, foreignTaxable, worldwide);
    limitationByBasket[basket] = limitation;
    const currentTax = basketForeignTax(input.lines, basket);
    const currentCredit = Math.min(currentTax, limitation);
    const leftoverLimit = limitation - currentCredit;
    const carryAvailable = usableCarryforward(input.carryforwards, basket, input.taxYear);
    const carryUsed = Math.min(leftoverLimit, carryAvailable);
    usedCarry[basket] = carryUsed;
    creditAllowedCents += currentCredit + carryUsed;
    const unusedCurrent = currentTax - currentCredit;
    unusedCarryforwardCents += unusedCurrent;
    if (unusedCurrent > 0) nextCarry.push({ originYear: input.taxYear, basket, unusedCents: unusedCurrent });
  }

  const remainingPrior = consumeCarryforwards(input.carryforwards, usedCarry, input.taxYear);
  return {
    limitationByBasket,
    creditAllowedCents: clampMinZero(Math.min(usTaxCents, creditAllowedCents)),
    unusedCarryforwardCents,
    remainingCarryforwards: [...remainingPrior, ...nextCarry],
  };
}
