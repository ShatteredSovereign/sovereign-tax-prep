/** W-2 evidence for the regular Schedule SE method and draft Form 1040 payments. */
import { sumCents, type Cents } from '../core/money.ts';
import type { MedicareWages } from './form-8959.ts';
import type { FilingStatus } from '../tax-packs/types.ts';

/** Calculations use known withholding only. A missing Box 3 uses Box 1 provisionally. */
export interface W2Input extends MedicareWages {
  readonly employerName: string;
  readonly employerEin: string;
  readonly wagesCents: Cents;
  readonly federalWithheldCents: Cents;
  readonly federalWithholdingMissing?: true;
  readonly socialSecurityWagesCents: Cents;
  readonly socialSecurityWagesFromBox1?: true;
  readonly socialSecurityTipsCents?: Cents;
  readonly stateCode?: string;
  readonly stateWagesCents?: Cents;
  readonly stateWithheldCents?: Cents;
}

function socialSecurityNote(rows: readonly W2Input[], status: FilingStatus) {
  const notes: string[] = [];
  if (rows.some(w => w.socialSecurityWagesFromBox1)) {
    notes.push('Enter W-2 Box 3. Schedule SE uses Box 1 provisionally, including any reported tips.');
  }
  if (status === 'mfj' && rows.length) {
    notes.push('Review Schedule SE by spouse. The estimate combines wages and self-employment income for one person.');
  }
  return notes.join(' ');
}

/** W-2 Box 1 includes reported tips. Add Box 7 separately only to a documented Box 3. */
export function coveredWages(row: W2Input): Cents {
  if (row.socialSecurityWagesFromBox1) return row.wagesCents;
  return sumCents([row.socialSecurityWagesCents, row.socialSecurityTipsCents ?? 0]);
}

/** Separate unconfirmed amounts from reported zero, including with multiple employers. */
export function wageReview(rows: readonly W2Input[], wageBaseCents: Cents, status: FilingStatus) {
  const reported = rows.filter(w => !w.federalWithholdingMissing);
  const box2Note = reported.length === rows.length ? '' :
    'Enter Box 2 for every W-2. Form 1040 lines 25a and 25d, total payments, refund and amount due are provisional. Only confirmed withholding is included.';
  return {
    box2Note, pendingBox2: box2Note && !reported.length ? 'Need Box 2' : '',
    reportedBox2Cents: sumCents(reported.map(w => w.federalWithheldCents)),
    wageBaseCents, socialSecurityNote: socialSecurityNote(rows, status),
    wagesAndTipsCents: sumCents(rows.map(coveredWages)),
  };
}

/** Form 1040 line 25d can retain an entered subtotal while withholding evidence is pending. */
export function withholdingReview(review: ReturnType<typeof wageReview>, amount: Cents, missingMedicare: boolean) {
  const incomplete = Boolean(review.box2Note) || missingMedicare;
  const pendingTotal = amount === 0 ? review.pendingBox2 : '';
  return { ...review, incomplete, pendingTotal };
}
