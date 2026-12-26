/**
 * Extension draft generator: Form 4868 (individuals), Form 7004 (business entities),
 * and Louisiana R-2868 / automatic extension under LA R.S. 47:103.
 * Produces structured draft payloads only; it does not transmit or file anything.
 * All money is exact integer cents (FM-023).
 */
import { assertCents, type Cents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { fail } from '../core/errors.ts';
import { statutoryDeadline, type DeadlineReturnType } from './calendar.ts';

/** Extension form identifier. */
export type ExtensionForm = '4868' | '7004' | 'R-2868';

/** Input for one extension draft. */
export interface ExtensionDraftInput {
  readonly returnType: DeadlineReturnType;
  readonly taxYear: number;
  readonly clientName: string;
  readonly estimatedTaxLiabilityCents: Cents;
  readonly paymentsToDateCents: Cents;
  /** Also draft the Louisiana extension for a federal individual/fiduciary return. */
  readonly includeLouisiana?: boolean;
  readonly louisianaReturnType?: 'IT-540' | 'IT-540B';
  /** Louisiana estimated liability; defaults to the federal figures when omitted. */
  readonly louisianaEstimatedTaxLiabilityCents?: Cents;
  readonly louisianaPaymentsToDateCents?: Cents;
}

/** One structured extension payload. */
export interface ExtensionPayload {
  readonly schema: 'sovereign.extension-draft.v1';
  readonly form: ExtensionForm;
  readonly jurisdiction: 'federal' | 'louisiana';
  readonly returnType: DeadlineReturnType;
  readonly taxYear: number;
  readonly clientName: string;
  readonly estimatedTaxLiabilityCents: Cents;
  readonly paymentsToDateCents: Cents;
  readonly balanceDueWithExtensionCents: Cents;
  readonly overpaymentCents: Cents;
  readonly originalDueDate: string;
  readonly extendedDueDate: string;
  readonly paymentDueDate: string;
  readonly notices: readonly string[];
  readonly status: 'draft';
}

/** Draft bundle: one or more extension payloads. */
export interface ExtensionDraft {
  readonly drafts: readonly ExtensionPayload[];
}

const PAYMENT_NOTICE =
  'An extension of time to file is NOT an extension of time to pay. Tax owed is due by the original due date; interest and penalties may accrue on unpaid balances.';
const LA_NOTICE =
  'Louisiana grants an automatic six-month extension to file under LA R.S. 47:103; Form R-2868 documents the extension request and payment. The extension does not extend time to pay.';
const DRAFT_NOTICE = 'Draft only: review by the signing preparer is required before filing.';

function nonNegativeCents(value: number, label: string): Cents {
  assertCents(value, label);
  if (value < 0) fail('INVALID_INPUT', `${label} must not be negative`);
  return value;
}

interface PayloadSpec {
  readonly form: ExtensionForm;
  readonly returnType: DeadlineReturnType;
  readonly taxYear: number;
  readonly clientName: string;
  readonly liability: Cents;
  readonly payments: Cents;
}

function payloadFor(spec: PayloadSpec): ExtensionPayload {
  const { form, returnType, clientName, liability, payments } = spec;
  const deadline = statutoryDeadline(returnType, spec.taxYear);
  const balance = Math.max(0, liability - payments);
  const overpayment = Math.max(0, payments - liability);
  assertCents(balance, 'balanceDueWithExtensionCents');
  const notices = form === 'R-2868' ? [PAYMENT_NOTICE, LA_NOTICE, DRAFT_NOTICE] : [PAYMENT_NOTICE, DRAFT_NOTICE];
  return {
    schema: 'sovereign.extension-draft.v1',
    form,
    jurisdiction: deadline.jurisdiction,
    returnType,
    taxYear: spec.taxYear,
    clientName,
    estimatedTaxLiabilityCents: liability,
    paymentsToDateCents: payments,
    balanceDueWithExtensionCents: balance,
    overpaymentCents: overpayment,
    originalDueDate: deadline.originalDueDate,
    extendedDueDate: deadline.extendedDueDate,
    paymentDueDate: deadline.originalDueDate,
    notices,
    status: 'draft',
  };
}

function federalForm(returnType: DeadlineReturnType): ExtensionForm | null {
  if (returnType === '1040') return '4868';
  if (returnType === '1041' || returnType === '1065' || returnType === '1120' || returnType === '1120S') return '7004';
  return null;
}

function louisianaOnly(input: ExtensionDraftInput, clientName: string, liability: Cents, payments: Cents): ExtensionDraft {
  if (input.returnType !== 'IT-540' && input.returnType !== 'IT-540B') {
    fail('INVALID_INPUT', `Unsupported return type: ${input.returnType}`);
  }
  return { drafts: [payloadFor({ form: 'R-2868', returnType: input.returnType, taxYear: input.taxYear, clientName, liability, payments })] };
}

/** Generate structured extension draft payloads for a client return. */
export function generateExtensionDraft(input: ExtensionDraftInput): ExtensionDraft {
  const clientName = sanitizeText(input.clientName);
  if (clientName.length === 0) fail('INVALID_INPUT', 'clientName is required');
  const liability = nonNegativeCents(input.estimatedTaxLiabilityCents, 'estimatedTaxLiabilityCents');
  const payments = nonNegativeCents(input.paymentsToDateCents, 'paymentsToDateCents');
  const federal = federalForm(input.returnType);
  if (federal === null) return louisianaOnly(input, clientName, liability, payments);
  const drafts: ExtensionPayload[] = [payloadFor({ form: federal, returnType: input.returnType, taxYear: input.taxYear, clientName, liability, payments })];
  if (input.includeLouisiana === true) {
    const laType = input.louisianaReturnType ?? 'IT-540';
    const laLiability = nonNegativeCents(input.louisianaEstimatedTaxLiabilityCents ?? liability, 'louisianaEstimatedTaxLiabilityCents');
    const laPayments = nonNegativeCents(input.louisianaPaymentsToDateCents ?? payments, 'louisianaPaymentsToDateCents');
    drafts.push(payloadFor({ form: 'R-2868', returnType: laType, taxYear: input.taxYear, clientName, liability: laLiability, payments: laPayments }));
  }
  return { drafts };
}
