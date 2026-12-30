/**
 * Schedule A for ordinary personal deductions. IRS Schedule A lines 1–7 and
 * the line 5e worksheet. TY2026 draft lines 15 and 18 apply after category limits.
 */
import { fail } from '../core/errors.ts';
import { applyRateBps, assertCents, clampMinZero, dollars, sumCents, type Cents } from '../core/money.ts';
import type { FederalTaxPack, FilingStatus } from '../tax-packs/types.ts';

const MEDICAL_FLOOR_BPS = 750;
const SALT_REDUCTION_BPS = 3_000;
const SALT_FLOOR = dollars(10_000);
const LIMIT_YEAR = 2026;
const CHARITY_FLOOR_BPS = 50;
const ITEMIZED_LIMIT_BPS = 540;

/** Legacy aggregate amounts do not identify their component lines. Do not mix with details. */
export interface ScheduleAInput {
  readonly medicalExpensesCents?: Cents;
  readonly stateAndLocalTaxesCents?: Cents;
  readonly incomeOrSalesTaxCents?: Cents;
  readonly realEstateTaxCents?: Cents;
  readonly personalPropertyTaxCents?: Cents;
  readonly mortgageInterestCents?: Cents;
  readonly deductible1098InterestCents?: Cents;
  /** Already limited to eligible amounts before any 2026 AGI floor. */
  readonly charitableContributionsCents?: Cents;
  readonly eligibleCashGiftsCents?: Cents;
}

/** Single source for Schedule A, deduction selection, AMT addback and supporting detail. */
export interface ScheduleADetails {
  readonly medicalFloorCents: Cents;
  readonly medicalDeductionCents: Cents;
  readonly saltMagiCents: Cents;
  readonly saltCapCents: Cents;
  readonly taxesPaidCents: Cents;
  readonly taxesDeductedCents: Cents;
  readonly interestCents: Cents;
  readonly charitableDeductionCents: Cents;
  readonly charitableFloorCents: Cents;
  readonly beforeLimitCents: Cents;
  readonly limitationCents: Cents;
  readonly totalCents: Cents;
}

interface Context {
  readonly agiCents: Cents;
  readonly magiCents: Cents;
  readonly status: FilingStatus;
  readonly pack: FederalTaxPack;
  /** Null only for the pre-limit qualified business income computation. */
  readonly line13Cents: Cents | null;
}

const INPUT_KEYS = new Set<keyof ScheduleAInput>([
  'medicalExpensesCents', 'stateAndLocalTaxesCents', 'incomeOrSalesTaxCents', 'realEstateTaxCents',
  'personalPropertyTaxCents', 'mortgageInterestCents', 'deductible1098InterestCents',
  'charitableContributionsCents', 'eligibleCashGiftsCents',
]);

/** Ignore empty workpapers but never silently turn unsupported fields into a zero total. */
export function enteredDeductions(input: ScheduleAInput | undefined): ScheduleAInput | undefined {
  if (input === undefined) return undefined;
  const raw: unknown = input;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) fail('INVALID_INPUT', 'Expected Schedule A expense fields.');
  const keys = Object.keys(input) as (keyof ScheduleAInput)[];
  if (keys.some(key => !INPUT_KEYS.has(key))) fail('INVALID_INPUT', 'Review unsupported Schedule A expenses separately.');
  return keys.some(key => input[key] !== undefined) ? input : undefined;
}

function categoryTotal(total: Cents | undefined, components: readonly (Cents | undefined)[], label: string): Cents {
  const details = components.filter((value): value is number => value !== undefined);
  if (total !== undefined && details.length) fail('INVALID_INPUT', 'Enter either the total or individual amounts for ' + label + '.');
  return total ?? sumCents(details);
}

/** Line 3 uses positive adjusted gross income, independently of the SALT addbacks. */
export function medicalFloor(agiCents: Cents): Cents {
  return applyRateBps(clampMinZero(agiCents), MEDICAL_FLOOR_BPS);
}

function saltCap({ pack, status, magiCents }: Context): Cents {
  const separate = status === 'mfs';
  const cap = separate ? pack.saltCapMfsCents : pack.saltCapDefaultCents;
  const start = pack.saltPhaseDownStartCents;
  if (start === null) return cap;
  const excess = magiCents - (separate ? start / 2 : start);
  if (excess <= 0) return cap;
  // The IRS worksheet halves the result for separate filers AFTER applying the 30% reduction.
  const full = Math.max(SALT_FLOOR, pack.saltCapDefaultCents - applyRateBps(excess, SALT_REDUCTION_BPS));
  return separate ? Math.round(full / 2) : full;
}

function itemizedLimit(beforeLimit: Cents, context: Context): Cents {
  const { pack, status, agiCents, line13Cents } = context;
  if (line13Cents === null || pack.meta.taxYear < LIMIT_YEAR) return 0;
  const threshold = pack.ordinaryBrackets[status].at(-2)?.upToCents;
  if (threshold == null) fail('INVALID_INPUT', 'Missing top bracket threshold for Schedule A.');
  const excess = clampMinZero(agiCents - line13Cents - threshold);
  return applyRateBps(Math.min(beforeLimit, excess), ITEMIZED_LIMIT_BPS);
}

/** Compute supported amounts in worksheet order. Omitted categories contribute nothing to this estimate. */
export function computeScheduleA(input: ScheduleAInput, context: Context): ScheduleADetails {
  for (const key of Object.keys(input) as (keyof ScheduleAInput)[]) {
    const value = input[key];
    if (value !== undefined && assertCents(value, 'Schedule A') < 0) fail('INVALID_INPUT', 'Schedule A expenses cannot be negative.');
  }
  const { agiCents, magiCents, pack } = context;
  const medicalFloorCents = medicalFloor(agiCents);
  const medicalDeductionCents = clampMinZero((input.medicalExpensesCents ?? 0) - medicalFloorCents);
  const taxesPaidCents = categoryTotal(input.stateAndLocalTaxesCents,
    [input.incomeOrSalesTaxCents, input.realEstateTaxCents, input.personalPropertyTaxCents], 'state and local taxes');
  const saltCapCents = saltCap(context);
  const taxesDeductedCents = Math.min(taxesPaidCents, saltCapCents);
  const interestCents = categoryTotal(input.mortgageInterestCents, [input.deductible1098InterestCents], 'mortgage interest');
  const gifts = categoryTotal(input.charitableContributionsCents, [input.eligibleCashGiftsCents], 'charitable gifts');
  const charitableFloorCents = pack.meta.taxYear >= LIMIT_YEAR ? applyRateBps(clampMinZero(agiCents), CHARITY_FLOOR_BPS) : 0;
  const charitableDeductionCents = clampMinZero(gifts - charitableFloorCents);
  const beforeLimitCents = sumCents([medicalDeductionCents, taxesDeductedCents, interestCents, charitableDeductionCents]);
  const limitationCents = itemizedLimit(beforeLimitCents, context);
  return {
    medicalFloorCents, medicalDeductionCents, saltMagiCents: magiCents, saltCapCents, taxesPaidCents,
    taxesDeductedCents, interestCents, charitableDeductionCents, charitableFloorCents,
    beforeLimitCents, limitationCents, totalCents: beforeLimitCents - limitationCents,
  };
}
