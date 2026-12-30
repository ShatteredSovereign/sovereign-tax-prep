/**
 * Shared statutory federal tax pack builder (eliminates duplicated bracket/constant scaffolding).
 */
import { dollars, type RateBracket } from '../core/money.ts';
import type { BenefitsAndRetirementLimits, EitcTier, FederalTaxPack, FormPackMeta, SaversCreditTier } from './types.ts';

const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2025 = 2025;
const TAX_YEAR_2026 = 2026;
const ORDINARY_RATES = [1000, 1200, 2200, 2400, 3200, 3500, 3700] as const;
const LTCG_RATES = [0, 1500, 2000] as const;
const NIIT_SINGLE = 200_000;
const NIIT_MFJ = 250_000;
const NIIT_MFS = 125_000;
// Schedule A line 5e. The 2026 figures are from IRS Publication 505.
const SALT_CAP = { 2024: 10_000, 2025: 40_000, 2026: 40_400 } as const;
const SALT_PHASE_DOWN = { 2024: null, 2025: 500_000, 2026: 505_000 } as const;
const CAP_LOSS_DEFAULT = 3_000;
const CAP_LOSS_MFS = 1_500;
const QBI_RANGE_SINGLE = 50_000;
const QBI_RANGE_MFJ = 100_000;
const CTC_PER_CHILD = 2_000;
const HEALTH_FSA_2024 = 3_200;
const HEALTH_FSA_CARRYOVER_2024 = 640;
const DEPENDENT_CARE_FSA_2024 = 5_000;
const DEPENDENT_CARE_FSA_MFS_2024 = 2_500;
const BENEFITS_2024: BenefitsAndRetirementLimits = {
  electiveDeferral401k403b457Cents: dollars(23_000),
  catchUpAge50PlusCents: dollars(7_500),
  superCatchUpAge60To63Cents: dollars(7_500),
  hsaSelfOnlyCents: dollars(4_150),
  hsaFamilyCents: dollars(8_300),
  hsaCatchUpAge55PlusCents: dollars(1_000),
  healthFsaCents: dollars(HEALTH_FSA_2024),
  healthFsaCarryoverCents: dollars(HEALTH_FSA_CARRYOVER_2024),
  dependentCareFsaCents: dollars(DEPENDENT_CARE_FSA_2024),
  dependentCareFsaMfsCents: dollars(DEPENDENT_CARE_FSA_MFS_2024),
};
const CTC_OTHER_DEP = 500;
const ACTC_MAX_CHILD = 1_700;
const ACTC_EARNED_FLOOR = 2_500;
const CTC_PHASEOUT_MFJ = 400_000;
const CORP_FLAT_RATE_BPS = 2100;


function saltPhaseDown(year: FormPackMeta['taxYear']): number | null {
  const limit = SALT_PHASE_DOWN[year];
  return limit === null ? null : dollars(limit);
}

function buildBrackets(ceilings: readonly number[], rates: readonly number[]): readonly RateBracket[] {
  return rates.map((rateBps, idx) => ({
    upToCents: idx < ceilings.length ? dollars(ceilings[idx] ?? 0) : null,
    rateBps,
  }));
}

/** Compact statutory year parameters used to construct a FederalTaxPack. */
export interface FederalPackParams {
  readonly meta: FormPackMeta;
  readonly stdSingle: number;
  readonly stdMfj: number;
  readonly stdHoh: number;
  readonly addUnmarried: number;
  readonly addMarried: number;
  readonly seniorDedPerPerson?: number;
  readonly seniorDedPhaseoutBps?: number;
  readonly seniorDedPhaseoutSingle?: number;
  readonly seniorDedPhaseoutMfj?: number;
  readonly ordSingle: readonly number[];
  readonly ordMfj: readonly number[];
  readonly ordMfs: readonly number[];
  readonly ordHoh: readonly number[];
  readonly ltcgSingle: readonly number[];
  readonly ltcgMfj: readonly number[];
  readonly ltcgMfs: readonly number[];
  readonly ltcgHoh: readonly number[];
  readonly ssWageBase: number;
  readonly qbiSingle: number;
  readonly qbiMfj: number;
  readonly qbiMfs?: number;
  readonly qbiRangeSingle?: number;
  readonly qbiRangeMfj?: number;
  readonly qbiRangeMfs?: number;
  readonly ctcPerChild?: number;
  readonly eitcByChildren: readonly [EitcTier, EitcTier, EitcTier, EitcTier];
  readonly saversSingle: SaversCreditTier;
  readonly saversHoh: SaversCreditTier;
  readonly saversMfj: SaversCreditTier;
  readonly benefitsAndRetirement?: BenefitsAndRetirementLimits;
}

