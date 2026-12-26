/**
 * Supplemental TY 2026 IRS MeF ReturnData document emitters (W-2G, Sch H/F, Forms 5695/8283/4835/2441/8862/8863/8888/1062, and 4868 + IRSPayment).
 */
import { toWholeDollars, type Cents } from '../core/money.ts';
import type {
  Form4868PaymentInput, MefForm1062Input, MefForm2441Input, MefForm4835Input,
  MefForm5695Input, MefForm8283Input, MefForm8863Input, MefForm8888Allocation,
  MefScheduleFInput, MefScheduleHInput, MefW2GInput, Ty2026Form4868MefInput, Ty2026SupplementalForms,
} from './ty2026-types.ts';
import { xmlEl, xmlGroup, type XmlNode } from './xml-writer.ts';

function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

function amtEl(tag: string, cents: Cents | undefined, emitZero = false): XmlNode | null {
  if (cents === undefined) return null;
  const whole = toWholeDollars(cents);
  if (whole === 0 && !emitZero) return null;
  return xmlEl(tag, whole);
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
  const groups = allocs.map((a) => xmlGroup('DirectDepositInfoGrp', [
    xmlEl('RoutingTransitNum', a.routingTransitNum),
    xmlEl('BankAccountTypeCd', a.accountTypeCd),
    xmlEl('DepositorAccountNum', a.bankAccountNum),
    amtEl('DirectDepositRefundAmt', a.refundAmountCents, true),
  ]));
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

/** Build all supplemental ATS / TY 2026 Form 1040 documents. */
export function buildSupplementalDocs(sup?: Ty2026SupplementalForms): XmlNode[] {
  if (!sup) return [];
  const singles: (XmlNode | null)[] = [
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
  return [
    ...buildW2GDocs(sup.w2gList ?? []),
    ...buildForm8283Docs(sup.form8283 ?? []),
    ...singles.filter((d): d is XmlNode => d !== null),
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
