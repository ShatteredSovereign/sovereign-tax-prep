/** Owner dollar input and editing. Preserve the character of suspended losses. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { sumCents } from '../core/money.ts';
import { FIRST_LOSS_LINE, FULL_OWNERSHIP_BPS, TOTAL_LOSS_LINE, type OwnerShareInput } from '../federal/business-types.ts';
import { nonnegative } from '../federal/separate-items.ts';
import { guaranteedTotal } from '../federal/k1-allocation.ts';
import { legacyDistribution, missingBasis, replaceOwners } from './owner-basis.ts';
import type { ReturnWorkspace } from './types.ts';
import { readText } from './edits.ts';

type Field = readonly [id: string, input: string, key: keyof OwnerShareInput, label: string, form?: '1065' | '1120-S'];

export const OWNER_FIELDS = [
  ['stock', 'stockBasis', 'beginningStockBasisCents', 'Beginning stock basis', '1120-S'],
  ['contrib', 'contributions', 'capitalContributionsCents', 'Capital contributions (cash for partners)'],
  ['dist', 'distributions', 'distributionsCents', 'Distributions / draws (cash for partners)'],
  ['out', 'outsideBasis', 'beginningOutsideBasisCents', 'Beginning outside basis', '1065'],
  ['capital', 'openingCapital', 'beginningTaxCapitalCents', 'Beginning tax-basis capital, K-1 Item L (may be negative)', '1065'],
  ['prop-in', 'propertyIn', 'propertyContributionCents', 'Property contributed at adjusted tax basis', '1065'],
  ['prop-out', 'propertyOut', 'propertyDistributionCents', 'Property distributed at partnership adjusted tax basis', '1065'],
  ['capital-plus', 'capitalIncrease', 'capitalIncreaseCents', 'Other increases to tax capital only', '1065'],
  ['capital-minus', 'capitalDecrease', 'capitalDecreaseCents', 'Other decreases to tax capital only', '1065'],
  ['gp', 'guaranteedPayments', 'guaranteedPaymentsCents', 'Guaranteed service payments including medical insurance', '1065'],
  ['capital-gp', 'guaranteedCapital', 'guaranteedCapitalCents', 'Guaranteed payments for capital', '1065'],
  ['medical', 'medicalInsurance', 'partnerMedicalCents', 'Of service payments, medical insurance (K-1 code M)', '1065'],
  ['beg-rec', 'beginningRecourse', 'beginningRecourseLiabilitiesShareCents', 'Beginning recourse share', '1065'],
  ['beg-nr', 'beginningNonrecourse', 'beginningNonrecourseLiabilitiesShareCents', 'Beginning nonrecourse share', '1065'],
  ['beg-qnr', 'beginningQualified', 'beginningQualifiedNonrecourseLiabilitiesShareCents', 'Beginning qualified nonrecourse share', '1065'],
  ['rec', 'recourse', 'recourseLiabilitiesShareCents', 'Ending recourse share', '1065'],
  ['nr', 'nonrecourse', 'nonrecourseLiabilitiesShareCents', 'Ending nonrecourse share', '1065'],
  ['qnr', 'qualifiedNonrecourse', 'qualifiedNonrecourseLiabilitiesShareCents', 'Ending qualified nonrecourse share', '1065'],
  ['loss', 'suspendedLoss', 'priorYearSuspendedLossCents', 'Prior suspended loss', '1065'],
  ['prior-nd', 'priorNondeductible', 'priorNondeductibleCents', 'Prior suspended nondeductible expenses', '1065'],
  ['debt', 'debtBasis', 'beginningDebtBasisCents', 'Beginning debt basis', '1120-S'],
  ['principal', 'loanPrincipal', 'beginningLoanBalanceCents', 'Beginning principal (blank uses debt basis)', '1120-S'],
  ['adv', 'loanAdvances', 'shareholderLoanAdvancesCents', 'Shareholder loan advances', '1120-S'],
  ['rep', 'loanRepayments', 'shareholderLoanRepaymentsCents', 'Shareholder loan principal repayments', '1120-S'],
  ['depletion', 'depletion', 'excessDepletionCents', '3j · Excess depletion adjustment', '1120-S'],
  ['recap', 'recapture', 'creditRecaptureCents', '3l · Credit recapture', '1120-S'],
  ['increase', 'increase', 'stockBasisIncreaseCents', '3m · Other basis increases', '1120-S'],
  ['oil', 'oilGas', 'oilGasDepletionCents', '8b · Allowable oil and gas depletion', '1120-S'],
  ['credit', 'creditReduction', 'businessCreditReductionCents', '8c · Business credit reduction', '1120-S'],
  ['decrease', 'decrease', 'stockBasisDecreaseCents', '13 · Other basis decreases', '1120-S'],
] as const satisfies readonly Field[];

/** Accepted owner form fields, checked as dollar amounts before saving. */
export type OwnerDollarInput = Partial<Record<(typeof OWNER_FIELDS)[number][1] | 'confirmDistribution' |
  'name' | 'tin' | 'ownershipPercent' | 'index' | 'openAccount' | 'serviceDistributions' | 'capitalExplanation' | `carry${number}`, unknown>>;

function ownershipBps(value: unknown): number {
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(String(value))) fail('INVALID_INPUT', 'Enter an ownership percentage with up to two decimals.');
  const bps = Math.round(Number(value) * 100);
  if (bps <= 0 || bps > FULL_OWNERSHIP_BPS) fail('INVALID_INPUT', 'Ownership must be greater than 0% and no more than 100%.');
  return bps;
}