function benefitsFromParams(p: FederalPackParams): BenefitsAndRetirementLimits {
  return p.benefitsAndRetirement ?? BENEFITS_2024;
}

/** Construct a complete FederalTaxPack from compact IRS Rev. Proc. parameters. */
export function buildFederalTaxPack(p: FederalPackParams): FederalTaxPack {
  const mfjOrd = buildBrackets(p.ordMfj, ORDINARY_RATES);
  const mfjLtcg = buildBrackets(p.ltcgMfj, LTCG_RATES);
  return {
    meta: p.meta,
    standardDeduction: { single: dollars(p.stdSingle), mfj: dollars(p.stdMfj), mfs: dollars(p.stdSingle), hoh: dollars(p.stdHoh), qss: dollars(p.stdMfj) },
    additionalStdDedUnmarriedCents: dollars(p.addUnmarried),
    additionalStdDedMarriedCents: dollars(p.addMarried),
    seniorDeductionPerPersonCents: dollars(p.seniorDedPerPerson ?? 0),
    seniorDeductionPhaseoutRateBps: p.seniorDedPhaseoutBps ?? 0,
    seniorDeductionPhaseoutThreshold: seniorDeductionPhaseoutMap(p),
    ordinaryBrackets: {
      single: buildBrackets(p.ordSingle, ORDINARY_RATES),
      mfj: mfjOrd, qss: mfjOrd,
      mfs: buildBrackets(p.ordMfs, ORDINARY_RATES),
      hoh: buildBrackets(p.ordHoh, ORDINARY_RATES),
    },
    ltcgBrackets: {
      single: buildBrackets(p.ltcgSingle, LTCG_RATES),
      mfj: mfjLtcg, qss: mfjLtcg,
      mfs: buildBrackets(p.ltcgMfs, LTCG_RATES),
      hoh: buildBrackets(p.ltcgHoh, LTCG_RATES),
    },
    niitThreshold: { single: dollars(NIIT_SINGLE), mfj: dollars(NIIT_MFJ), mfs: dollars(NIIT_MFS), hoh: dollars(NIIT_SINGLE), qss: dollars(NIIT_MFJ) },
    additionalMedicareThreshold: { single: dollars(NIIT_SINGLE), mfj: dollars(NIIT_MFJ), mfs: dollars(NIIT_MFS), hoh: dollars(NIIT_SINGLE), qss: dollars(NIIT_SINGLE) },
    socialSecurityWageBaseCents: dollars(p.ssWageBase),
    saltCapDefaultCents: dollars(SALT_CAP[p.meta.taxYear]),
    saltCapMfsCents: dollars(SALT_CAP[p.meta.taxYear] / 2),
    saltPhaseDownStartCents: saltPhaseDown(p.meta.taxYear),
    capitalLossLimitDefaultCents: dollars(CAP_LOSS_DEFAULT),
    capitalLossLimitMfsCents: dollars(CAP_LOSS_MFS),
    qbiThreshold: qbiThresholdMap(p),
    qbiPhaseInRange: qbiPhaseInMap(p),
    ctcPerChildCents: dollars(p.ctcPerChild ?? CTC_PER_CHILD),
    ctcOtherDependentCents: dollars(CTC_OTHER_DEP),
    actcMaxPerChildCents: dollars(ACTC_MAX_CHILD),
    actcEarnedIncomeFloorCents: dollars(ACTC_EARNED_FLOOR),
    ctcPhaseoutThreshold: { single: dollars(NIIT_SINGLE), mfj: dollars(CTC_PHASEOUT_MFJ), mfs: dollars(NIIT_SINGLE), hoh: dollars(NIIT_SINGLE), qss: dollars(NIIT_SINGLE) },
    eitcByChildren: p.eitcByChildren,
    saversCredit: { single: p.saversSingle, mfs: p.saversSingle, hoh: p.saversHoh, mfj: p.saversMfj, qss: p.saversSingle },
    corporateFlatRateBps: CORP_FLAT_RATE_BPS,
    benefitsAndRetirement: benefitsFromParams(p),
  };
}

