/**
 * Form 1125-E and the Form 1120-S line 7 deduction. Use the filing year's 1120-S instructions
 * for the Form 8825 references. https://www.irs.gov/instructions/i1120s and /instructions/i1125e
 */
import { fail } from '../core/errors.ts';
import { clampMinZero, formatUsd, sumCents } from '../core/money.ts';
import { FULL_OWNERSHIP_BPS, type BusinessIncomeInput } from '../federal/business-types.ts';
import { FORM_1125E_LINES } from '../ui/irs-form-lines.ts';
import { catalogBoxes, type GovernmentFormBox } from './full-form-box-core.ts';
import { RENTAL_RECEIPT_LINES, type OfficerRow, type OfficerWorksheet } from './officer-types.ts';
import type { BusinessReturnPapers, InternalCheck, InternalTieOut, ReturnWorkspace } from './types.ts';

const RECEIPTS_THRESHOLD_CENTS = 50_000_000;
function officerTotal(rows: readonly OfficerRow[]) {
  const amounts = rows.map(row => row.compensationCents).filter(amount => amount !== undefined);
  return amounts.length && amounts.length === rows.length ? sumCents(amounts) : undefined;
}

/** Only an entered amount, including an explicit zero, supports line 3. */
export function officerAmounts(sheet?: OfficerWorksheet) {
  const total = officerTotal(sheet?.rows ?? []);
  const elsewhere = sheet?.elsewhereCents;
  const deduction = total !== undefined && elsewhere !== undefined ? total - elsewhere : undefined;
  if (deduction !== undefined && deduction < 0) {
    fail('INVALID_INPUT', 'Compensation deducted elsewhere exceeds total officer compensation.');
  }
  return { total, elsewhere, deduction };
}

function manualAmount(p: BusinessReturnPapers) {
  return p.officerCompensationEntered || p.officerCompensationCents !== 0;
}

/** Preserve the preparer's own line 7 when present. An unfinished calculation cannot replace it. */
export function officerDeduction(ws: ReturnWorkspace): number {
  const p = ws.business;
  if (ws.form !== '1120-S' || manualAmount(p)) return p.officerCompensationCents;
  if (!p.officers?.rows.length && !p.officers?.elsewhereCents) return p.officerCompensationCents;
  const { deduction } = officerAmounts(p.officers);
  if (deduction === undefined) {
    fail('INVALID_INPUT', 'Complete each officer amount and Form 1125-E line 3, or enter the known line 7 amount on Business amounts.');
  }
  return deduction;
}

/** Official aggregate amounts. No invented dollar boxes for names, identifiers or unsupported lines. */
export function officerBoxes(p: BusinessReturnPapers): GovernmentFormBox[] {
  const { total, elsewhere, deduction } = officerAmounts(p.officers);
  const map = new Map<string, number>();
  if (total !== undefined) map.set('2', total);
  if (elsewhere !== undefined) map.set('3', elsewhere);
  if (deduction !== undefined) map.set('4', deduction);
  return catalogBoxes('f1125e', FORM_1125E_LINES, map);
}

function receipts(input: BusinessIncomeInput, rentals: number) {
  const page = sumCents([input.grossReceiptsCents, input.ordinaryDispositionCents ?? 0, input.businessOtherIncomeCents ?? 0]);
  const items = [
    input.otherRentalIncomeCents, input.separatelyStatedInterestCents, input.separatelyStatedDividendsCents,
    input.royaltiesCents, input.shortTermGainCents, input.longTermGainCents, input.section1231Cents, input.separateOtherIncomeCents,
  ];
  const schedule = sumCents(items.map(item => clampMinZero(item ?? 0)));
  const total = sumCents([page, schedule, rentals]);
  return { total, page, schedule };
}

function missingEvidence(row: OfficerRow): boolean {
  return !row.lastFour || row.timeBps === undefined || row.commonBps === undefined || row.preferredBps === undefined;
}

