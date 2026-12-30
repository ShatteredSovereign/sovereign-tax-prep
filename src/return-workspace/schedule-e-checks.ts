/** Separate arithmetic reconciliation from missing support, including earlier losses with no issuer. */
import { sumCents } from '../core/money.ts';
import { rentalExpenseLines } from '../federal/rental-paper.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { scheduleEActivity, type ScheduleEActivity } from '../workpapers/schedule-e-activity.ts';
import type { InternalCheck } from './types.ts';

function difference(id: string, label: string, amounts: readonly [number, number], detail: string): InternalCheck {
  const [leftCents, rightCents] = amounts;
  const differenceCents = sumCents([leftCents, -rightCents]);
  return { checkId: 'schedule-e-' + id, label, applies: true, passed: differenceCents === 0, detail, leftCents, rightCents, differenceCents };
}

function review(id: string, label: string, detail: string): InternalCheck {
  return { checkId: 'schedule-e-' + id, label, detail, applies: true, passed: false,
    leftCents: null, rightCents: null, differenceCents: null };
}

function rentalChecks(input: Form1040Input, rentals: ScheduleEActivity['rentals']) {
  if (!rentals.length) return [];
  const checks: InternalCheck[] = [];
  const questions = input.scheduleEQuestions;
  if (questions?.required1099 === undefined || (questions.required1099 && questions.filed1099 === undefined)) {
    checks.push(review('1099', 'Schedule E information returns', 'Answer question A and, when required, question B on the property workpaper.'));
  }
  const lines = rentalExpenseLines(input.taxYear);
  rentals.forEach((p, i) => {
    const id = 'property-' + String(i + 1);
    if (!p.complete) checks.push(review(id, 'Review ' + p.fields.name, p.fields.issues.join(' ')));
    const expenses = lines.map(([line]) => p.lines.get(line)).filter(n => n !== undefined);
    if (expenses.length === lines.length) {
      checks.push(difference(id + '-costs', 'Schedule E expenses · ' + p.fields.name,
        [sumCents([...expenses, p.depreciation]), p.expenses], 'Allocated expenses and depreciation compared with line 20.'));
    }
  });
  return checks;
}

/** Compare separately assembled activity amounts to the engine amount posted to Schedule 1. */
export function scheduleEChecks(input: Form1040Input, result: Form1040Result): InternalCheck[] {
  const a = scheduleEActivity(input, result);
  const total = result.scheduleENetIncomeCents;
  const checks = rentalChecks(input, a.rentals);
  if (!a.entered && !total) return checks;
  if (a.unattributed) {
    checks.push(review('prior', 'Schedule E prior loss needs an activity',
      'Form 8582 released an unassigned prior loss. Reconcile the property or K-1 before relying on the section totals.'));
  }
  const identified = sumCents([a.rentalNet, a.businessNet, a.trustNet]);
  checks.push(difference('41', 'Schedule E activities to Schedule 1 line 5', [identified, total],
    'Allowed property, partnership, S corporation and trust amounts compared with the total flowing to Schedule 1. Unassigned releases appear as a difference.'));
  return checks;
}
