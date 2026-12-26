/**
 * Core TY 2026 IRS MeF Form 1040 ReturnData document emitters (IRS1040, W-2, 1099-R, Core Schedules).
 */
import { toWholeDollars, type Cents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { buildForm4868ReturnDataDocs, buildSupplementalDocs } from './ty2026-supplemental-forms.ts';
import type { Ty2026SupplementalForms } from './ty2026-types.ts';
import { xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';

export { buildForm4868ReturnDataDocs };

const FILING_STATUS_CD: ReadonlyMap<Form1040Input['filingStatus'], string> = new Map([
  ['single', '1'], ['mfj', '2'], ['mfs', '3'], ['hoh', '4'], ['qss', '5'],
]);

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

function amtEl(tag: string, cents: Cents | undefined, emitZero = false): XmlNode | null {
  if (cents === undefined) return null;
  const whole = toWholeDollars(cents);
  if (whole === 0 && !emitZero) return null;
  return xmlEl(tag, whole);
}

/** Build the primary IRS1040 XML document node. */
export function buildIrs1040Doc(input: Form1040Input, result: Form1040Result): XmlNode {
  const statusCd = FILING_STATUS_CD.get(input.filingStatus) ?? '1';
  const children: (XmlNode | null)[] = [
    xmlEl('IndividualReturnFilingStatusCd', statusCd),
    amtEl('WagesAmt', result.wagesCents, true),
    amtEl('TaxableInterestAmt', result.taxableInterestCents),
    amtEl('OrdinaryDividendsAmt', result.ordinaryDividendsCents),
    amtEl('QualifiedDividendsAmt', result.qualifiedDividendsCents),
    amtEl('TotalIncomeAmt', result.totalIncomeCents, true),
    amtEl('TotalAdjustmentsAmt', result.schedule1AdjustmentsCents),
    amtEl('AdjustedGrossIncomeAmt', result.agiCents, true),
    amtEl('TotalItemizedOrStandardDedAmt', result.deductionAmountCents, true),
    amtEl('QualifiedBusinessIncomeDedAmt', result.qbiDeductionCents),
    amtEl('TaxableIncomeAmt', result.taxableIncomeCents, true),
    amtEl('TaxAmt', result.regularAndLtcgTaxCents, true),
    amtEl('TotalTaxAmt', result.totalTaxCents, true),
    amtEl('WithholdingTaxAmt', result.federalWithholdingCents),
    amtEl('EstimatedTaxPaymentsAmt', result.estimatedPaymentsCents),
    amtEl('EarnedIncomeCreditAmt', result.eitcCents),
    amtEl('AdditionalChildTaxCreditAmt', result.additionalChildTaxCreditCents),
    amtEl('TotalPaymentsAmt', result.totalPaymentsCents, true),
    amtEl('OverpaidAmt', result.refundCents),
    amtEl('OwedAmt', result.amountOwedCents),
  ];
  return { tag: 'IRS1040', attrs: { documentId: 'IRS1040' }, children: children.filter((c): c is XmlNode => c !== null) };
}

function buildW2Docs(input: Form1040Input): XmlNode[] {
  return (input.w2s ?? []).map((w2, idx): XmlNode => ({
    tag: 'IRSW2',
    attrs: { documentId: `IRSW2-${idx + 1}` },
    children: [
      xmlEl('EmployerEIN', digitsOnly(w2.employerEin)),
      xmlGroup('EmployerName', [xmlEl('BusinessNameLine1Txt', w2.employerName)]),
      amtEl('WagesAmt', w2.wagesCents, true),
      amtEl('WithholdingAmt', w2.federalWithheldCents, true),
      amtEl('SocialSecurityWagesAmt', w2.socialSecurityWagesCents),
      amtEl('MedicareWagesAndTipsAmt', w2.medicareWagesCents),
    ].filter((c): c is XmlNode => c !== null),
  }));
}

function build1099RDocs(input: Form1040Input): XmlNode[] {
  return (input.forms1099R ?? []).map((r, idx): XmlNode => ({
    tag: 'IRS1099R',
    attrs: { documentId: `IRS1099R-${idx + 1}` },
    children: [
      xmlGroup('PayerName', [xmlEl('BusinessNameLine1Txt', r.payerName)]),
      amtEl('GrossDistributionAmt', r.grossDistributionCents, true),
      amtEl('TaxableAmt', r.taxableAmountCents, true),
      amtEl('FederalIncomeTaxWithheldAmt', r.federalWithheldCents),
    ].filter((c): c is XmlNode => c !== null),
  }));
}

function sumW2gCents(sup?: Ty2026SupplementalForms): Cents {
  return (sup?.w2gList ?? []).reduce<number>((s, g) => s + g.grossWinningsCents, 0);
}

function buildSchedule1Doc(result: Form1040Result, sup?: Ty2026SupplementalForms): XmlNode | null {
  return xmlGroup('IRS1040Schedule1', [
    amtEl('BusinessIncomeLossAmt', result.scheduleCNetProfitCents),
    amtEl('RentalRealEstateIncomeLossAmt', result.scheduleENetIncomeCents),
    amtEl('NetFarmProfitLossAmt', sup?.scheduleF?.netFarmProfitCents),
    amtEl('OtherIncomeAmt', sumW2gCents(sup)),
    amtEl('TotalAdjustmentsAmt', result.schedule1AdjustmentsCents),
  ], { documentId: 'IRS1040Schedule1' });
}

function buildSchedule2Doc(result: Form1040Result, sup?: Ty2026SupplementalForms): XmlNode | null {
  const hhTax: Cents = sup?.scheduleH?.householdEmploymentTaxCents ?? 0;
  const otherTax: Cents = result.schedule2OtherTaxesCents + hhTax;
  if (otherTax <= 0) return null;
  return xmlGroup('IRS1040Schedule2', [
    amtEl('SelfEmploymentTaxAmt', result.selfEmploymentTaxCents),
    amtEl('HouseholdEmploymentTaxAmt', sup?.scheduleH?.householdEmploymentTaxCents),
    amtEl('NetInvestmentIncomeTaxAmt', result.niitCents),
    amtEl('AdditionalMedicareTaxAmt', result.additionalMedicareTaxCents),
    amtEl('TotalOtherTaxesAmt', otherTax, true),
  ], { documentId: 'IRS1040Schedule2' });
}

function sumSupNonrefCredits(sup?: Ty2026SupplementalForms): Cents {
  if (!sup) return 0;
  return (sup.form5695?.creditCents ?? 0) + (sup.form2441?.creditCents ?? 0) + (sup.form8863?.nonrefundableCreditCents ?? 0);
}

function buildSchedule3Doc(result: Form1040Result, sup?: Ty2026SupplementalForms): XmlNode | null {
  const nonref: Cents = result.foreignTaxCreditCents + result.saversCreditCents + sumSupNonrefCredits(sup);
  if (nonref <= 0) return null;
  return xmlGroup('IRS1040Schedule3', [
    amtEl('ForeignTaxCreditAmt', result.foreignTaxCreditCents),
    amtEl('CreditForChildAndDepdCareAmt', sup?.form2441?.creditCents),
    amtEl('EducationCreditAmt', sup?.form8863?.nonrefundableCreditCents),
    amtEl('ResidentialEnergyCreditAmt', sup?.form5695?.creditCents),
    amtEl('TotalNonrefundableCreditsAmt', nonref, true),
  ], { documentId: 'IRS1040Schedule3' });
}

function singleAmtDoc(enabled: boolean, docTag: string, lineTag: string, cents: Cents): XmlNode | null {
  return enabled ? xmlGroup(docTag, [amtEl(lineTag, cents, true)], { documentId: docTag }) : null;
}

function buildSchedule8812Doc(result: Form1040Result): XmlNode | null {
  if (result.childTaxCreditNonrefundableCents <= 0 && result.additionalChildTaxCreditCents <= 0) return null;
  return xmlGroup('IRS1040Schedule8812', [
    amtEl('ChildTaxCreditAmt', result.childTaxCreditNonrefundableCents),
    amtEl('AdditionalChildTaxCreditAmt', result.additionalChildTaxCreditCents),
  ], { documentId: 'IRS1040Schedule8812' });
}

function buildIncomeSchedules(input: Form1040Input, result: Form1040Result): (XmlNode | null)[] {
  const hasSchE = Boolean(input.scheduleEProperties?.length) || Boolean(input.scheduleK1s?.length);
  return [
    singleAmtDoc(result.deductionUsed === 'itemized', 'IRS1040ScheduleA', 'TotalItemizedDeductionsAmt', result.itemizedDeductionCents),
    singleAmtDoc(Boolean(input.scheduleC?.length), 'IRS1040ScheduleC', 'NetProfitOrLossAmt', result.scheduleCNetProfitCents),
    singleAmtDoc(result.capitalGainOrLossCents !== 0, 'IRS1040ScheduleD', 'NetCapitalGainOrLossAmt', result.capitalGainOrLossCents),
    singleAmtDoc(hasSchE, 'IRS1040ScheduleE', 'TotalRentalRealEstateIncomeAmt', result.scheduleENetIncomeCents),
    singleAmtDoc(result.selfEmploymentTaxCents > 0, 'IRS1040ScheduleSE', 'SelfEmploymentTaxAmt', result.selfEmploymentTaxCents),
    singleAmtDoc(result.eitcCents > 0, 'IRS1040ScheduleEIC', 'EarnedIncomeCreditAmt', result.eitcCents),
    buildSchedule8812Doc(result),
  ];
}

function buildCoreSchedules(input: Form1040Input, result: Form1040Result, sup?: Ty2026SupplementalForms): XmlNode[] {
  const sch3A = sup?.schedule3ACreditCents
    ? xmlGroup('IRS1040Schedule3A', [amtEl('TotalSchedule3ACreditAmt', sup.schedule3ACreditCents, true)], { documentId: 'IRS1040Schedule3A' })
    : null;
  const nodes: (XmlNode | null)[] = [
    buildSchedule1Doc(result, sup),
    buildSchedule2Doc(result, sup),
    buildSchedule3Doc(result, sup),
    sch3A,
    ...buildIncomeSchedules(input, result),
  ];
  return nodes.filter((n): n is XmlNode => n !== null);
}

/** Assemble all ReturnData document nodes for a TY 2026 Form 1040 submission. */
export function buildForm1040ReturnDataDocs(
  input: Form1040Input,
  result: Form1040Result,
  sup?: Ty2026SupplementalForms,
): readonly XmlNode[] {
  return [
    buildIrs1040Doc(input, result),
    ...buildW2Docs(input),
    ...build1099RDocs(input),
    ...buildCoreSchedules(input, result, sup),
    ...buildSupplementalDocs(sup),
  ];
}
