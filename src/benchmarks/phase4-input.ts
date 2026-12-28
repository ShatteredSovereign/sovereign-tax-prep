/**
 * Assemble Form 1040 input for a mapped Phase 4 packet.
 */
import { dollars } from '../core/money.ts';
import type { Form1040Input, Form1099Nec, Form1099R, ScheduleCInput } from '../federal/types.ts';
import type { computeOilGasLos } from '../workpapers/oil-gas.ts';
import type { computeScheduleF } from '../federal/schedule-f.ts';
import { phase4Spouse, phase4Taxpayer } from './phase4-seed.ts';
import { mapB, mapDiv, mapInt, mapK1, miscOther, openLots, scheduleEFromPacket, section1256 } from './phase4-map-forms.ts';
import type { Phase4SourcePacket } from './phase4-types.ts';
const YEAR = {
  farmPriorGross: 42_000, farmPriorExp: 27_500, farmCurrentGross: 51_000, farmCurrentExp: 29_800,
  w2PriorWages: 410_000, w2CurrentWages: 485_000, w2PriorWh: 72_000, w2CurrentWh: 88_000,
  w2PriorSs: 168_600, w2CurrentSs: 176_100, w2PriorStateWh: 11_400, w2CurrentStateWh: 13_800,
  form4797Prior: 2_400, form4797Current: 3_100, estimatesPrior: 40_000, estimatesCurrent: 55_000,
  schAMedical: 8_400, schASalt: 28_000, schAMortgage: 16_200, schACharity: 9_500, seHealth: 7_200,
  priorTaxYear: 2024 as const, currentTaxYear: 2025 as const,
} as const;

/** Year-specific W-2, farm, 4797, and estimate amounts. */
export function yearAmounts(priorYear: boolean) {
  if (priorYear) {
    return {
      farmGross: YEAR.farmPriorGross, farmExp: YEAR.farmPriorExp, wages: YEAR.w2PriorWages, withheld: YEAR.w2PriorWh, ssWages: YEAR.w2PriorSs,
      stateWithheld: YEAR.w2PriorStateWh, form4797: YEAR.form4797Prior, estimates: YEAR.estimatesPrior, taxYear: YEAR.priorTaxYear,
    };
  }
  return {
    farmGross: YEAR.farmCurrentGross, farmExp: YEAR.farmCurrentExp, wages: YEAR.w2CurrentWages, withheld: YEAR.w2CurrentWh, ssWages: YEAR.w2CurrentSs,
    stateWithheld: YEAR.w2CurrentStateWh, form4797: YEAR.form4797Current, estimates: YEAR.estimatesCurrent, taxYear: YEAR.currentTaxYear,
  };
}

function w2Block(amounts: ReturnType<typeof yearAmounts>): Form1040Input['w2s'] {
  return [{
    employerName: 'Gulf Coast Holdings', employerEin: '72-7654321',
    wagesCents: dollars(amounts.wages), federalWithheldCents: dollars(amounts.withheld),
    socialSecurityWagesCents: dollars(amounts.ssWages), medicareWagesCents: dollars(amounts.wages),
    stateCode: 'LA', stateWagesCents: dollars(amounts.wages), stateWithheldCents: dollars(amounts.stateWithheld),
  }];
}

function informationReturns(source: Phase4SourcePacket): Pick<Form1040Input, 'forms1099Int' | 'forms1099Div' | 'forms1099B' | 'openSecurityLots' | 'forms1099Nec' | 'forms1099R' | 'scheduleK1s'> {
  return {
    forms1099Int: source.forms1099.filter((form) => form.kind === '1099-INT').map(mapInt),
    forms1099Div: source.forms1099.filter((form) => form.kind === '1099-DIV').map(mapDiv),
    forms1099B: source.forms1099.filter((form) => form.kind === '1099-B' || form.kind === '1099-DA').map(mapB),
    openSecurityLots: openLots(source.forms1099),
    forms1099Nec: source.forms1099.filter((form) => form.kind === '1099-NEC').map((form) => ({
      payerName: form.payerName, nonemployeeCompensationCents: form.necCents, federalWithheldCents: form.federalWithheldCents,
    } satisfies Form1099Nec)),
    forms1099R: source.forms1099.filter((form) => form.kind === '1099-R').map((form) => ({
      payerName: form.payerName, grossDistributionCents: form.grossDistributionCents,
      taxableAmountCents: form.taxableDistributionCents, federalWithheldCents: form.federalWithheldCents,
    } satisfies Form1099R)),
    scheduleK1s: source.k1s.map(mapK1),
  };
}

/** Build the Form 1040 input for one Phase 4 tax year. */
export function buildForm1040Input(p: {
  readonly source: Phase4SourcePacket;
  readonly oilGasResults: ReturnType<typeof computeOilGasLos>[];
  readonly scheduleC: ScheduleCInput[];
  readonly scheduleF: ReturnType<typeof computeScheduleF>;
  readonly amounts: ReturnType<typeof yearAmounts>;
  readonly preferenceCents: number;
  readonly priorSaly?: Form1040Input['priorYearSaly'];
}): Form1040Input {
  return {
    taxYear: p.source.taxYear, filingStatus: 'mfj', filingMode: 'cpa',
    taxpayer: phase4Taxpayer(), spouse: phase4Spouse(), w2s: w2Block(p.amounts),
    ...informationReturns(p.source),
    scheduleC: p.scheduleC, scheduleEProperties: scheduleEFromPacket(p.source.forms1099, p.oilGasResults),
    scheduleF: {
      farmName: p.scheduleF.farmName, principalProduct: p.scheduleF.principalProduct,
      grossFarmIncomeCents: p.scheduleF.grossFarmIncomeCents, totalFarmExpensesCents: p.scheduleF.totalFarmExpensesCents,
    },
    scheduleA: {
      medicalExpensesCents: dollars(YEAR.schAMedical), stateAndLocalTaxesCents: dollars(YEAR.schASalt),
      mortgageInterestCents: dollars(YEAR.schAMortgage), charitableContributionsCents: dollars(YEAR.schACharity),
    },
    form6781: { section1256GainLossCents: section1256(p.source.forms1099) },
    form4797OrdinaryGainLossCents: dollars(p.amounts.form4797), otherIncomeCents: miscOther(p.source.forms1099),
    estimatedTaxPaymentsCents: dollars(p.amounts.estimates), stateWithheldCents: dollars(p.amounts.stateWithheld),
    form6251: { preferenceCents: p.preferenceCents }, priorYearSaly: p.priorSaly,
    selfEmployedHealthInsuranceCents: dollars(YEAR.seHealth),
  };
}