/** Compact EITC tier tuple: [maxCredit, phaseInBps, phaseOutBps, startSingle, startMfj, investLimit]. */
export type EitcRow = readonly [number, number, number, number, number, number];
/** Compact Saver's Credit tuple: [rate50Max, rate20Max, rate10Max]. */
export type SaversRow = readonly [number, number, number];

/** Convert a compact EITC tuple into an EitcTier in integer cents. */
export function eitcTier(r: EitcRow): EitcTier {
  return {
    maxCreditCents: dollars(r[0]), phaseInRateBps: r[1], phaseOutRateBps: r[2],
    phaseOutStartSingleCents: dollars(r[3]), phaseOutStartMfjCents: dollars(r[4]),
    investmentIncomeLimitCents: dollars(r[5]),
  };
}

/** Convert a compact Saver's Credit tuple into a SaversCreditTier in integer cents. */
export function saversTier(r: SaversRow): SaversCreditTier {
  return { rate50MaxCents: dollars(r[0]), rate20MaxCents: dollars(r[1]), rate10MaxCents: dollars(r[2]) };
}

/** Raw JSON shape loaded from versioned tax-packs/<year>/federal.json. */
export interface RawFederalPackJson {
  readonly meta: {
    readonly taxYear: number;
    readonly status: string;
    readonly sourceAuthority: string;
    readonly sourceUrl: string;
    readonly revisionDate: string;
    readonly notes: string;
  };
  readonly stdSingle: number;
  readonly stdMfj: number;
  readonly stdHoh: number;
  readonly addUnmarried: number;
  readonly addMarried: number;
  readonly seniorDedPerPerson?: number;
  readonly seniorDedPhaseoutBps?: number;
  readonly seniorDedPhaseoutSingle?: number;
  readonly seniorDedPhaseoutMfj?: number;
  readonly ordSingle: readonly number[];
  readonly ordMfj: readonly number[];
  readonly ordMfs: readonly number[];
  readonly ordHoh: readonly number[];
  readonly ltcgSingle: readonly number[];
  readonly ltcgMfj: readonly number[];
  readonly ltcgMfs: readonly number[];
  readonly ltcgHoh: readonly number[];
  readonly ssWageBase: number;
  readonly qbiSingle: number;
  readonly qbiMfj: number;
  readonly qbiMfs?: number;
  readonly qbiRangeSingle?: number;
  readonly qbiRangeMfj?: number;
  readonly qbiRangeMfs?: number;
  readonly ctcPerChild?: number;
  readonly eitcRows: readonly (readonly number[])[];
  readonly saversSingle: readonly number[];
  readonly saversHoh: readonly number[];
  readonly saversMfj: readonly number[];
  readonly electiveDeferral401k403b457?: number;
  readonly catchUpAge50Plus?: number;
  readonly superCatchUpAge60To63?: number;
  readonly hsaSelfOnly?: number;
  readonly hsaFamily?: number;
  readonly hsaCatchUpAge55Plus?: number;
  readonly healthFsa?: number;
  readonly healthFsaCarryover?: number;
  readonly dependentCareFsa?: number;
  readonly dependentCareFsaMfs?: number;
}

function dollarsOrZero(value: number | undefined): ReturnType<typeof dollars> {
  return dollars(value ?? 0);
}

