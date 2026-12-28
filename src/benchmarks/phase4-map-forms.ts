/**
 * Map Phase 4 K-1s, 1099s, LOS rows, and QBI activities onto Form 1040 inputs.
 */
import { dollars } from '../core/money.ts';
import type { Form1099B, Form1099Div, Form1099Int, OpenSecurityLotInput, ScheduleCInput, ScheduleEPropertyInput, ScheduleK1Input } from '../federal/types.ts';
import type { Form1116SourceLine } from '../workpapers/types.ts';
import type { QbiActivityInput } from '../federal/form-8995-a.ts';
import type { computeOilGasLos } from '../workpapers/oil-gas.ts';
import type { mapPhase4Statements } from './phase4-statements.ts';
import type { Phase4Form1099, Phase4K1 } from './phase4-types.ts';
const MAP = {
  div1116Ded: 8, schCQbiW2: 12_000, schCQbiUbia: 80_000, schCExtraGross: 48_000, schCExtraExp: 9_500,
  schERent: 18_000, schEExp: 6_400,
} as const;

/** Map a synthetic K-1 onto the engine Schedule K-1 input. */
export function mapK1(k1: Phase4K1): ScheduleK1Input {
  return {
    entityName: k1.entityName, entityEin: k1.entityEin, entityType: k1.entityType,
    ordinaryBusinessIncomeCents: k1.allowedOrdinaryCents, netRentalIncomeCents: k1.netRentalIncomeCents,
    interestIncomeCents: k1.interestIncomeCents, taxExemptInterestCents: k1.taxExemptInterestCents,
    qualifiedDividendsCents: k1.qualifiedDividendsCents, qbiEligibleCents: k1.qbiEligibleCents,
    selfEmploymentEarningsCents: k1.selfEmploymentEarningsCents, passiveActivity: k1.passiveActivity,
  };
}

/** Map a synthetic 1099-INT. */
export function mapInt(form: Phase4Form1099): Form1099Int {
  return {
    payerName: form.payerName, taxableInterestCents: form.taxableInterestCents,
    taxExemptInterestCents: form.taxExemptInterestCents, federalWithheldCents: form.federalWithheldCents,
  };
}

/** Map a synthetic 1099-DIV. */
export function mapDiv(form: Phase4Form1099): Form1099Div {
  return {
    payerName: form.payerName, ordinaryDividendsCents: form.ordinaryDividendsCents,
    qualifiedDividendsCents: form.qualifiedDividendsCents, capitalGainDistributionsCents: form.capitalGainDistributionsCents,
    foreignTaxPaidCents: form.foreignTaxPaidCents,
  };
}

/** Map a synthetic 1099-B or 1099-DA lot. */
export function mapB(form: Phase4Form1099): Form1099B {
  return {
    description: form.description, dateAcquired: form.dateAcquired, dateSold: form.dateSold,
    proceedsCents: form.proceedsCents, costBasisCents: form.costBasisCents,
    adjustmentCode: form.adjustmentCode === '' ? undefined : form.adjustmentCode,
    washSaleDisallowedCents: form.washSaleDisallowedCents > 0 ? form.washSaleDisallowedCents : undefined,
    marketDiscountCents: form.marketDiscountCents > 0 ? form.marketDiscountCents : undefined,
    term: form.term, basisReportedToIrs: true, ticker: form.kind === '1099-DA' ? 'BTC' : `T${form.formId.slice(-3)}`,
  };
}

/** Build Form 1116 K-3 source lines from synthetic K-1s. */
export function k3Lines(k1s: readonly Phase4K1[]): Form1116SourceLine[] {
  const lines: Form1116SourceLine[] = [];
  for (const k1 of k1s) {
    k1.k3.forEach((row, idx) => {
      lines.push({
        basket: row.basket, countryCode: row.countryCode, sourceKind: 'K-3', sourceId: `${k1.k1Id}-k3-${String(idx)}`,
        sourceLabel: `${k1.entityName} K-3 ${row.basket} ${row.countryCode}`,
        foreignGrossIncomeCents: row.foreignGrossIncomeCents, apportionedDeductionsCents: row.apportionedDeductionsCents,
        foreignTaxPaidCents: row.foreignTaxPaidCents, foreignTaxAccruedCents: row.foreignTaxAccruedCents,
        pyForeignTaxCents: null, overrideForeignTaxCents: null,
      });
    });
  }
  return lines;
}

