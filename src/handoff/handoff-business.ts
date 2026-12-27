/**
 * Map a sealed tax-handoff trial balance into Form 1120-S / 1065 / 1120 input,
 * Schedule L balances, and K-1 allocations. Never applies Schedule C SE tax.
 */
import type { Cents } from '../core/money.ts';
import {
  computeForm1065,
  computeForm1120,
  computeForm1120S,
  type BusinessIncomeInput,
  type BusinessReturnResult,
  type OwnerShareInput,
} from '../federal/business.ts';
import type { EntityProfile } from '../profile/entity-profile-types.ts';
import type { TaxYear } from '../tax-packs/registry.ts';
import type { HandoffIdentity } from './handoff-identity.ts';
import type { HandoffReturnForm } from './handoff-route.ts';
import { parseMoneyStringToCents } from './seal.ts';

/** Trial-balance row used by the business mapper. */
export interface BusinessTrialBalanceRow {
  readonly account: string;
  readonly name: string;
  readonly class: string;
  readonly tax: string;
}

/** Schedule L totals derived from asset, liability, and equity trial-balance rows. */
export interface HandoffScheduleL {
  readonly cashCents: Cents;
  readonly totalAssetsCents: Cents;
  readonly totalLiabilitiesCents: Cents;
  readonly totalEquityCents: Cents;
  readonly liabilitiesAndEquityCents: Cents;
}

/** Computed entity return plus the input JSON that `stax 1120-s` can reload. */
export interface HandoffBusinessComputation {
  readonly form: '1120-S' | '1065' | '1120';
  readonly input: BusinessIncomeInput;
  readonly result: BusinessReturnResult;
  readonly scheduleL: HandoffScheduleL;
  readonly scheduleK: {
    readonly ordinaryBusinessIncomeCents: Cents;
    readonly k1Count: number;
  };
  readonly selfEmploymentTaxCents: 0;
}

interface BusinessAccumulator {
  grossReceiptsCents: number;
  returnsAndAllowancesCents: number;
  costOfGoodsSoldCents: number;
  officerCompensationCents: number;
  salariesAndWagesCents: number;
  rentExpenseCents: number;
  depreciationForm4562Cents: number;
  otherDeductionsCents: number;
  cashCents: number;
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  totalEquityCents: number;
}

function emptyAccumulator(): BusinessAccumulator {
  return {
    grossReceiptsCents: 0,
    returnsAndAllowancesCents: 0,
    costOfGoodsSoldCents: 0,
    officerCompensationCents: 0,
    salariesAndWagesCents: 0,
    rentExpenseCents: 0,
    depreciationForm4562Cents: 0,
    otherDeductionsCents: 0,
    cashCents: 0,
    totalAssetsCents: 0,
    totalLiabilitiesCents: 0,
    totalEquityCents: 0,
  };
}

function classifyExpense(name: string, taxCents: Cents, acc: BusinessAccumulator): void {
  if (/officer/i.test(name)) acc.officerCompensationCents += taxCents;
  else if (/wage|salary|payroll/i.test(name)) acc.salariesAndWagesCents += taxCents;
  else if (/\brent\b/i.test(name)) acc.rentExpenseCents += taxCents;
  else if (/depreciation/i.test(name)) acc.depreciationForm4562Cents += taxCents;
  else if (/cost of goods|cogs/i.test(name)) acc.costOfGoodsSoldCents += taxCents;
  else if (/returns|allowances|discounts/i.test(name) && taxCents > 0) acc.returnsAndAllowancesCents += taxCents;
  else acc.otherDeductionsCents += taxCents;
}

function absCents(taxCents: Cents): Cents {
  return taxCents < 0 ? -taxCents : taxCents;
}

function accumulateAssetRow(row: BusinessTrialBalanceRow, taxCents: Cents, acc: BusinessAccumulator): void {
  acc.totalAssetsCents += taxCents;
  if (/cash/i.test(row.name) || row.account.startsWith('10')) acc.cashCents += taxCents;
}

function accumulateBalanceSheet(row: BusinessTrialBalanceRow, taxCents: Cents, acc: BusinessAccumulator): void {
  const cls = row.class.trim().toUpperCase();
  if (cls === 'A') accumulateAssetRow(row, taxCents, acc);
  else if (cls === 'L') acc.totalLiabilitiesCents += absCents(taxCents);
  else if (cls === 'Q' || cls === 'E') acc.totalEquityCents += absCents(taxCents);
}

