/** Owner dollar input and editing. Preserve the character of suspended losses. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { sumCents } from '../core/money.ts';
import { FIRST_LOSS_LINE, FULL_OWNERSHIP_BPS, TOTAL_LOSS_LINE, type OwnerShareInput } from '../federal/business-types.ts';
import { nonnegative } from '../federal/separate-items.ts';
import type { ReturnWorkspace } from './types.ts';
import { readText } from './edits.ts';

type Field = readonly [id: string, input: string, key: keyof OwnerShareInput, label: string, form?: '1065' | '1120-S'];

export const OWNER_FIELDS = [
  ['stock', 'stockBasis', 'beginningStockBasisCents', 'Beginning stock basis', '1120-S'],
  ['contrib', 'contributions', 'capitalContributionsCents', 'Capital contributions'],
  ['dist', 'distributions', 'distributionsCents', 'Distributions / draws'],
  ['out', 'outsideBasis', 'beginningOutsideBasisCents', 'Beginning outside basis', '1065'],
  ['gp', 'guaranteedPayments', 'guaranteedPaymentsCents', 'Guaranteed service payments', '1065'],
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
export type OwnerDollarInput = Partial<Record<(typeof OWNER_FIELDS)[number][1] |
  'name' | 'tin' | 'ownershipPercent' | 'index' | 'openAccount' | `carry${number}`, unknown>>;

function ownershipBps(value: unknown): number {
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(String(value))) fail('INVALID_INPUT', 'Enter an ownership percentage with up to two decimals.');
  const bps = Math.round(Number(value) * 100);
  if (bps <= 0 || bps > FULL_OWNERSHIP_BPS) fail('INVALID_INPUT', 'Ownership must be greater than 0% and no more than 100%.');
  return bps;
}

function ownerValues(input: OwnerDollarInput, form: ReturnWorkspace['form']) {
  const values = new Map<string, number>();
  for (const [, name, key, label, applicable] of OWNER_FIELDS) {
    if (applicable && form !== applicable) continue;
    if (name === 'loanPrincipal' && (input[name] === undefined || input[name] === '')) continue;
    values.set(key, nonnegative(parseDollarAmountToCents(input[name], label), label));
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

function validateLoan(owner: OwnerShareInput): void {
  const debt = owner.beginningDebtBasisCents ?? 0;
  const principal = owner.beginningLoanBalanceCents ?? debt;
  if (principal < debt) fail('INVALID_INPUT', 'Beginning debt basis exceeds principal.');
  if ((owner.shareholderLoanRepaymentsCents ?? 0) > principal + (owner.shareholderLoanAdvancesCents ?? 0)) {
    fail('INVALID_INPUT', 'Repayments exceed loan principal.');
  }
}

function ownerIndex(raw: unknown, count: number): number {
  if (raw === undefined) return count;
  const index = Number(raw);
  if (!Number.isSafeInteger(index) || index < 0 || index >= count) fail('INVALID_INPUT', 'Select an existing owner.');
  return index;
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
    ...(workspace.form === '1120-S' ? shareholderDetail(input) : {}),
  };
  if (!owner.name.trim()) fail('INVALID_INPUT', 'Enter the owner name.');
  if (owners.some((item, i) => i !== index && item.name === owner.name && item.tin === owner.tin)) {
    fail('INVALID_INPUT', 'This owner is already on the return. Choose the existing owner to edit.');
  }
  validateLoan(owner);
  owners[index] = owner;
  if (sumCents(owners.map(o => o.ownershipBps)) > FULL_OWNERSHIP_BPS) fail('INVALID_INPUT', 'Ownership exceeds 100%. Edit an owner or reduce this percentage.');
  return { ...workspace, business: { ...workspace.business, owners, selectedOwner: index } };
}