/** Build Form 1116 1099-DIV foreign-tax lines. */
export function div1116Lines(forms: readonly Phase4Form1099[]): Form1116SourceLine[] {
  return forms.filter((form) => form.kind === '1099-DIV' && form.foreignTaxPaidCents > 0).map((form) => ({
    basket: 'passive' as const, countryCode: form.ric ? 'RIC' : 'JP', sourceKind: '1099-DIV' as const,
    sourceId: form.formId, sourceLabel: `${form.payerName} Box 7`, foreignGrossIncomeCents: form.ordinaryDividendsCents,
    apportionedDeductionsCents: dollars(MAP.div1116Ded), foreignTaxPaidCents: form.foreignTaxPaidCents,
    foreignTaxAccruedCents: 0, pyForeignTaxCents: null, overrideForeignTaxCents: null,
  }));
}

/** Build Form 8995-A activities from K-1s and Schedule C businesses. */
export function qbiActivities(k1s: readonly Phase4K1[], scheduleC: readonly ScheduleCInput[]): QbiActivityInput[] {
  const fromK1 = k1s.filter((k1) => k1.qbiEligibleCents > 0 || k1.footnotes.isSstb).map((k1) => ({
    activityId: k1.k1Id, qbiCents: Math.max(0, k1.allowedOrdinaryCents), w2WagesCents: k1.footnotes.qbiW2WagesCents,
    ubiaCents: k1.footnotes.qbiUbiaCents, isSstb: k1.footnotes.isSstb,
  }));
  const fromC = scheduleC.map((biz, idx) => ({
    activityId: `schC-${String(idx)}`, qbiCents: Math.max(0, biz.grossReceiptsCents - biz.operatingExpensesCents),
    w2WagesCents: dollars(MAP.schCQbiW2), ubiaCents: dollars(MAP.schCQbiUbia), isSstb: biz.isSstb === true,
  }));
  return [...fromK1, ...fromC];
}

/** Build Schedule C businesses, folding 1099-NEC and working-interest LOS. */
export function scheduleCFromPacket(
  forms: readonly Phase4Form1099[],
  oilGas: ReturnType<typeof computeOilGasLos>[],
  statements: ReturnType<typeof mapPhase4Statements>,
): ScheduleCInput[] {
  const nec = forms.filter((form) => form.kind === '1099-NEC').reduce((acc, form) => acc + form.necCents, 0);
  const businesses: ScheduleCInput[] = [{
    businessName: 'Master Consulting LLC', principalBusinessCode: '541611',
    grossReceiptsCents: nec + statements.grossReceiptsCents + dollars(MAP.schCExtraGross),
    operatingExpensesCents: statements.commissionsCents + dollars(MAP.schCExtraExp), isSstb: false,
  }];
  for (const los of oilGas.filter((row) => row.destination === 'schedule-c')) {
    businesses.push({
      businessName: los.propertyName, principalBusinessCode: '211120',
      grossReceiptsCents: los.grossCents, operatingExpensesCents: los.expensesCents + los.depletionCents,
    });
  }
  return businesses;
}

/** Build Schedule E rental, 1099-MISC royalty, and royalty/ORRI LOS properties. */
export function scheduleEFromPacket(forms: readonly Phase4Form1099[], oilGas: ReturnType<typeof computeOilGasLos>[]): ScheduleEPropertyInput[] {
  const rents = forms.filter((form) => form.kind === '1099-MISC').reduce((acc, form) => acc + form.miscRentsCents, 0);
  const royalties = forms.filter((form) => form.kind === '1099-MISC').reduce((acc, form) => acc + form.miscRoyaltiesCents, 0);
  const properties: ScheduleEPropertyInput[] = [{
    propertyAddress: '12 Oak Street rental', rentsReceivedCents: rents + dollars(MAP.schERent),
    expensesCents: dollars(MAP.schEExp), passiveActivity: true, activeParticipation: true,
  }, {
    propertyAddress: '1099-MISC royalties', rentsReceivedCents: royalties, expensesCents: 0, passiveActivity: false,
  }];
  for (const los of oilGas.filter((row) => row.destination === 'schedule-e')) {
    properties.push({
      propertyAddress: los.propertyName, rentsReceivedCents: los.grossCents,
      expensesCents: los.expensesCents + los.depletionCents, passiveActivity: false,
    });
  }
  return properties;
}

/** Replacement lots for wash-sale basis adjustments. */
export function openLots(forms: readonly Phase4Form1099[]): OpenSecurityLotInput[] {
  return forms.filter((form) => form.washSaleDisallowedCents > 0).map((form) => ({
    description: `${form.description} (replacement shares)`, dateAcquired: form.dateSold,
    costBasisCents: form.costBasisCents, ticker: `T${form.formId.slice(-3)}`,
  }));
}

/** Sum 1099-MISC other income. */
export function miscOther(forms: readonly Phase4Form1099[]): number {
  return forms.filter((form) => form.kind === '1099-MISC').reduce((acc, form) => acc + form.miscOtherCents, 0);
}

/** Sum Section 1256 gain or loss. */
export function section1256(forms: readonly Phase4Form1099[]): number {
  return forms.reduce((acc, form) => acc + form.section1256GainLossCents, 0);
}
