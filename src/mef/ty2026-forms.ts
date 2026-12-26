/**
 * Table-driven TY 2026 IRS MeF ReturnData document emitters (IRS1040, IRS4868, Schedules, and Forms).
 * Exact-cent inputs are converted deterministically to IRS whole-dollar XML amounts via toWholeDollars().
 */
import { toWholeDollars, type Cents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type {
  Form4868PaymentInput,
  MefForm1062Input,
  MefForm2441Input,
  MefForm4835Input,
  MefForm5695Input,
  MefForm8283Input,
  MefForm8863Input,
  MefForm8888Allocation,
  MefScheduleFInput,
  MefScheduleHInput,
  MefW2GInput,
  Ty2026Form4868MefInput,
  Ty2026SupplementalForms,
} from './ty2026-types.ts';
import { xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';

const FILING_STATUS_CD: ReadonlyMap<Form1040Input['filingStatus'], string> = new Map([
  ['single', '1'],
  ['mfj', '2'],
  ['mfs', '3'],
  ['hoh', '4'],
  ['qss', '5'],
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
  return {
    tag: 'IRS1040',
    attrs: { documentId: 'IRS1040' },
    children: children.filter((c): c is XmlNode => c !== null),
  };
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

function buildW2GDocs(list: readonly MefW2GInput[]): XmlNode[] {
  return list.map((g, idx): XmlNode => ({
    tag: 'IRSW2G',
    attrs: { documentId: `IRSW2G-${idx + 1}` },
    children: [
      xmlEl('PayerEIN', digitsOnly(g.payerEin)),
      xmlGroup('PayerName', [xmlEl('BusinessNameLine1Txt', g.payerName)]),
      amtEl('GamblingWinGrossWinningsAmt', g.grossWinningsCents, true),
      amtEl('FederalIncomeTaxWithheldAmt', g.federalWithheldCents),
      xmlEl('GamblingWinWagerTypeCd', g.wagerTypeTxt),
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
  const w2gSum = sumW2gCents(sup);
  const farmNet = sup?.scheduleF?.netFarmProfitCents;
  const items = [
    amtEl('BusinessIncomeLossAmt', result.scheduleCNetProfitCents),
    amtEl('RentalRealEstateIncomeLossAmt', result.scheduleENetIncomeCents),
    amtEl('NetFarmProfitLossAmt', farmNet),
    amtEl('OtherIncomeAmt', w2gSum),
    amtEl('TotalAdjustmentsAmt', result.schedule1AdjustmentsCents),
  ];
  return xmlGroup('IRS1040Schedule1', items, { documentId: 'IRS1040Schedule1' });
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

function buildSchedule8812Doc(result: Form1040Result): XmlNode | null {
  if (result.childTaxCreditNonrefundableCents <= 0 && result.additionalChildTaxCreditCents <= 0) return null;
  return xmlGroup('IRS1040Schedule8812', [
    amtEl('ChildTaxCreditAmt', result.childTaxCreditNonrefundableCents),
    amtEl('AdditionalChildTaxCreditAmt', result.additionalChildTaxCreditCents),
  ], { documentId: 'IRS1040Schedule8812' });
}

function singleAmtDoc(enabled: boolean, docTag: string, lineTag: string, cents: Cents): XmlNode | null {
  if (!enabled) return null;
  return xmlGroup(docTag, [amtEl(lineTag, cents, true)], { documentId: docTag });
}

function buildIncomeAndCreditSchedules(input: Form1040Input, result: Form1040Result): (XmlNode | null)[] {
  const hasSchE = (input.scheduleEProperties?.length ?? 0) > 0 || (input.scheduleK1s?.length ?? 0) > 0;
  return [
    singleAmtDoc(result.deductionUsed === 'itemized', 'IRS1040ScheduleA', 'TotalItemizedDeductionsAmt', result.itemizedDeductionCents),
    singleAmtDoc((input.scheduleC?.length ?? 0) > 0, 'IRS1040ScheduleC', 'NetProfitOrLossAmt', result.scheduleCNetProfitCents),
    singleAmtDoc(result.capitalGainOrLossCents !== 0, 'IRS1040ScheduleD', 'NetCapitalGainOrLossAmt', result.capitalGainOrLossCents),
    singleAmtDoc(hasSchE, 'IRS1040ScheduleE', 'TotalRentalRealEstateIncomeAmt', result.scheduleENetIncomeCents),
    singleAmtDoc(result.selfEmploymentTaxCents > 0, 'IRS1040ScheduleSE', 'SelfEmploymentTaxAmt', result.selfEmploymentTaxCents),
    singleAmtDoc(result.eitcCents > 0, 'IRS1040ScheduleEIC', 'EarnedIncomeCreditAmt', result.eitcCents),
    buildSchedule8812Doc(result),
  ];
}

function buildCoreSchedules(input: Form1040Input, result: Form1040Result, sup?: Ty2026SupplementalForms): XmlNode[] {
  const nodes: (XmlNode | null)[] = [
    buildSchedule1Doc(result, sup),
    buildSchedule2Doc(result, sup),
    buildSchedule3Doc(result, sup),
    sup?.schedule3ACreditCents ? xmlGroup('IRS1040Schedule3A', [amtEl('TotalSchedule3ACreditAmt', sup.schedule3ACreditCents, true)], { documentId: 'IRS1040Schedule3A' }) : null,
    ...buildIncomeAndCreditSchedules(input, result),
  ];
  return nodes.filter((n): n is XmlNode => n !== null);
}

function buildScheduleHDoc(h: MefScheduleHInput): XmlNode | null {
  return xmlGroup('IRS1040ScheduleH', [
    xmlEl('EmployerEIN', digitsOnly(h.employerEin)),
    amtEl('TotalCashWagesAmt', h.totalCashWagesCents, true),
    amtEl('TotalHouseholdEmploymentTaxAmt', h.householdEmploymentTaxCents, true),
  ], { documentId: 'IRS1040ScheduleH' });
}

function buildScheduleFDoc(f: MefScheduleFInput): XmlNode | null {
  return xmlGroup('IRS1040ScheduleF', [
    xmlEl('PrincipalProductDesc', f.principalProductTxt),
    amtEl('GrossFarmIncomeAmt', f.grossFarmIncomeCents, true),
    amtEl('TotalFarmExpensesAmt', f.totalFarmExpensesCents, true),
    amtEl('NetFarmProfitLossAmt', f.netFarmProfitCents, true),
  ], { documentId: 'IRS1040ScheduleF' });
}

function buildForm5695Doc(f: MefForm5695Input): XmlNode | null {
  return xmlGroup('IRS5695', [
    amtEl('CarryforwardEnergyEffcntCrAmt', f.priorYearCarryforwardCents),
    amtEl('QualifiedSolarElectricCostsAmt', f.currentYearQualifiedCostsCents),
    amtEl('ResidentialCleanEnergyCrAmt', f.creditCents, true),
  ], { documentId: 'IRS5695' });
}

function buildForm8283Docs(list: readonly MefForm8283Input[]): XmlNode[] {
  return list.map((item, idx): XmlNode => ({
    tag: 'IRS8283',
    attrs: { documentId: `IRS8283-${idx + 1}` },
    children: [
      xmlEl('DoneeOrganizationNameTxt', item.doneeName),
      xmlEl('DonatedPropertyDesc', item.propertyDescription),
      amtEl('FairMarketValueAmt', item.fairMarketValueCents, true),
    ].filter((c): c is XmlNode => c !== null),
  }));
}

function buildForm4835Doc(f: MefForm4835Input): XmlNode | null {
  return xmlGroup('IRS4835', [
    amtEl('GrossFarmRentalIncomeAmt', f.grossFarmRentalIncomeCents, true),
    amtEl('TotalFarmRentalExpensesAmt', f.totalExpensesCents, true),
    amtEl('NetFarmRentalIncomeLossAmt', f.netFarmRentalIncomeCents, true),
  ], { documentId: 'IRS4835' });
}

function buildForm2441Doc(f: MefForm2441Input): XmlNode | null {
  return xmlGroup('IRS2441', [
    xmlEl('CareProviderPersonNameTxt', f.careProviderName),
    xmlEl('CareProviderTIN', digitsOnly(f.careProviderTin)),
    amtEl('TotalQualifiedExpensesAmt', f.qualifiedExpensesCents, true),
    amtEl('CreditForChildAndDepdCareAmt', f.creditCents, true),
  ], { documentId: 'IRS2441' });
}

function buildForm8863Doc(f: MefForm8863Input): XmlNode | null {
  return xmlGroup('IRS8863', [
    xmlEl('EducationalInstitutionNameTxt', f.institutionName),
    amtEl('QualifiedTuitionAndFeesAmt', f.qualifiedTuitionCents, true),
    amtEl('RefundableAmerOppCreditAmt', f.refundableCreditCents),
    amtEl('NonrefundableEducationCrAmt', f.nonrefundableCreditCents),
  ], { documentId: 'IRS8863' });
}

function buildForm8888Doc(allocs: readonly MefForm8888Allocation[]): XmlNode | null {
  const groups = allocs.map((a) =>
    xmlGroup('DirectDepositInfoGrp', [
      xmlEl('RoutingTransitNum', a.routingTransitNum),
      xmlEl('BankAccountTypeCd', a.accountTypeCd),
      xmlEl('DepositorAccountNum', a.bankAccountNum),
      amtEl('DirectDepositRefundAmt', a.refundAmountCents, true),
    ]),
  );
  return xmlGroup('IRS8888', groups, { documentId: 'IRS8888' });
}

function buildForm1062Doc(f: MefForm1062Input): XmlNode | null {
  if (f.mode !== 'xml') return null;
  return xmlGroup('IRS1062', [
    xmlEl('Section1062ElectionDesc', f.electionDescription ?? 'Section 1062 Election'),
    amtEl('DeferredGainAmt', f.deferredGainCents, true),
  ], { documentId: 'IRS1062' });
}

function optionalDoc<T>(val: T | undefined, builder: (v: T) => XmlNode | null): XmlNode | null {
  return val !== undefined ? builder(val) : null;
}

function buildSupplementalSingleDocs(sup: Ty2026SupplementalForms): (XmlNode | null)[] {
  return [
    optionalDoc(sup.scheduleH, buildScheduleHDoc),
    optionalDoc(sup.scheduleF, buildScheduleFDoc),
    optionalDoc(sup.form5695, buildForm5695Doc),
    optionalDoc(sup.form4835, buildForm4835Doc),
    optionalDoc(sup.form2441, buildForm2441Doc),
    sup.form8862Required ? xmlGroup('IRS8862', [xmlEl('ClaimingEICAfterDisallowanceInd', 'true')], { documentId: 'IRS8862' }) : null,
    optionalDoc(sup.form8863, buildForm8863Doc),
    sup.form8888?.length ? buildForm8888Doc(sup.form8888) : null,
    optionalDoc(sup.form1062, buildForm1062Doc),
  ];
}

function buildSupplementalDocs(sup?: Ty2026SupplementalForms): XmlNode[] {
  if (!sup) return [];
  return [
    ...buildW2GDocs(sup.w2gList ?? []),
    ...buildForm8283Docs(sup.form8283 ?? []),
    ...buildSupplementalSingleDocs(sup).filter((d): d is XmlNode => d !== null),
  ];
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

function buildIrsPaymentDoc(payment: Form4868PaymentInput): XmlNode {
  return {
    tag: 'IRSPayment',
    attrs: { documentId: 'IRSPayment' },
    children: [
      xmlEl('RoutingTransitNum', payment.routingTransitNum),
      xmlEl('BankAccountNum', payment.bankAccountNum),
      xmlEl('BankAccountTypeCd', payment.accountTypeCd),
      amtEl('PaymentAmt', payment.paymentAmountCents, true),
      xmlEl('RequestedPaymentDt', payment.requestedPaymentDt),
      xmlEl('TaxpayerDaytimePhoneNum', digitsOnly(payment.taxpayerDaytimePhoneNum)),
    ].filter((c): c is XmlNode => c !== null),
  };
}

/** Assemble ReturnData document nodes for a TY 2026 Form 4868 Extension submission (2026v4.0). */
export function buildForm4868ReturnDataDocs(input: Ty2026Form4868MefInput): readonly XmlNode[] {
  const form4868: XmlNode = {
    tag: 'IRS4868',
    attrs: { documentId: 'IRS4868' },
    children: [
      amtEl('TotalTaxLiabilityAmt', input.totalTaxLiabilityCents, true),
      amtEl('TotalPaymentsAmt', input.totalPaymentsCents, true),
      amtEl('BalanceDueAmt', input.balanceDueCents, true),
      amtEl('TaxpayerPaymentAmt', input.payment?.paymentAmountCents),
    ].filter((c): c is XmlNode => c !== null),
  };
  return input.payment ? [form4868, buildIrsPaymentDoc(input.payment)] : [form4868];
}