function allocationReview(sheet: OfficerWorksheet): string[] {
  const issues: string[] = [];
  const common = sumCents(sheet.rows.map(row => row.commonBps ?? 0));
  const preferred = sumCents(sheet.rows.map(row => row.preferredBps ?? 0));
  if (common > FULL_OWNERSHIP_BPS || preferred > FULL_OWNERSHIP_BPS) issues.push('Officer ownership exceeds 100%. Check the allocations.');
  if (preferred > 0) issues.push('Review preferred stock for S corporation eligibility.');
  if (sheet.elsewhereCents && !sheet.allocation) issues.push('Identify where the line 3 compensation is deducted.');
  return issues;
}

function evidenceIssues(sheet?: OfficerWorksheet): string[] {
  if (!sheet?.rows.length) return ['Verify officer compensation and list all officers on the officer workpaper.'];
  const issues = allocationReview(sheet);
  if (sheet.rows.some(missingEvidence)) issues.push('Supply the final four SSN digits and all percentages for each officer.');
  if (!sheet.reviewed) issues.push('Review the complete officer list and payroll support.');
  return issues;
}

function thresholdReview(p: BusinessReturnPapers, input: BusinessIncomeInput) {
  const rentals = p.officers?.rentalReceiptsCents;
  const amounts = receipts(input, rentals ?? 0);
  const meets = amounts.total >= RECEIPTS_THRESHOLD_CENTS;
  const missing = !!p.rentalRealEstateCents && rentals === undefined;
  const { year, prior, current } = RENTAL_RECEIPT_LINES;
  const lines = input.taxYear < year ? prior : current;
  const detail = 'Page 1 ' + formatUsd(amounts.page) + ', Schedule K ' + formatUsd(amounts.schedule) +
    ', Form 8825 ' + (rentals === undefined ? 'not entered' : formatUsd(rentals)) + '. Receipts entered ' + formatUsd(amounts.total) + '.';
  const issues = missing ? ['Verify Form 8825 income and net gains on lines ' + lines + '.'] : [];
  const status = meets ? 'The $500,000 threshold is met.' : 'Entered receipts are below $500,000.';
  return { meets, detail: detail + ' ' + status, issues };
}

function pending(detail: string, applies: boolean): InternalCheck {
  return {
    checkId: 'officer-compensation', label: 'Form 1125-E and Form 1120-S line 7', applies,
    passed: applies ? false : null, detail, differenceCents: null, leftCents: null, rightCents: null,
  };
}

function reconcile(p: BusinessReturnPapers, line7: number, deduction: number, threshold: ReturnType<typeof thresholdReview>) {
  const { detail, issues } = threshold;
  const difference = line7 - deduction;
  if (difference !== 0) issues.push('Review the manual line 7 amount. Clear it to use Form 1125-E line 4.');
  const source = manualAmount(p) ? 'Entered' : 'Calculated';
  const tie = source + ' line 7 ' + formatUsd(line7) + ', line 4 ' + formatUsd(deduction) + ', difference ' + formatUsd(difference) + '.';
  return {
    ...pending([detail, tie, ...issues].join(' '), true), passed: !issues.length,
    leftCents: line7, rightCents: deduction, differenceCents: difference,
  };
}

/** Keep the filing threshold, completeness review and arithmetic difference visible together. */
export function officerCheck(p: BusinessReturnPapers, input: BusinessIncomeInput): InternalCheck {
  const threshold = thresholdReview(p, input);
  const { detail, issues } = threshold;
  const sheet = p.officers;
  const { deduction } = officerAmounts(sheet);
  const line7 = input.officerCompensationCents;
  const hasData = sheet && (sheet.rows.length || sheet.elsewhereCents);
  if (threshold.meets || hasData) issues.push(...evidenceIssues(sheet));
  if (deduction !== undefined && line7 !== undefined) return reconcile(p, line7, deduction, threshold);
  if (hasData) issues.push('Complete all officer amounts and line 3, including a confirmed zero.');
  return pending([detail, ...issues].join(' '), issues.length > 0);
}

