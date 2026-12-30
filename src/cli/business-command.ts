/**
 * CLI: stax 1120-s / 1065 and stax compute --form 1120-S|1065.
 */
import { fail } from '../core/errors.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import {
  computeForm1065,
  computeForm1120S,
  type BusinessIncomeInput,
  type OwnerShareInput,
  type ScheduleLColumnInput,
  type ScheduleM2Input,
} from '../federal/business.ts';
import { readSafeTextOrNull } from '../storage/fs-atomic.ts';
import { getFederalTaxPack } from '../tax-packs/registry.ts';

function getFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

const FORM_1120S_USAGE = 'Usage: stax 1120-s <input.json> [--json]\nUsage: stax compute --form 1120-S <input.json> [--json]';
const FORM_1065_USAGE = 'Usage: stax 1065 <input.json> [--json]\nUsage: stax compute --form 1065 <input.json> [--json]';

function isJsonPathToken(token: string, previous: string | undefined): boolean {
  if (token.startsWith('-')) return false;
  return previous !== '--form';
}

function findJsonPath(args: readonly string[]): string | undefined {
  for (let i = 1; i < args.length; i += 1) {
    const token = args[i];
    if (token !== undefined && isJsonPathToken(token, args[i - 1])) return token;
  }
  return undefined;
}

function loadBusinessJson(filePath: string, formLabel: string): Record<string, unknown> {
  const raw = readSafeTextOrNull(filePath);
  if (raw === null) fail('INVALID_INPUT', `Input file not found: ${filePath}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    fail('INVALID_INPUT', `Input file is not valid JSON: ${filePath}`);
  }
  assertSafeJsonObject(parsed);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('INVALID_INPUT', `Form ${formLabel} input must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function requireString(obj: Record<string, unknown>, key: string, formLabel: string): string {
  const v = obj[key];
  if (typeof v !== 'string' || v.trim() === '') fail('INVALID_INPUT', `Form ${formLabel} input.${key} must be a non-empty string`);
  return v.trim();
}

function optionalIdentityString(obj: Record<string, unknown>, key: string, formLabel: string): string {
  const v = obj[key];
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') fail('INVALID_INPUT', `Form ${formLabel} input.${key} must be a string`);
  return v.trim();
}

function requireCents(obj: Record<string, unknown>, key: string, formLabel: string): number {
  const v = obj[key];
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    fail('INVALID_INPUT', `Form ${formLabel} input.${key} must be integer cents`);
  }
  return v;
}

function optionalCents(obj: Record<string, unknown>, key: string, formLabel: string): number | undefined {
  if (obj[key] === undefined) return undefined;
  return requireCents(obj, key, formLabel);
}

function optionalBoolean(obj: Record<string, unknown>, key: string, formLabel: string): boolean | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') fail('INVALID_INPUT', `Form ${formLabel} input.${key} must be a boolean`);
  return v;
}

const OWNER_CENTS_KEYS = [
  'guaranteedPaymentsCents',
  'distributionsCents',
  'beginningStockBasisCents',
  'beginningDebtBasisCents',
  'beginningLoanBalanceCents', 'oilGasDepletionCents', 'businessCreditReductionCents', 'stockBasisDecreaseCents',
  'excessDepletionCents', 'creditRecaptureCents', 'stockBasisIncreaseCents',
  'capitalContributionsCents',
  'shareholderLoanAdvancesCents',
  'shareholderLoanRepaymentsCents',
  'priorYearSuspendedLossCents',
  'debtBasisReductionCarryforwardCents',
  'beginningOutsideBasisCents',
  'recourseLiabilitiesShareCents',
  'nonrecourseLiabilitiesShareCents',
  'qualifiedNonrecourseLiabilitiesShareCents',
  'beginningRecourseLiabilitiesShareCents',
  'beginningNonrecourseLiabilitiesShareCents',
  'beginningQualifiedNonrecourseLiabilitiesShareCents',
] as const;

function requireOwnerRecord(item: unknown, i: number, formLabel: string): Record<string, unknown> {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    fail('INVALID_INPUT', `Form ${formLabel} owners[${String(i)}] must be an object`);
  }
  return item as Record<string, unknown>;
}

function requireOwnershipBps(o: Record<string, unknown>, i: number, formLabel: string): number {
  const ownershipBps = o['ownershipBps'];
  if (typeof ownershipBps !== 'number' || !Number.isSafeInteger(ownershipBps)) {
    fail('INVALID_INPUT', `Form ${formLabel} owners[${String(i)}].ownershipBps must be an integer`);
  }
  return ownershipBps;
}

