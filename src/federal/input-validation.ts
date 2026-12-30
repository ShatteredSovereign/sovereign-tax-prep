/**
 * Fail-closed Form 1040 input validation for compute, MeF, and delivery copies.
 * Rejects negative wages/withholding, invalid identity fields, and unsafe cents.
 */
import { fail } from '../core/errors.ts';
import {
  assertCalendarDate,
  assertFilingStatus,
  assertUsStateCode,
  assertValidSsn,
} from '../core/identity.ts';
import { assertCents, type Cents } from '../core/money.ts';
import type { DependentInput, Form1040Input, TaxpayerIdentity, W2Input } from './types.ts';

function assertNonNegativeCents(value: unknown, field: string): Cents {
  if (typeof value !== 'number') {
    fail('INVALID_INPUT', `${field} must be a non-negative integer number of cents`);
  }
  const cents = assertCents(value, field);
  if (cents < 0) fail('INVALID_INPUT', `${field} must be a non-negative integer number of cents; received ${String(cents)}`);
  return cents;
}

function assertOptionalNonNegativeCents(value: unknown, field: string): void {
  if (value === undefined) return;
  assertNonNegativeCents(value, field);
}

function isBlankIdentityField(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function requireTaxpayerRecord(tp: unknown, prefix: string): TaxpayerIdentity {
  if (tp === undefined || tp === null || typeof tp !== 'object') {
    fail('INVALID_INPUT', `${prefix} is required`);
  }
  return tp as TaxpayerIdentity;
}

function assertCompleteTaxpayerIdentity(rec: TaxpayerIdentity, prefix: string): void {
  assertValidSsn(rec.ssn, `${prefix}.ssn`);
  assertCalendarDate(rec.dob, `${prefix}.dob`);
  assertUsStateCode(rec.state, `${prefix}.state`);
}

function assertDraftTaxpayerIdentity(rec: TaxpayerIdentity, prefix: string): void {
  if (!isBlankIdentityField(rec.ssn)) assertValidSsn(rec.ssn, `${prefix}.ssn`);
  if (!isBlankIdentityField(rec.dob)) assertCalendarDate(rec.dob, `${prefix}.dob`);
  if (!isBlankIdentityField(rec.state)) assertUsStateCode(rec.state, `${prefix}.state`);
}

function assertTaxpayerIdentity(
  tp: unknown,
  prefix: string,
  allowIncompleteIdentity: boolean,
): asserts tp is TaxpayerIdentity {
  const rec = requireTaxpayerRecord(tp, prefix);
  if (allowIncompleteIdentity) assertDraftTaxpayerIdentity(rec, prefix);
  else assertCompleteTaxpayerIdentity(rec, prefix);
}

function assertW2(w2: W2Input, idx: number): void {
  const p = `w2s[${String(idx)}]`;
  assertNonNegativeCents(w2.wagesCents, `${p}.wagesCents`);
  assertNonNegativeCents(w2.federalWithheldCents, `${p}.federalWithheldCents`);
  assertNonNegativeCents(w2.socialSecurityWagesCents, `${p}.socialSecurityWagesCents`);
  assertOptionalNonNegativeCents(w2.socialSecurityTipsCents, `${p}.socialSecurityTipsCents`);
  assertNonNegativeCents(w2.medicareWagesCents, `${p}.medicareWagesCents`);
  assertOptionalNonNegativeCents(w2.medicareWithheldCents, `${p}.medicareWithheldCents`);
  assertOptionalNonNegativeCents(w2.stateWagesCents, `${p}.stateWagesCents`);
  assertOptionalNonNegativeCents(w2.stateWithheldCents, `${p}.stateWithheldCents`);
  if (w2.stateCode !== undefined) assertUsStateCode(w2.stateCode, `${p}.stateCode`);
}

function assertDependent(dep: DependentInput, idx: number): void {
  assertValidSsn(dep.ssn, `dependents[${String(idx)}].ssn`);
}

const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2025 = 2025;
const TAX_YEAR_2026 = 2026;

function assertSupportedTaxYear(taxYear: unknown): void {
  if (taxYear !== TAX_YEAR_2024 && taxYear !== TAX_YEAR_2025 && taxYear !== TAX_YEAR_2026) {
    fail('UNSUPPORTED_TAX_YEAR', `Unsupported federal tax year: ${String(taxYear)}. Supported years: 2024, 2025, 2026.`);
  }
}

function assertForm1040Header(input: unknown): asserts input is Form1040Input {
  if (input === null || typeof input !== 'object') fail('INVALID_INPUT', 'Form 1040 input must be a JSON object');
  const rec = input as Form1040Input;
  assertSupportedTaxYear(rec.taxYear);
  assertFilingStatus(rec.filingStatus);
  const filingMode: unknown = rec.filingMode;
  if (filingMode !== 'diy' && filingMode !== 'cpa') {
    fail('INVALID_INPUT', `filingMode must be "diy" or "cpa"; received ${typeof filingMode === 'string' ? filingMode : typeof filingMode}`);
  }
}

function assertPaymentFields(input: Form1040Input): void {
  assertOptionalNonNegativeCents(input.estimatedTaxPaymentsCents, 'estimatedTaxPaymentsCents');
  assertOptionalNonNegativeCents(input.form4797LongTermGainCents, 'form4797LongTermGainCents');
  assertOptionalNonNegativeCents(input.stateWithheldCents, 'stateWithheldCents');
  assertOptionalNonNegativeCents(input.stateEstimatedPaymentsCents, 'stateEstimatedPaymentsCents');
  assertOptionalNonNegativeCents(input.selfEmployedHealthInsuranceCents, 'selfEmployedHealthInsuranceCents');
  assertOptionalNonNegativeCents(input.selfEmployedRetirementPlanCents, 'selfEmployedRetirementPlanCents');
  assertOptionalNonNegativeCents(input.otherAdjustmentsToIncomeCents, 'otherAdjustmentsToIncomeCents');
  assertOptionalNonNegativeCents(input.foreignEarnedIncomeExclusionCents, 'foreignEarnedIncomeExclusionCents');
  assertOptionalNonNegativeCents(input.section931ExclusionCents, 'section931ExclusionCents');
  assertOptionalNonNegativeCents(input.section933ExclusionCents, 'section933ExclusionCents');
}

function assertOptionalArray(value: unknown, field: string): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) fail('INVALID_INPUT', `${field} must be an array`);
}

/** Options for Form 1040 input validation. */
export interface Form1040ValidationOptions {
  readonly allowIncompleteIdentity?: boolean;
}

/** Validate Form 1040 JSON before any tax computation or MeF generation. */
export function assertForm1040Input(input: Form1040Input, options: Form1040ValidationOptions = {}): void {
  const allowIncompleteIdentity = options.allowIncompleteIdentity === true;
  assertForm1040Header(input);
  assertTaxpayerIdentity(input.taxpayer, 'taxpayer', allowIncompleteIdentity);
  if (input.spouse !== undefined) assertTaxpayerIdentity(input.spouse, 'spouse', allowIncompleteIdentity);
  assertOptionalArray(input.w2s, 'w2s');
  assertOptionalArray(input.dependents, 'dependents');
  for (const [idx, w2] of (input.w2s ?? []).entries()) assertW2(w2, idx);
  for (const [idx, dep] of (input.dependents ?? []).entries()) assertDependent(dep, idx);
  assertPaymentFields(input);
}
