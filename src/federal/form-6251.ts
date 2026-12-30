/**
 * Form 6251 Alternative Minimum Tax (individuals).
 * Exemption, phaseout, and 26%/28% rates follow Rev. Proc. 2023-34, 2024-40, and 2025-32.
 */
import { applyRateBps, assertCents, clampMinZero, dollars, type Cents } from '../core/money.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';

const AMT_RATE_26_BPS = 2_600;
const AMT_RATE_28_BPS = 2_800;
const PHASEOUT_RATE_25_BPS = 2_500;
const PHASEOUT_RATE_50_BPS = 5_000;
const TAX_YEAR_2024 = 2024;
const TAX_YEAR_2026 = 2026;
const AMT_2024_EXEMPT_JOINT = 133_300;
const AMT_2024_EXEMPT_UNMARRIED = 85_700;
const AMT_2024_EXEMPT_SEPARATE = 66_650;
const AMT_2024_PHASEOUT_JOINT = 1_218_700;
const AMT_2024_PHASEOUT_OTHER = 609_350;
const AMT_2024_COMPLETE_JOINT = 1_751_900;
const AMT_2024_COMPLETE_UNMARRIED = 952_150;
const AMT_2024_COMPLETE_SEPARATE = 875_950;
const AMT_2024_RATE28_JOINT = 232_600;
const AMT_2024_RATE28_SEPARATE = 116_300;
const AMT_2025_EXEMPT_JOINT = 137_000;
const AMT_2025_EXEMPT_UNMARRIED = 88_100;
const AMT_2025_EXEMPT_SEPARATE = 68_500;
const AMT_2025_PHASEOUT_JOINT = 1_252_700;
const AMT_2025_PHASEOUT_OTHER = 626_350;
const AMT_2025_COMPLETE_JOINT = 1_800_700;
const AMT_2025_COMPLETE_UNMARRIED = 978_750;
const AMT_2025_COMPLETE_SEPARATE = 900_350;
const AMT_2025_RATE28_JOINT = 239_100;
const AMT_2025_RATE28_SEPARATE = 119_550;
const AMT_2026_EXEMPT_JOINT = 140_200;
const AMT_2026_EXEMPT_UNMARRIED = 90_100;
const AMT_2026_EXEMPT_SEPARATE = 70_100;
const AMT_2026_PHASEOUT_JOINT = 1_000_000;
const AMT_2026_PHASEOUT_OTHER = 500_000;
const AMT_2026_COMPLETE_JOINT = 1_280_400;
const AMT_2026_COMPLETE_UNMARRIED = 680_200;
const AMT_2026_COMPLETE_SEPARATE = 640_200;
const AMT_2026_RATE28_JOINT = 244_500;
const AMT_2026_RATE28_SEPARATE = 122_250;

interface AmtYearTable {
  readonly exemption: Readonly<Record<FilingStatus, Cents>>;
  readonly phaseoutStart: Readonly<Record<FilingStatus, Cents>>;
  readonly completePhaseout: Readonly<Record<FilingStatus, Cents>>;
  readonly rate28Threshold: Readonly<Record<FilingStatus, Cents>>;
  readonly phaseoutRateBps: number;
}

/** Form 6251 AMT preference items. When omitted, Form 1040 reports $0 AMT. */
export interface Form6251Input {
  readonly preferenceCents: Cents;
}

/** Form 6251 computation result. */
export interface Form6251Result {
  readonly amtiCents: Cents;
  readonly exemptionCents: Cents;
  readonly taxableExcessCents: Cents;
  readonly tentativeMinimumTaxCents: Cents;
  readonly amtCents: Cents;
}

function statusTable(
  joint: number,
  unmarried: number,
  separate: number,
): Readonly<Record<FilingStatus, Cents>> {
  return {
    mfj: dollars(joint),
    qss: dollars(joint),
    single: dollars(unmarried),
    hoh: dollars(unmarried),
    mfs: dollars(separate),
  };
}

const AMT_2024: AmtYearTable = {
  exemption: statusTable(AMT_2024_EXEMPT_JOINT, AMT_2024_EXEMPT_UNMARRIED, AMT_2024_EXEMPT_SEPARATE),
  phaseoutStart: statusTable(AMT_2024_PHASEOUT_JOINT, AMT_2024_PHASEOUT_OTHER, AMT_2024_PHASEOUT_OTHER),
  completePhaseout: statusTable(AMT_2024_COMPLETE_JOINT, AMT_2024_COMPLETE_UNMARRIED, AMT_2024_COMPLETE_SEPARATE),
  rate28Threshold: statusTable(AMT_2024_RATE28_JOINT, AMT_2024_RATE28_JOINT, AMT_2024_RATE28_SEPARATE),
  phaseoutRateBps: PHASEOUT_RATE_25_BPS,
};

