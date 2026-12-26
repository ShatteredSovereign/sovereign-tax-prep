/**
 * Signature Forms (8879 / State), Payment Vouchers (1040-V, 1040-ES, State), & Mailing Slips.
 */
import { fail } from '../core/errors.ts';
import { assertCents, type Cents } from '../core/money.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { StateIndividualResult } from '../states/types.ts';
import type {
  GovernmentMailingSlip,
  PaymentVoucherItem,
  SignatureAndPaymentPacket,
  SignatureAuthorizationItem,
} from './types.ts';

const FEDERAL_ADDRESS_NO_PAY: readonly string[] = [
  'Department of the Treasury',
  'Internal Revenue Service',
  'Austin, TX 73301-0002',
];

const FEDERAL_ADDRESS_WITH_PAY: readonly string[] = [
  'Internal Revenue Service',
  'P.O. Box 1214',
  'Charlotte, NC 28201-1214',
];

const FEDERAL_1040ES_ADDRESS: readonly string[] = [
  'Internal Revenue Service',
  'P.O. Box 1300',
  'Charlotte, NC 28201-1300',
];

const LA_ADDRESS_NO_PAY: readonly string[] = [
  'Louisiana Department of Revenue',
  'P.O. Box 3440',
  'Baton Rouge, LA 70821-3440',
];

const LA_ADDRESS_WITH_PAY: readonly string[] = [
  'Louisiana Department of Revenue',
  'P.O. Box 3550',
  'Baton Rouge, LA 70821-3550',
];

const STATE_EFILE_FORM: ReadonlyMap<string, string> = new Map([
  ['LA', 'LA R-8453'],
  ['CA', 'CA Form 8879'],
  ['NY', 'NY TR-579-IT'],
]);

const STATE_PAY_VOUCHER: ReadonlyMap<string, { form: string; esForm: string; payableTo: string }> = new Map([
  ['LA', { form: 'LA IT-540V', esForm: 'LA IT-540ES', payableTo: 'Louisiana Department of Revenue' }],
]);

/** Return statutory filing due date (YYYY-MM-DD) for the given tax year and form. */
export function getFilingDueDate(taxYear: number, entityForm: '1040' | '1120-S' | '1065' | '1120' = '1040'): string {
  const filingYear = taxYear + 1;
  if (entityForm === '1120-S' || entityForm === '1065') return `${filingYear}-03-15`;
  return `${filingYear}-04-15`;
}

/** Split an annual integer-cent amount across 4 quarters with exact reconciliation (remainder on Q1). */
export function splitQuarterlyCents(annualCents: Cents): readonly [Cents, Cents, Cents, Cents] {
  assertCents(annualCents, 'annualCents');
  if (annualCents <= 0) return [0, 0, 0, 0];
  const base = Math.floor(annualCents / 4);
  const remainder = annualCents - base * 4;
  return [base + remainder, base, base, base];
}

function resolveQuarterlySchedule(
  defaultAnnualCents: Cents,
  overrideQuarters?: readonly Cents[],
): readonly [Cents, Cents, Cents, Cents] {
  if (!overrideQuarters) return splitQuarterlyCents(defaultAnnualCents);
  if (overrideQuarters.length !== 4) {
    fail('INVALID_INPUT', `estimatedTaxQuarterCents must have exactly 4 entries; got ${overrideQuarters.length}`);
  }
  const validated = overrideQuarters.map((v, i) => assertCents(v, `estimatedTaxQuarterCents[${i}]`));
  return [validated[0] ?? 0, validated[1] ?? 0, validated[2] ?? 0, validated[3] ?? 0];
}

function buildQuarterDates(nextTaxYear: number): readonly { quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4'; dueDate: string }[] {
  return [
    { quarter: 'Q1', dueDate: `${nextTaxYear}-04-15` },
    { quarter: 'Q2', dueDate: `${nextTaxYear}-06-15` },
    { quarter: 'Q3', dueDate: `${nextTaxYear}-09-15` },
    { quarter: 'Q4', dueDate: `${nextTaxYear + 1}-01-15` },
  ];
}

function buildSignatureForms(
  federal: Form1040Result,
  deliveryMethod: 'e-file' | 'paper-mail',
  state?: StateIndividualResult,
): readonly SignatureAuthorizationItem[] {
  const requireAuth = deliveryMethod === 'e-file' && federal.filingMode === 'cpa';
  const status = requireAuth ? 'pending-signature' : 'not-required';
  const fedInstructions =
    deliveryMethod === 'e-file'
      ? 'Sign and return Form 8879 before electronic transmission of your Federal Form 1040.'
      : 'Paper-file return: sign and date Form 1040 directly before mailing.';
  const forms: SignatureAuthorizationItem[] = [
    {
      jurisdiction: 'Federal',
      form: 'Form 8879',
      title: 'IRS e-file Signature Authorization',
      required: requireAuth,
      status,
      instructions: fedInstructions,
    },
  ];
  if (state?.hasIndividualIncomeTax) {
    const stateForm = STATE_EFILE_FORM.get(state.stateCode) ?? `${state.stateCode} E-File Auth`;
    forms.push({
      jurisdiction: state.stateCode,
      form: stateForm,
      title: `${state.stateCode} State e-file Signature Authorization`,
      required: requireAuth,
      status,
      instructions: `Sign and return ${stateForm} to authorize electronic filing of ${state.formId}.`,
    });
  }
  return forms;
}