const OPTIONAL_AMOUNTS = new Set([
  'loanPrincipal', 'stockBasis', 'debtBasis', 'outsideBasis', 'openingCapital', 'distributions',
  'beginningRecourse', 'beginningNonrecourse', 'beginningQualified', 'recourse', 'nonrecourse', 'qualifiedNonrecourse',
]);
const OPEN_ACCOUNT_LIMIT_CENTS = 2_500_000;

function ownerAmount(raw: unknown, name: string, label: string, optional: boolean): number | undefined {
  const value = typeof raw === 'string' ? raw.trim() : raw;
  if (optional && (value == null || value === '')) return undefined;
  if (value === '-' || value === '$') fail('INVALID_INPUT', 'Enter a dollar amount for ' + label + '.');
  const amount = parseDollarAmountToCents(raw, label);
  return name === 'openingCapital' ? amount : nonnegative(amount, label);
}

function ownerValues(input: OwnerDollarInput, form: ReturnWorkspace['form']) {
  const values = new Map<string, number | undefined>();
  for (const [, name, key, label, applicable] of OWNER_FIELDS) {
    if (applicable && form !== applicable) continue;
    values.set(key, ownerAmount(input[name], name, label, OPTIONAL_AMOUNTS.has(name)));
  }
  return Object.fromEntries(values);
}

function shareholderDetail(input: OwnerDollarInput) {
  const suspendedLossesByLine = Array.from({ length: TOTAL_LOSS_LINE - FIRST_LOSS_LINE }, (_, index) => {
    const value = input[`carry${FIRST_LOSS_LINE + index}`] ?? (index === 0 ? input['suspendedLoss'] : undefined);
    return nonnegative(parseDollarAmountToCents(value, 'Suspended loss'), 'Suspended loss');
  });
  return { openAccountDebt: input['openAccount'] === true, suspendedLossesByLine, priorYearSuspendedLossCents: sumCents(suspendedLossesByLine) };
}

function partnerDetail(input: OwnerDollarInput, prior: OwnerShareInput | undefined, form: ReturnWorkspace['form']) {
  if (legacyDistribution(prior, form) && (input.confirmDistribution !== true || input.distributions == null)) {
    fail('INVALID_INPUT', 'Review the older distribution entry and confirm your choice before saving this partner.');
  }
  return {
    explicitLiabilityZeros: true as const,
    serviceDistributions: input.serviceDistributions === true,
    capitalExplanation: sanitizeText(readText(input.capitalExplanation)),
  };
}

function validateLoan(owner: OwnerShareInput): void {
  const debt = owner.beginningDebtBasisCents ?? 0;
  const principal = owner.beginningLoanBalanceCents ?? debt;
  if (owner.openAccountDebt && principal > OPEN_ACCOUNT_LIMIT_CENTS) {
    fail('INVALID_INPUT', 'Beginning principal over $25,000 requires formal note treatment. Clear open account debt.');
  }
  if (principal < debt) fail('INVALID_INPUT', 'Beginning debt basis exceeds principal.');
  if (netRepayments(owner) > principal) {
    fail('INVALID_INPUT', 'Repayments exceed loan principal.');
  }
}

function netRepayments(owner: OwnerShareInput): number {
  return (owner.shareholderLoanRepaymentsCents ?? 0) - (owner.shareholderLoanAdvancesCents ?? 0);
}

function ownerIndex(raw: unknown, count: number): number {
  if (raw === undefined) return count;
  const index = Number(raw);
  if (!Number.isSafeInteger(index) || index < 0 || index >= count) fail('INVALID_INPUT', 'Select an existing owner.');
  return index;
}

function validateOpening(owner: OwnerShareInput, form: ReturnWorkspace['form']): OwnerShareInput {
  validateLoan(owner);
  if (form === '1065') guaranteedTotal(owner);
  return { ...owner, basisPending: missingBasis(owner, form) };
}

/** Validate the owner and single debt before writing to this draft. */
export function saveOwner(workspace: ReturnWorkspace, input: OwnerDollarInput): ReturnWorkspace {
  const owners = [...workspace.business.owners];
  const index = ownerIndex(input['index'], owners.length);
  const owner: OwnerShareInput = {
    ...owners[index],
    name: sanitizeText(readText(input['name'])),
    tin: sanitizeText(readText(input['tin'])),
    ownershipBps: ownershipBps(input['ownershipPercent']),
    beginningLoanBalanceCents: undefined,
    debtBasisReductionCarryforwardCents: undefined,
    ...ownerValues(input, workspace.form),
    ...(workspace.form === '1120-S' ? shareholderDetail(input) : partnerDetail(input, owners[index], workspace.form)),
  };
  if (!owner.name.trim()) fail('INVALID_INPUT', 'Enter the owner name.');
  if (owners.some((item, i) => i !== index && item.name === owner.name && item.tin === owner.tin)) {
    fail('INVALID_INPUT', 'This owner is already on the return. Choose the existing owner to edit.');
  }
  owners[index] = validateOpening(owner, workspace.form);
  if (sumCents(owners.map(o => o.ownershipBps)) > FULL_OWNERSHIP_BPS) fail('INVALID_INPUT', 'Ownership exceeds 100%. Edit an owner or reduce this percentage.');
  return { ...workspace, business: { ...replaceOwners(workspace.business, owners), selectedOwner: index } };
}