function parseOwner(item: unknown, i: number, formLabel: string): OwnerShareInput {
  const o = requireOwnerRecord(item, i, formLabel);
  const extra: Record<string, number | boolean> = {};
  for (const key of OWNER_CENTS_KEYS) {
    const value = optionalCents(o, key, formLabel);
    if (value !== undefined) extra[key] = value;
  }
  const generalPartner = optionalBoolean(o, 'generalPartner', formLabel);
  if (generalPartner !== undefined) extra['generalPartner'] = generalPartner;
  const openAccount = optionalBoolean(o, 'openAccountDebt', formLabel);
  if (openAccount !== undefined) extra['openAccountDebt'] = openAccount;
  return {
    name: requireString(o, 'name', formLabel),
    tin: optionalIdentityString(o, 'tin', formLabel),
    ownershipBps: requireOwnershipBps(o, i, formLabel),
    ...extra,
  };
}

function parseOwners(raw: unknown, formLabel: string): BusinessIncomeInput['owners'] {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) fail('INVALID_INPUT', `Form ${formLabel} input.owners must be an array`);
  return raw.map((item, i) => parseOwner(item, i, formLabel));
}

const OPTIONAL_CENTS_KEYS = [
  'ordinaryDispositionCents', 'businessOtherIncomeCents',
  'rentalRealEstateCents', 'otherRentalIncomeCents', 'otherRentalExpensesCents', 'royaltiesCents',
  'shortTermGainCents', 'longTermGainCents', 'section1231Cents', 'separateOtherIncomeCents', 'otherTaxExemptCents',
  'section179DeductionCents', 'charitableCashCents', 'charitableNoncashCents', 'investmentInterestCents',
  'section59eCents', 'separateOtherDeductionsCents', 'foreignTaxesCents',
  'returnsAndAllowancesCents',
  'costOfGoodsSoldCents',
  'officerCompensationCents',
  'salariesAndWagesCents',
  'rentExpenseCents',
  'depreciationForm4562Cents',
  'otherDeductionsCents',
  'separatelyStatedInterestCents',
  'separatelyStatedDividendsCents',
  'separatelyStatedTaxExemptInterestCents',
  'distributionsCents',
  'bookIncomeCents',
  'nondeductibleExpensesCents',
  'estimatedPaymentsCents',
] as const;

function optionalCentsFields(obj: Record<string, unknown>, formLabel: string): Partial<BusinessIncomeInput> {
  const extra: Record<string, number> = {};
  for (const key of OPTIONAL_CENTS_KEYS) {
    const value = optionalCents(obj, key, formLabel);
    if (value !== undefined) extra[key] = value;
  }
  return extra;
}

const SCHEDULE_L_KEYS = [
  'badDebtAllowanceCents', 'governmentObligationsCents', 'taxExemptSecuritiesCents', 'mortgageLoansCents',
  'otherInvestmentsCents', 'depletableAssetsCents', 'accumulatedDepletionCents', 'shortTermDebtCents',
  'nonrecourseLoansCents', 'treasuryStockCents',
  'cashCents', 'tradeNotesReceivableCents', 'inventoriesCents', 'otherCurrentAssetsCents',
  'loansToOwnersCents', 'buildingsAndDepreciableAssetsCents', 'accumulatedDepreciationCents',
  'landCents', 'intangibleAssetsCents', 'accumulatedAmortizationCents', 'otherAssetsCents',
  'totalAssetsCents', 'accountsPayableCents', 'otherCurrentLiabilitiesCents', 'loansFromOwnersCents',
  'mortgagesNotesBondsCents', 'otherLiabilitiesCents', 'capitalStockCents', 'partnersCapitalCents',
  'additionalPaidInCapitalCents', 'retainedEarningsCents', 'otherEquityCents', 'totalLiabilitiesCents',
  'totalEquityCents', 'totalLiabilitiesAndEquityCents',
] as const;

function parseScheduleLColumn(raw: unknown, label: string, formLabel: string): ScheduleLColumnInput | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    fail('INVALID_INPUT', `Form ${formLabel} ${label} must be an object`);
  }
  const rec = raw as Record<string, unknown>;
  const extra: Record<string, number> = {};
  for (const key of SCHEDULE_L_KEYS) {
    const value = optionalCents(rec, key, formLabel);
    if (value !== undefined) extra[key] = value;
  }
  return extra;
}

