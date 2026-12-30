/** Match the selected shareholder by identity because rows without basis are omitted. */
import { clampMinZero, sumCents } from '../core/money.ts';
import { FIRST_LOSS_LINE, type BusinessReturnResult, type Form7203Result } from '../federal/business-types.ts';
import { FORM_7203_LINES } from '../ui/irs-form-lines-invest.ts';
import type { GovernmentFormBox } from '../workpapers/types.ts';
import { catalogBoxes } from './full-form-box-core.ts';

function stockAmounts(row: Form7203Result): [string, number][] {
  const distribution = row.nontaxableDistributionsCents + row.excessDistributionGainCents;
  const afterDistribution = clampMinZero(row.stockBasisBeforeDistributionsCents - distribution);
  const reductions = sumCents(row.reductions);
  const stockLoss = row.losses.at(-1)?.stock;
  if (stockLoss === undefined) return [];
  return [
    ['1', row.beginningStockBasisCents], ['2', row.capitalContributionsCents],
    ...row.increases.map((value, index): [string, number] => [`3${'abcdefghijklm'[index]}`, value]),
    ['4', row.incomeIncreasesCents], ['5', row.stockBasisBeforeDistributionsCents],
    ['6', distribution], ['7', afterDistribution],
    ...row.reductions.map((value, index): [string, number] => [`8${'abc'[index]}`, value]),
    ['9', reductions], ['10', clampMinZero(afterDistribution - reductions)],
    ['11', stockLoss], ['12', row.debtBasisRestorationCents], ['13', row.stockBasisDecreaseCents],
    ['14', stockLoss + row.debtBasisRestorationCents + row.stockBasisDecreaseCents],
    ['15', row.endingStockBasisCents],
  ];
}

function debtAmounts(row: Form7203Result): [string, number][] {
  const beforeRepayment = row.beginningDebtBasisCents + row.advancesCents + row.debtBasisRestorationCents;
  const beforeExpenses = beforeRepayment - row.nontaxableRepaymentCents;
  const debtLoss = row.losses.at(-1)?.debt;
  if (debtLoss === undefined) return [];
  return [
    ['16', row.beginningLoanBalanceCents], ['17', row.advancesCents],
    ['18', row.beginningLoanBalanceCents + row.advancesCents], ['19', row.repaymentsCents],
    ['20', row.endingLoanBalanceCents], ['21', row.beginningDebtBasisCents], ['22', row.advancesCents],
    ['23', row.debtBasisRestorationCents], ['24', beforeRepayment],
    // Line 25 is a ratio, displayed from lines 24 and 18. Never create a dollar workpaper for it.
    ['26', row.nontaxableRepaymentCents], ['27', beforeExpenses], ['28', row.nondeductibleDebtCents],
    ['29', beforeExpenses - row.nondeductibleDebtCents], ['30', debtLoss], ['31', row.endingDebtBasisCents],
    ['32', row.repaymentsCents], ['33', row.nontaxableRepaymentCents],
    ['34', row.repaymentsCents - row.nontaxableRepaymentCents],
  ];
}

/** Skip only the printed stock lines. Debt still absorbs excess reductions on line 28. */
function skippedStockLines(amounts: Map<string, number>) {
  const emptyStock = amounts.get('7') === 0;
  const expenses = emptyStock ? ['8a', '8b', '8c', '9', '10'] : [];
  const losses = emptyStock || amounts.get('10') === 0 ? ['11', '12', '13', '14'] : [];
  const lines = new Set([...expenses, ...losses]);
  for (const line of lines) amounts.delete(line);
  const reason = emptyStock ? 'Line 7 is zero. Skip lines 8 through 14.' : 'Line 10 is zero. Skip lines 11 through 14.';
  return { lines, reason };
}

/** Match Item I and Form 7203 to the same K-1 even if an earlier owner lacks basis. */
export function shareholderBasisRow(result: BusinessReturnResult, index: number): Form7203Result | undefined {
  const owner = result.k1s[index];
  return result.form7203.find(item => item.ownerName === owner?.ownerName && item.ownerTin === owner.ownerTin);
}

/** Build one shareholder's form, including all five columns for each loss line. */
export function form7203Boxes(result: BusinessReturnResult, index: number): GovernmentFormBox[] {
  const row = shareholderBasisRow(result, index);
  const amounts = new Map<string, number>();
  if (row) {
    for (const [line, amount] of [...stockAmounts(row), ...debtAmounts(row)]) amounts.set(line, amount);
    row.losses.forEach((loss, i) => amounts.set(String(i + FIRST_LOSS_LINE), loss.stock + loss.debt));
  }
  const lines = FORM_7203_LINES.filter(([line]) => line !== '25');
  const skipped = skippedStockLines(amounts);
  return catalogBoxes('f7203', lines, amounts).map(box => {
    if (skipped.lines.has(box.line)) return { ...box, notApplicable: true, irsCitation: skipped.reason };
    const lossColumns = row?.losses[Number(box.line) - FIRST_LOSS_LINE];
    return lossColumns ? { ...box, lossColumns } : box;
  });
}
