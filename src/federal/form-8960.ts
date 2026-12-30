/** Individual Form 8960. Preserve signed losses until Part III. */
import { applyRateBps, type Cents, clampMinZero, sumCents } from '../core/money.ts';
import { getFederalTaxPack, type FederalTaxPack } from '../tax-packs/registry.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import type { Form1040Input, Form1040Result } from './types.ts';

import { investmentEntries, type InvestmentAdjustments } from './investment-adjustments.ts';

const NIIT_RATE_BPS = 380;

/** Form 8960 Net Investment Income Tax: 3.8% of lesser of NII or MAGI over threshold. */
export function computeNiit(
  magiCents: Cents,
  netInvestmentIncomeCents: Cents,
  filingStatus: FilingStatus,
  pack: FederalTaxPack,
): Cents {
  const excessMagi = clampMinZero(magiCents - pack.niitThreshold[filingStatus]);
  const base = Math.min(clampMinZero(netInvestmentIncomeCents), excessMagi);
  return applyRateBps(base, NIIT_RATE_BPS);
}

/** Exclude ordinary income and losses from active K-1 businesses before further adjustments. */
export function activeBusinessCorrection(input: Form1040Input) {
  return -sumCents((input.scheduleK1s ?? []).filter(k => !k.passiveActivity).map(k => k.ordinaryBusinessIncomeCents));
}

interface InvestmentIncome {
  readonly activeCorrection: number;
  readonly interest: number;
  readonly dividends: number;
  readonly scheduleC: number;
  readonly scheduleE: number;
  readonly scheduleF: number;
  readonly capital: number;
  readonly ordinarySales: number;
  readonly agi: number;
  readonly status: FilingStatus;
  readonly adjustments?: InvestmentAdjustments | undefined;
}

/** Use the final Schedule E amount after passive loss limits and releases. */
export function investmentWorksheet(input: Form1040Input, result: Form1040Result) {
  return investmentTaxLines({
    interest: result.taxableInterestCents, dividends: result.ordinaryDividendsCents,
    scheduleC: result.scheduleCNetProfitCents, scheduleE: result.scheduleENetIncomeCents,
    scheduleF: result.scheduleFNetProfitCents, activeCorrection: activeBusinessCorrection(input),
    capital: result.capitalGainOrLossCents, ordinarySales: input.form4797OrdinaryGainLossCents ?? 0,
    agi: result.agiCents, status: result.filingStatus, adjustments: input.investmentAdjustments,
  }, getFederalTaxPack(result.taxYear));
}

/** Form 8960 instructions, lines 4a and 5a use the income or loss allowed on the return. */
export function investmentTaxLines(source: InvestmentIncome, pack: FederalTaxPack) {
  const a = investmentEntries(source.adjustments === undefined ? {} : source.adjustments);
  // Schedule C and F default to active businesses. Show their signed income on 4a and its exclusion on 4b.
  const businesses = sumCents([source.scheduleC, source.scheduleF]);
  const line4a = sumCents([businesses, source.scheduleE]);
  const correction = sumCents([source.activeCorrection, -businesses, a['4b']]);
  const line4c = sumCents([line4a, correction]);
  const sales = sumCents([source.capital, source.ordinarySales]);
  const gains = sumCents([sales, a['5b'], a['5c']]);
  const total = sumCents([source.interest, source.dividends, a['3'], line4c, gains, a['6'], a['7']]);
  const expenses = sumCents([a['9a'], a['9b'], a['9c']]);
  const deductions = sumCents([expenses, a['10']]);
  const net = clampMinZero(sumCents([total, -deductions]));
  const magi = sumCents([source.agi, a['13']]);
  const threshold = pack.niitThreshold[source.status];
  const excess = clampMinZero(sumCents([magi, -threshold]));
  return {
    '1': source.interest, '2': source.dividends, '3': a['3'],
    '4a': line4a, '4b': correction, '4c': line4c,
    '5a': sales, '5b': a['5b'], '5c': a['5c'], '5d': gains,
    '6': a['6'], '7': a['7'], '8': total,
    '9a': a['9a'], '9b': a['9b'], '9c': a['9c'], '9d': expenses, '10': a['10'],
    '11': deductions, '12': net, '13': magi, '14': threshold, '15': excess, '16': Math.min(net, excess),
    '17': computeNiit(magi, net, source.status, pack),
  };
}