const M2_KEYS = [
  'beginningAaaCents', 'beginningOaaCents', 'beginningPtiCents', 'otherAdditionsCents',
  'otherReductionsCents', 'taxExemptIncomeCents', 'taxExemptExpensesCents',
  'accumulatedEarningsAndProfitsCents',
] as const;

function parseScheduleM2(raw: unknown, formLabel: string): ScheduleM2Input | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    fail('INVALID_INPUT', `Form ${formLabel} scheduleM2 must be an object`);
  }
  const rec = raw as Record<string, unknown>;
  const extra: Record<string, number> = {};
  for (const key of M2_KEYS) {
    const value = optionalCents(rec, key, formLabel);
    if (value !== undefined) extra[key] = value;
  }
  return extra;
}

function unwrapBusinessDocument(obj: Record<string, unknown>, formToken: string): Record<string, unknown> {
  const nested = obj['input'];
  if (nested !== null && typeof nested === 'object' && !Array.isArray(nested) && obj['form'] === formToken) {
    return nested as Record<string, unknown>;
  }
  return obj;
}

function parseBusinessInput(obj: Record<string, unknown>, formLabel: string, formToken: string): BusinessIncomeInput {
  const rec = unwrapBusinessDocument(obj, formToken);
  const taxYear = rec['taxYear'];
  if (typeof taxYear !== 'number' || !Number.isSafeInteger(taxYear)) {
    fail('INVALID_INPUT', `Form ${formLabel} input.taxYear must be an integer`);
  }
  const owners = parseOwners(rec['owners'], formLabel);
  const scheduleLBeginning = parseScheduleLColumn(rec['scheduleLBeginning'], 'scheduleLBeginning', formLabel);
  const scheduleLEnding = parseScheduleLColumn(rec['scheduleLEnding'], 'scheduleLEnding', formLabel);
  const scheduleM2 = parseScheduleM2(rec['scheduleM2'], formLabel);
  return {
    taxYear: getFederalTaxPack(taxYear).meta.taxYear,
    entityName: requireString(rec, 'entityName', formLabel),
    ein: optionalIdentityString(rec, 'ein', formLabel),
    grossReceiptsCents: requireCents(rec, 'grossReceiptsCents', formLabel),
    ...optionalCentsFields(rec, formLabel),
    ...(owners !== undefined ? { owners } : {}),
    ...(scheduleLBeginning !== undefined ? { scheduleLBeginning } : {}),
    ...(scheduleLEnding !== undefined ? { scheduleLEnding } : {}),
    ...(scheduleM2 !== undefined ? { scheduleM2 } : {}),
  };
}

function normalizedFormFlag(args: readonly string[]): string {
  return (getFlagValue(args, '--form') ?? '').replaceAll('-', '').toUpperCase();
}

/** True when compute was invoked for Form 1120-S. */
export function isForm1120SRequest(args: readonly string[]): boolean {
  return normalizedFormFlag(args) === '1120S';
}

/** True when compute was invoked for Form 1065. */
export function isForm1065Request(args: readonly string[]): boolean {
  return normalizedFormFlag(args) === '1065';
}

interface BusinessFormSpec {
  readonly formLabel: string;
  readonly formToken: string;
  readonly usage: string;
  readonly compute: (input: BusinessIncomeInput) => unknown;
}

function executeBusinessForm(args: readonly string[], spec: BusinessFormSpec): string {
  const filePath = findJsonPath(args);
  if (!filePath) fail('INVALID_INPUT', spec.usage);
  const result = spec.compute(parseBusinessInput(loadBusinessJson(filePath, spec.formLabel), spec.formLabel, spec.formToken));
  return JSON.stringify(result, null, 2);
}

/** Execute `stax 1120-s` / `stax compute --form 1120-S` and return JSON. */
export function execute1120SCommand(args: readonly string[]): string {
  return executeBusinessForm(args, {
    formLabel: '1120-S', formToken: '1120-S', usage: FORM_1120S_USAGE, compute: computeForm1120S,
  });
}

/** Execute `stax 1065` / `stax compute --form 1065` and return JSON. */
export function execute1065Command(args: readonly string[]): string {
  return executeBusinessForm(args, {
    formLabel: '1065', formToken: '1065', usage: FORM_1065_USAGE, compute: computeForm1065,
  });
}