const CURRENT_REVIEW = 'Confirm officer compensation on Form 1125-E or enter the documented amount on Form 1120-S line 7. Derived amounts are provisional.';
const PRIOR_REVIEW = 'Review prior-year officer compensation and refresh the opening balances. Shareholder amounts remain provisional.';

function basisLine(box: GovernmentFormBox, prior: boolean): boolean {
  if (box.formId === 'f7203') {
    if (['2', '16', '17', '18', '19', '20', '22'].includes(box.line)) return false;
    return prior || !['1', '21'].includes(box.line);
  }
  if (box.formId === 'f1120sM2') return prior || !box.line.startsWith('1');
  if (box.formId === 'f1120sK') return ['16d', '17c'].includes(box.line);
  return box.formId === 'f1120sK1' && box.line === '16D';
}

function affectedByPay(box: GovernmentFormBox, missing: boolean): boolean {
  if (box.formId === 'f1120s') return ['21', '22'].includes(box.line) || (missing && box.line === '7');
  if (box.formId === 'f1120sK') return ['1', '18'].includes(box.line);
  if (box.formId === 'f1120sK1') return box.line === '1';
  return box.formId === 'f1125e' && box.line === '4';
}

interface PayReview {
  readonly current: boolean;
  readonly prior: boolean;
  readonly manual: boolean;
  readonly missing: boolean;
}

function officerBox(box: GovernmentFormBox, review: PayReview): GovernmentFormBox {
  if (box.unsupported) return box;
  if (review.missing && box.boxId === 'f1120s:7') {
    return { ...box, unsupported: true, pending: 'Pay needed', provisionalReason: CURRENT_REVIEW };
  }
  if (review.current && affectedByPay(box, !review.manual)) {
    return { ...box, estimate: true, provisionalReason: CURRENT_REVIEW };
  }
  if (!basisLine(box, review.prior)) return box;
  return { ...box, estimate: true, provisionalReason: review.prior ? PRIOR_REVIEW : CURRENT_REVIEW };
}

/** A draft may have enough evidence to calculate line 7 but still need payroll or allocation review. */
export function reviewOfficerBoxes(ws: ReturnWorkspace, input: BusinessIncomeInput, boxes: GovernmentFormBox[]) {
  const current = officerCheck(ws.business, input).passed === false;
  const prior = ws.businessOpening?.pendingOfficerBasis === true;
  if (!current && !prior) return boxes;
  const manual = manualAmount(ws.business);
  const missing = current && !manual && officerAmounts(ws.business.officers).deduction === undefined;
  const review = { current, prior, manual, missing };
  return boxes.map(box => officerBox(box, review));
}

function provisionalCheck(item: InternalCheck, current: boolean): InternalCheck {
  if (!item.passed) return item;
  const depends = /^(m2-aaa|distribution-gain-|stock-basis-|debt-basis-)/.test(item.checkId);
  if (!depends && !(current && item.checkId === 'm1-books')) return item;
  return { ...item, passed: false, differenceCents: null, detail: current ? CURRENT_REVIEW : PRIOR_REVIEW };
}

/** Carry the same review into the packet, leaving independent book and principal checks intact. */
export function reviewOfficerPacket(ws: ReturnWorkspace, packet: InternalTieOut): InternalTieOut {
  if (ws.form !== '1120-S') return packet;
  const current = packet.checks.some(item => item.checkId === 'officer-compensation' && item.passed === false);
  if (!current && !ws.businessOpening?.pendingOfficerBasis) return packet;
  const rows = packet.rows.map(row => provisionalRow(row, current));
  return { ...packet, rows, checks: packet.checks.map(item => provisionalCheck(item, current)) };
}

function provisionalRow(row: InternalTieOut['rows'][number], current: boolean) {
  const affected = row.section === 'Form 7203' || (current && row.section === 'Form 1120-S' && row.line === '22');
  return affected ? { ...row, label: row.label + ' · provisional' } : row;
}