const AMT_2025: AmtYearTable = {
  exemption: statusTable(AMT_2025_EXEMPT_JOINT, AMT_2025_EXEMPT_UNMARRIED, AMT_2025_EXEMPT_SEPARATE),
  phaseoutStart: statusTable(AMT_2025_PHASEOUT_JOINT, AMT_2025_PHASEOUT_OTHER, AMT_2025_PHASEOUT_OTHER),
  completePhaseout: statusTable(AMT_2025_COMPLETE_JOINT, AMT_2025_COMPLETE_UNMARRIED, AMT_2025_COMPLETE_SEPARATE),
  rate28Threshold: statusTable(AMT_2025_RATE28_JOINT, AMT_2025_RATE28_JOINT, AMT_2025_RATE28_SEPARATE),
  phaseoutRateBps: PHASEOUT_RATE_25_BPS,
};

const AMT_2026: AmtYearTable = {
  exemption: statusTable(AMT_2026_EXEMPT_JOINT, AMT_2026_EXEMPT_UNMARRIED, AMT_2026_EXEMPT_SEPARATE),
  phaseoutStart: statusTable(AMT_2026_PHASEOUT_JOINT, AMT_2026_PHASEOUT_OTHER, AMT_2026_PHASEOUT_OTHER),
  completePhaseout: statusTable(AMT_2026_COMPLETE_JOINT, AMT_2026_COMPLETE_UNMARRIED, AMT_2026_COMPLETE_SEPARATE),
  rate28Threshold: statusTable(AMT_2026_RATE28_JOINT, AMT_2026_RATE28_JOINT, AMT_2026_RATE28_SEPARATE),
  phaseoutRateBps: PHASEOUT_RATE_50_BPS,
};

function tableForYear(taxYear: TaxYear): AmtYearTable {
  if (taxYear === TAX_YEAR_2024) return AMT_2024;
  if (taxYear === TAX_YEAR_2026) return AMT_2026;
  return AMT_2025;
}

function exemptionCents(amtiCents: Cents, filingStatus: FilingStatus, table: AmtYearTable): Cents {
  const base = table.exemption[filingStatus];
  if (amtiCents >= table.completePhaseout[filingStatus]) return 0;
  const excess = clampMinZero(amtiCents - table.phaseoutStart[filingStatus]);
  return clampMinZero(base - applyRateBps(excess, table.phaseoutRateBps));
}

function tentativeMinimumTax(taxableExcessCents: Cents, filingStatus: FilingStatus, table: AmtYearTable): Cents {
  if (taxableExcessCents <= 0) return 0;
  const threshold = table.rate28Threshold[filingStatus];
  if (taxableExcessCents <= threshold) return applyRateBps(taxableExcessCents, AMT_RATE_26_BPS);
  const at28 = applyRateBps(taxableExcessCents, AMT_RATE_28_BPS);
  const breakpointSpread = applyRateBps(threshold, AMT_RATE_28_BPS - AMT_RATE_26_BPS);
  return clampMinZero(at28 - breakpointSpread);
}

/** Compute Form 6251 AMT. Preference items include IDC and other AMT adjustments. */
export function computeForm6251(input: {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly taxableIncomeCents: Cents;
  readonly regularTaxCents: Cents;
  readonly deductionAddbackCents: Cents;
  readonly preferenceCents: Cents;
}): Form6251Result {
  const table = tableForYear(input.taxYear);
  const amtiCents = clampMinZero(
    assertCents(input.taxableIncomeCents, 'taxableIncomeCents')
      + assertCents(input.deductionAddbackCents, 'deductionAddbackCents')
      + assertCents(input.preferenceCents, 'preferenceCents'),
  );
  const exemption = exemptionCents(amtiCents, input.filingStatus, table);
  const taxableExcessCents = clampMinZero(amtiCents - exemption);
  const tentativeMinimumTaxCents = tentativeMinimumTax(taxableExcessCents, input.filingStatus, table);
  const regularTaxCents = clampMinZero(assertCents(input.regularTaxCents, 'regularTaxCents'));
  return {
    amtiCents,
    exemptionCents: exemption,
    taxableExcessCents,
    tentativeMinimumTaxCents,
    amtCents: clampMinZero(tentativeMinimumTaxCents - regularTaxCents),
  };
}

/** Optional Form 1040 AMT: $0 unless Form 6251 preference items are present. */
export function computeForm1040AmtCents(
  input: {
    readonly form6251?: Form6251Input;
    readonly taxYear: TaxYear;
    readonly filingStatus: FilingStatus;
    readonly scheduleA?: { readonly stateAndLocalTaxesCents?: Cents };
  },
  taxableIncomeCents: Cents,
  regularAndLtcgTaxCents: Cents,
  ded: {
    readonly deductionUsed: 'standard' | 'itemized';
    readonly deductionAmountCents: Cents;
    readonly itemizedDetails?: { readonly taxesDeductedCents: Cents };
  },
): Cents {
  if (input.form6251 === undefined) return 0;
  // Form 6251 line 2a starts with Schedule A line 7, not taxes paid above the SALT cap.
  const saltAddback = ded.itemizedDetails?.taxesDeductedCents ?? 0;
  const deductionAddbackCents = ded.deductionUsed === 'standard' ? ded.deductionAmountCents : saltAddback;
  return computeForm6251({
    taxYear: input.taxYear, filingStatus: input.filingStatus, taxableIncomeCents,
    regularTaxCents: regularAndLtcgTaxCents, deductionAddbackCents, preferenceCents: input.form6251.preferenceCents,
  }).amtCents;
}