function seniorDeductionPhaseoutMap(p: FederalPackParams): FederalTaxPack['seniorDeductionPhaseoutThreshold'] {
  const single = dollars(p.seniorDedPhaseoutSingle ?? 0);
  const mfj = dollars(p.seniorDedPhaseoutMfj ?? 0);
  return { single, mfj, mfs: single, hoh: single, qss: single };
}

function qbiThresholdMap(p: FederalPackParams): FederalTaxPack['qbiThreshold'] {
  const single = dollars(p.qbiSingle);
  return { single, mfj: dollars(p.qbiMfj), mfs: dollars(p.qbiMfs ?? p.qbiSingle), hoh: single, qss: single };
}

function qbiPhaseInMap(p: FederalPackParams): FederalTaxPack['qbiPhaseInRange'] {
  const single = dollars(p.qbiRangeSingle ?? QBI_RANGE_SINGLE);
  return {
    single,
    mfj: dollars(p.qbiRangeMfj ?? QBI_RANGE_MFJ),
    mfs: dollars(p.qbiRangeMfs ?? p.qbiRangeSingle ?? QBI_RANGE_SINGLE),
    hoh: single,
    qss: single,
  };
}

function optionalBenefits(raw: RawFederalPackJson): BenefitsAndRetirementLimits | undefined {
  if (raw.electiveDeferral401k403b457 === undefined) return undefined;
  return {
    electiveDeferral401k403b457Cents: dollars(raw.electiveDeferral401k403b457),
    catchUpAge50PlusCents: dollarsOrZero(raw.catchUpAge50Plus),
    superCatchUpAge60To63Cents: dollarsOrZero(raw.superCatchUpAge60To63),
    hsaSelfOnlyCents: dollarsOrZero(raw.hsaSelfOnly),
    hsaFamilyCents: dollarsOrZero(raw.hsaFamily),
    hsaCatchUpAge55PlusCents: dollarsOrZero(raw.hsaCatchUpAge55Plus),
    healthFsaCents: dollarsOrZero(raw.healthFsa),
    healthFsaCarryoverCents: dollarsOrZero(raw.healthFsaCarryover),
    dependentCareFsaCents: dollarsOrZero(raw.dependentCareFsa),
    dependentCareFsaMfsCents: dollarsOrZero(raw.dependentCareFsaMfs),
  };
}

function at(r: readonly number[], i: number): number {
  return r[i] ?? 0;
}

function row6(r: readonly number[]): EitcRow {
  return [at(r, 0), at(r, 1), at(r, 2), at(r, 3), at(r, 4), at(r, 5)];
}

function row3(r: readonly number[]): SaversRow {
  return [at(r, 0), at(r, 1), at(r, 2)];
}

function taxYearFromRaw(year: number): FederalPackParams['meta']['taxYear'] {
  if (year === TAX_YEAR_2024) return TAX_YEAR_2024;
  if (year === TAX_YEAR_2025) return TAX_YEAR_2025;
  return TAX_YEAR_2026;
}

function eitcFromRaw(rows: RawFederalPackJson['eitcRows']): FederalPackParams['eitcByChildren'] {
  return [
    eitcTier(row6(rows[0] ?? [])),
    eitcTier(row6(rows[1] ?? [])),
    eitcTier(row6(rows[2] ?? [])),
    eitcTier(row6(rows[3] ?? [])),
  ];
}

/** Build a typed FederalTaxPack from a versioned JSON data file with zero type assertions. */
export function buildFederalTaxPackFromJson(raw: RawFederalPackJson): FederalTaxPack {
  const status = raw.meta.status === 'DRAFT' ? 'DRAFT' : 'FINAL';
  const benefits = optionalBenefits(raw);
  return buildFederalTaxPack({
    ...raw,
    meta: { ...raw.meta, taxYear: taxYearFromRaw(raw.meta.taxYear), status },
    eitcByChildren: eitcFromRaw(raw.eitcRows),
    saversSingle: saversTier(row3(raw.saversSingle)),
    saversHoh: saversTier(row3(raw.saversHoh)),
    saversMfj: saversTier(row3(raw.saversMfj)),
    ...(benefits !== undefined ? { benefitsAndRetirement: benefits } : {}),
  });
}