function getStateVoucherMeta(stateCode: string): { form: string; esForm: string; payableTo: string; address: readonly string[] } {
  const known = STATE_PAY_VOUCHER.get(stateCode);
  if (known) {
    return { ...known, address: stateCode === 'LA' ? LA_ADDRESS_WITH_PAY : [`${stateCode} Department of Revenue`] };
  }
  return {
    form: `${stateCode} Payment Voucher`,
    esForm: `${stateCode} Estimated Voucher`,
    payableTo: `${stateCode} Department of Revenue`,
    address: [`${stateCode} Department of Revenue`],
  };
}

function buildBalanceDueVouchers(
  federal: Form1040Result,
  dueDate: string,
  state?: StateIndividualResult,
): readonly PaymentVoucherItem[] {
  const vouchers: PaymentVoucherItem[] = [];
  if (federal.amountOwedCents > 0) {
    vouchers.push({
      jurisdiction: 'Federal',
      form: 'Form 1040-V',
      quarter: null,
      dueDate,
      amountCents: federal.amountOwedCents,
      payableTo: 'United States Treasury',
      mailingAddress: FEDERAL_ADDRESS_WITH_PAY,
      memo: `${federal.taxYear} Form 1040-V Balance Due`,
    });
  }
  if (state && state.hasIndividualIncomeTax && state.amountOwedCents > 0) {
    const meta = getStateVoucherMeta(state.stateCode);
    vouchers.push({
      jurisdiction: state.stateCode,
      form: meta.form,
      quarter: null,
      dueDate,
      amountCents: state.amountOwedCents,
      payableTo: meta.payableTo,
      mailingAddress: meta.address,
      memo: `${federal.taxYear} ${meta.form} Balance Due`,
    });
  }
  return vouchers;
}

function buildFederalEstimatedVouchers(
  federal: Form1040Result,
  nextTaxYear: number,
  overrideQuarters?: readonly Cents[],
): readonly PaymentVoucherItem[] {
  const defaultEst = federal.amountOwedCents > 0 ? federal.amountOwedCents : 0;
  const quarters = resolveQuarterlySchedule(defaultEst, overrideQuarters);
  if (!quarters.some((q) => q > 0)) return [];
  return buildQuarterDates(nextTaxYear).map((d, idx) => ({
    jurisdiction: 'Federal',
    form: 'Form 1040-ES',
    quarter: d.quarter,
    dueDate: d.dueDate,
    amountCents: quarters[idx] ?? 0,
    payableTo: 'United States Treasury',
    mailingAddress: FEDERAL_1040ES_ADDRESS,
    memo: `${nextTaxYear} Form 1040-ES ${d.quarter} Estimated Tax`,
  }));
}

function buildStateEstimatedVouchers(
  state: StateIndividualResult | undefined,
  nextTaxYear: number,
): readonly PaymentVoucherItem[] {
  if (!state || !state.hasIndividualIncomeTax || state.amountOwedCents <= 0) return [];
  const meta = getStateVoucherMeta(state.stateCode);
  const quarters = splitQuarterlyCents(state.amountOwedCents);
  return buildQuarterDates(nextTaxYear).map((d, idx) => ({
    jurisdiction: state.stateCode,
    form: meta.esForm,
    quarter: d.quarter,
    dueDate: d.dueDate,
    amountCents: quarters[idx] ?? 0,
    payableTo: meta.payableTo,
    mailingAddress: meta.address,
    memo: `${nextTaxYear} ${meta.esForm} ${d.quarter} Estimated Tax`,
  }));
}

/** Assemble Form 8879, Form 1040-V (when owed > 0), Q1-Q4 1040-ES, and state vouchers. */
export function buildSignatureAndPaymentPacket(params: {
  readonly federal: Form1040Result;
  readonly state?: StateIndividualResult;
  readonly deliveryMethod: 'e-file' | 'paper-mail';
  readonly estimatedTaxQuarterCents?: readonly Cents[];
}): SignatureAndPaymentPacket {
  const { federal, state, deliveryMethod, estimatedTaxQuarterCents } = params;
  const dueDate = getFilingDueDate(federal.taxYear, '1040');
  const nextTaxYear = federal.taxYear + 1;
  return {
    signatureForms: buildSignatureForms(federal, deliveryMethod, state),
    balanceDueVouchers: buildBalanceDueVouchers(federal, dueDate, state),
    estimatedTaxVouchers: [
      ...buildFederalEstimatedVouchers(federal, nextTaxYear, estimatedTaxQuarterCents),
      ...buildStateEstimatedVouchers(state, nextTaxYear),
    ],
  };
}

/** Build exact IRS and State paper-filing mailing slips (with vs. without payment). */
export function buildGovernmentMailingSlips(
  federal: Form1040Result,
  state?: StateIndividualResult,
): readonly GovernmentMailingSlip[] {
  const dueDate = getFilingDueDate(federal.taxYear, '1040');
  const fedWithPay = federal.amountOwedCents > 0;
  const slips: GovernmentMailingSlip[] = [
    {
      jurisdiction: 'Federal',
      form: 'Form 1040',
      withPayment: fedWithPay,
      recipientName: 'Internal Revenue Service',
      addressLines: fedWithPay ? FEDERAL_ADDRESS_WITH_PAY : FEDERAL_ADDRESS_NO_PAY,
      dueDate,
    },
  ];
  if (state?.hasIndividualIncomeTax) {
    const stateWithPay = state.amountOwedCents > 0;
    const isLa = state.stateCode === 'LA';
    slips.push({
      jurisdiction: state.stateCode,
      form: state.formId,
      withPayment: stateWithPay,
      recipientName: isLa ? 'Louisiana Department of Revenue' : `${state.stateCode} Department of Revenue`,
      addressLines: isLa
        ? (stateWithPay ? LA_ADDRESS_WITH_PAY : LA_ADDRESS_NO_PAY)
        : [`${state.stateCode} Department of Revenue — Paper Filing Center`],
      dueDate,
    });
  }
  return slips;
}
