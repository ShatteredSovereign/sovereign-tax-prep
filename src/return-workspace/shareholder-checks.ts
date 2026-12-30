/** Cross-check shareholder loans, stock and debt basis and book equity independently of the tax accounts. */
import { clampMinZero, formatUsd, sumCents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { BusinessReturnResult, Form7203Result, OwnerShareInput } from '../federal/business-types.ts';
import { incomePerBooks, distributionTotals } from './business-input.ts';
import type { InternalCheck, ReturnWorkspace } from './types.ts';

function review(checkId: string, label: string, detail: string): InternalCheck {
  return { checkId, label, detail, applies: true, passed: false, leftCents: null, rightCents: null, differenceCents: null };
}

function compare(base: InternalCheck, actual: number, expected: number): InternalCheck {
  const difference = sumCents([actual, -expected]);
  return {
    ...base, passed: difference === 0, leftCents: actual, rightCents: expected, differenceCents: difference,
    detail: base.detail + ' Reported ' + formatUsd(actual) + ', expected ' + formatUsd(expected) + ', difference ' + formatUsd(difference) + '.',
  };
}

function unexplainedAdjustment(b: ReturnWorkspace['business']): boolean {
  return Boolean(b.retainedEarningsAdjustmentCents) && !sanitizeText(b.retainedEarningsExplanation ?? '');
}

function retainedEarnings(ws: ReturnWorkspace): InternalCheck {
  const b = ws.business;
  const opening = b.scheduleLBeginning?.retainedEarningsCents;
  const ending = b.scheduleLEnding?.retainedEarningsCents;
  const income = incomePerBooks(b);
  const adjustment = b.retainedEarningsAdjustmentCents ?? 0;
  const id = 'retained-earnings';
  const label = 'Schedule L line 24 retained earnings';
  if (opening === undefined || ending === undefined || income === undefined) {
    return review(id, label, 'Enter beginning and ending retained earnings and net income per books. Verify zero balances.');
  }
  if (unexplainedAdjustment(b)) {
    return review(id, label, 'Explain the direct retained earnings adjustment on the business workpaper.');
  }
  const distributions = distributionTotals(ws).total;
  const expected = sumCents([opening, income, -distributions, adjustment]);
  const detail = 'Beginning ' + formatUsd(opening) + ' plus book income ' + formatUsd(income) +
    ' less distributions ' + formatUsd(distributions) + ' plus direct book adjustments ' + formatUsd(adjustment) + '.';
  return compare(review(id, label, detail), ending, expected);
}

function principalTotal(rows: readonly Form7203Result[], beginning: boolean) {
  return sumCents(rows.map(owner => beginning ? owner.beginningLoanBalanceCents : owner.endingLoanBalanceCents));
}

function loanDifferences(ws: ReturnWorkspace, result: BusinessReturnResult, beginning: boolean): InternalCheck[] {
  const column = beginning ? ws.business.scheduleLBeginning : ws.business.scheduleLEnding;
  if (!column) return [];
  const reported = column.loansFromOwnersCents ?? 0;
  const principal = principalTotal(result.form7203, beginning);
  if (reported === principal) return [];
  const id = beginning ? 'shareholder-loans-beginning' : 'shareholder-loans';
  const label = beginning ? 'Beginning shareholder loans' : 'Ending shareholder loans';
  const detail = 'Compare Schedule L line 19 to principal on K-1 Item I and Form 7203.';
  return [compare(review(id, label, detail), reported, principal)];
}

function expectedPrincipal(owner: OwnerShareInput): number {
  const debt = owner.beginningDebtBasisCents ?? 0;
  const opening = owner.beginningLoanBalanceCents ?? sumCents([debt, owner.debtBasisReductionCarryforwardCents ?? 0]);
  return sumCents([opening, owner.shareholderLoanAdvancesCents ?? 0, -(owner.shareholderLoanRepaymentsCents ?? 0)]);
}

function basisChecks(owner: OwnerShareInput, row: Form7203Result, distributions: number, index: number): InternalCheck[] {
  const detail = row.losses.slice(0, -1);
  const lossStock = sumCents(detail.map(loss => loss.stock));
  const lossDebt = sumCents(detail.map(loss => loss.debt));
  const stock = sumCents([owner.beginningStockBasisCents ?? 0, owner.capitalContributionsCents ?? 0, ...row.increases]);
  const nondividend = distributions - row.dividendDistributionsCents;
  const remaining = clampMinZero(stock - nondividend);
  const reductions = sumCents(row.reductions);
  const endingStock = clampMinZero(sumCents([remaining, -reductions, -lossStock, -row.debtBasisRestorationCents, -row.stockBasisDecreaseCents]));
  const debt = sumCents([owner.beginningDebtBasisCents ?? 0, row.advancesCents, row.debtBasisRestorationCents, -row.nontaxableRepaymentCents]);
  const endingDebt = clampMinZero(debt - clampMinZero(reductions - remaining)) - lossDebt;
  const label = 'Form 7203 · ' + row.ownerName + ' · ';
  const suffix = '-' + String(index);
  return [
    compare(review('principal' + suffix, label + 'line 20', 'Opening principal plus advances less repayments.'),
      row.endingLoanBalanceCents, expectedPrincipal(owner)),
    compare(review('distribution-gain' + suffix, label + 'distribution gain', 'Nondividend distributions above stock basis.'),
      row.excessDistributionGainCents, clampMinZero(nondividend - stock)),
    compare(review('stock-basis' + suffix, label + 'line 15', 'Stock basis after distributions, reductions, debt restoration and Part III losses.'),
      row.endingStockBasisCents, endingStock),
    compare(review('debt-basis' + suffix, label + 'line 31', 'Adjusted debt basis after repayments, excess reductions and Part III losses.'),
      row.endingDebtBasisCents, endingDebt),
  ];
}

function shareholderBasisChecks(ws: ReturnWorkspace, result: BusinessReturnResult): InternalCheck[] {
  const checks: InternalCheck[] = [];
  for (const [index, owner] of ws.business.owners.entries()) {
    const row = result.form7203.find(item => item.ownerName === owner.name && item.ownerTin === owner.tin);
    const k1 = result.k1s[index];
    if (!row || !k1) continue;
    checks.push(...basisChecks(owner, row, k1.distributionsCents, index));
  }
  return checks;
}

/** Compare only the corporation's own book entries and the current shareholders' workpapers. */
export function shareholderChecks(ws: ReturnWorkspace, result: BusinessReturnResult): InternalCheck[] {
  const checks = [retainedEarnings(ws), ...shareholderBasisChecks(ws, result)];
  if (result.form7203.length === result.k1s.length) {
    checks.push(...loanDifferences(ws, result, true), ...loanDifferences(ws, result, false));
  }
  const warnings = ws.businessOpening?.warnings;
  if (warnings?.length) {
    checks.push(review('prior-close', 'Prior close needs review', warnings.join(' ') + ' Correct the prior return and refresh the opening balances.'));
  }
  return checks;
}