function accumulateBusinessRow(row: BusinessTrialBalanceRow, acc: BusinessAccumulator): void {
  const taxCents = parseMoneyStringToCents(row.tax, `row.${row.account}.tax`);
  if (row.class === 'R') {
    if (taxCents < 0) acc.grossReceiptsCents += -taxCents;
    else if (taxCents > 0) acc.returnsAndAllowancesCents += taxCents;
    return;
  }
  if (row.class === 'X') {
    classifyExpense(row.name, taxCents, acc);
    return;
  }
  accumulateBalanceSheet(row, taxCents, acc);
}

function ownersFromProfile(profile: EntityProfile | undefined): readonly OwnerShareInput[] | undefined {
  const owners = profile?.owners;
  if (owners === undefined || owners.length === 0) return undefined;
  const mapped = owners.map((owner) => ({
    name: owner.name,
    tin: owner.tin ?? '',
    ownershipBps: Math.round((owner.ownershipPercent ?? 0) * 100),
  }));
  const total = mapped.reduce((sum, owner) => sum + owner.ownershipBps, 0);
  const fullOwnershipBps = 10_000;
  return total === fullOwnershipBps ? mapped : undefined;
}

function optionalPositive(value: number): number | undefined {
  return value > 0 ? value : undefined;
}

function optionalBusinessCents(acc: BusinessAccumulator): Partial<BusinessIncomeInput> {
  const extra: Record<string, number> = {};
  const pairs: ReadonlyArray<readonly [keyof BusinessIncomeInput, number]> = [
    ['returnsAndAllowancesCents', acc.returnsAndAllowancesCents],
    ['costOfGoodsSoldCents', acc.costOfGoodsSoldCents],
    ['officerCompensationCents', acc.officerCompensationCents],
    ['salariesAndWagesCents', acc.salariesAndWagesCents],
    ['rentExpenseCents', acc.rentExpenseCents],
    ['depreciationForm4562Cents', acc.depreciationForm4562Cents],
    ['otherDeductionsCents', acc.otherDeductionsCents],
  ];
  for (const [key, value] of pairs) {
    const kept = optionalPositive(value);
    if (kept !== undefined) extra[key] = kept;
  }
  return extra;
}

function scheduleLFromAcc(acc: BusinessAccumulator): HandoffScheduleL {
  return {
    cashCents: acc.cashCents,
    totalAssetsCents: acc.totalAssetsCents,
    totalLiabilitiesCents: acc.totalLiabilitiesCents,
    totalEquityCents: acc.totalEquityCents,
    liabilitiesAndEquityCents: acc.totalLiabilitiesCents + acc.totalEquityCents,
  };
}

/** Build Form 1120-S / 1065 / 1120 input from trial-balance rows and resolved identity. */
export function buildBusinessInputFromHandoff(
  taxYear: TaxYear,
  identity: HandoffIdentity,
  rows: readonly BusinessTrialBalanceRow[],
  profile: EntityProfile | undefined,
): { readonly input: BusinessIncomeInput; readonly scheduleL: HandoffScheduleL } {
  const acc = emptyAccumulator();
  for (const row of rows) accumulateBusinessRow(row, acc);
  const owners = ownersFromProfile(profile);
  const input: BusinessIncomeInput = {
    taxYear,
    entityName: identity.legalName,
    ein: identity.ein,
    grossReceiptsCents: acc.grossReceiptsCents,
    ...optionalBusinessCents(acc),
    ...(owners !== undefined ? { owners } : {}),
  };
  return { input, scheduleL: scheduleLFromAcc(acc) };
}

function computeBusinessForm(form: '1120-S' | '1065' | '1120', input: BusinessIncomeInput): BusinessReturnResult {
  if (form === '1120-S') return computeForm1120S(input);
  if (form === '1065') return computeForm1065(input);
  return computeForm1120(input);
}

/** Inputs for computing an entity return from a verified tax handoff. */
export interface HandoffBusinessComputeInput {
  readonly form: Exclude<HandoffReturnForm, '1040'>;
  readonly taxYear: TaxYear;
  readonly identity: HandoffIdentity;
  readonly rows: readonly BusinessTrialBalanceRow[];
  readonly profile: EntityProfile | undefined;
}

/** Compute the entity return. Schedule C self-employment tax is always zero. */
export function computeBusinessReturnFromHandoff(request: HandoffBusinessComputeInput): HandoffBusinessComputation {
  const { form, taxYear, identity, rows, profile } = request;
  const built = buildBusinessInputFromHandoff(taxYear, identity, rows, profile);
  const result = computeBusinessForm(form, built.input);
  return {
    form,
    input: built.input,
    result,
    scheduleL: built.scheduleL,
    scheduleK: { ordinaryBusinessIncomeCents: result.ordinaryBusinessIncomeCents, k1Count: result.k1s.length },
    selfEmploymentTaxCents: 0,
  };
}
