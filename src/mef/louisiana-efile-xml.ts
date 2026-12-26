/**
 * XML node builders for Louisiana LDR TY 2026 ReturnState (IT-540 Resident & IT-540B Nonresident/Part-Year).
 */
import { toWholeDollars, type Cents } from '../core/money.ts';
import type { TaxpayerIdentity } from '../federal/types.ts';
import type { LaIt540BResult } from '../states/la-it540b.ts';
import type { StateIndividualResult } from '../states/types.ts';
import type { FilingStatus } from '../tax-packs/types.ts';
import { buildFilingSecurityNode, deriveNameControl, digitsOnly, xmlEl, xmlGroup, type FilingSecurityInput, type MefSoftwareConfig, type XmlNode } from './ty2026-core-deps.ts';

const TAX_YEAR_2026 = 2026 as const;
const LA_GOVERNMENT_CD = 'LAST';

const LA_STATUS_CD: ReadonlyMap<FilingStatus, string> = new Map([
  ['single', '1'], ['mfj', '2'], ['mfs', '3'], ['hoh', '4'], ['qss', '5'],
]);

function buildLaFilerNode(primary: TaxpayerIdentity, spouse?: TaxpayerIdentity): XmlNode {
  return {
    tag: 'Filer',
    children: [
      xmlEl('PrimarySSN', digitsOnly(primary.ssn)),
      spouse ? xmlEl('SpouseSSN', digitsOnly(spouse.ssn)) : null,
      xmlEl('PrimaryNameControlTxt', deriveNameControl(primary.lastName)),
      spouse ? xmlEl('SpouseNameControlTxt', deriveNameControl(spouse.lastName)) : null,
      xmlEl('PrimaryFullNameTxt', `${primary.firstName} ${primary.lastName}`),
      spouse ? xmlEl('SpouseFullNameTxt', `${spouse.firstName} ${spouse.lastName}`) : null,
      xmlGroup('USAddress', [
        xmlEl('AddressLine1Txt', primary.streetAddress),
        xmlEl('CityNm', primary.city),
        xmlEl('StateAbbreviationCd', primary.state.toUpperCase()),
        xmlEl('ZIPCd', primary.zip),
      ]),
    ].filter((c): c is XmlNode => c !== null),
  };
}

/** Build Louisiana ReturnHeaderState XML node. */
export function buildLaReturnStateHeader(opts: {
  readonly returnTimestamp: string;
  readonly software: MefSoftwareConfig;
  readonly formType: 'IT-540' | 'IT-540B';
  readonly primaryTaxpayer: TaxpayerIdentity;
  readonly spouse?: TaxpayerIdentity;
  readonly filingSecurity: FilingSecurityInput;
  readonly linkedIrsSubmissionId?: string;
}): XmlNode {
  return {
    tag: 'ReturnHeaderState',
    children: [
      xmlEl('JurisdictionCd', LA_GOVERNMENT_CD),
      xmlEl('ReturnTs', opts.returnTimestamp),
      xmlEl('TaxYr', TAX_YEAR_2026),
      xmlEl('TaxPeriodBeginDt', '2026-01-01'),
      xmlEl('TaxPeriodEndDt', '2026-12-31'),
      xmlEl('SoftwareId', opts.software.softwareId),
      xmlEl('SoftwareVersionNum', opts.software.softwareVersion),
      xmlGroup('OriginatorGrp', [xmlEl('EFIN', opts.software.efin), xmlEl('OriginatorTypeCd', 'ERO')]),
      xmlEl('StateReturnTypeCd', opts.formType),
      xmlEl('IRSSubmissionId', opts.linkedIrsSubmissionId),
      buildLaFilerNode(opts.primaryTaxpayer, opts.spouse),
      buildFilingSecurityNode(opts.filingSecurity),
    ].filter((c): c is XmlNode => c !== null),
  };
}

/** Build FormIT540 (Resident) XML document node. */
export function buildFormIt540Node(filingStatus: FilingStatus, federalAgiCents: Cents, res: StateIndividualResult): XmlNode {
  return {
    tag: 'FormIT540',
    attrs: { documentId: 'FormIT540' },
    children: [
      xmlEl('FilingStatusCd', LA_STATUS_CD.get(filingStatus) ?? '1'),
      xmlEl('FederalAdjustedGrossIncomeAmt', toWholeDollars(federalAgiCents)),
      xmlEl('LouisianaAdjustedGrossIncomeAmt', toWholeDollars(res.stateAgiCents)),
      xmlEl('LouisianaStandardDeductionAmt', toWholeDollars(res.stateDeductionCents)),
      xmlEl('LouisianaTaxableIncomeAmt', toWholeDollars(res.stateTaxableIncomeCents)),
      xmlEl('LouisianaIncomeTaxAmt', toWholeDollars(res.stateTaxCents)),
      xmlEl('TotalPaymentsAndCreditsAmt', toWholeDollars(res.stateWithholdingAndPaymentsCents)),
      res.refundCents > 0 ? xmlEl('OverpaymentRefundAmt', toWholeDollars(res.refundCents)) : null,
      res.amountOwedCents > 0 ? xmlEl('AmountDueAmt', toWholeDollars(res.amountOwedCents)) : null,
    ].filter((c): c is XmlNode => c !== null),
  };
}

/** Build FormIT540B (Nonresident / Part-Year Resident) XML document node. */
export function buildFormIt540BNode(filingStatus: FilingStatus, res: LaIt540BResult): XmlNode {
  return {
    tag: 'FormIT540B',
    attrs: { documentId: 'FormIT540B' },
    children: [
      xmlEl('FilingStatusCd', LA_STATUS_CD.get(filingStatus) ?? '1'),
      xmlEl('ResidencyStatusCd', res.residencyStatus === 'part-year' ? 'PART_YEAR' : 'NONRESIDENT'),
      xmlEl('FederalAdjustedGrossIncomeAmt', toWholeDollars(res.federalAgiCents)),
      xmlEl('LouisianaSourceIncomeAmt', toWholeDollars(res.louisianaSourceAgiCents)),
      xmlEl('LouisianaAdjustedGrossIncomeAmt', toWholeDollars(res.stateAgiCents)),
      xmlEl('LouisianaApportionmentRatio', res.laRatio.toFixed(4)),
      xmlEl('FullYearStandardDeductionAmt', toWholeDollars(res.fullYearDeductionCents)),
      xmlEl('ProratedStandardDeductionAmt', toWholeDollars(res.proratedDeductionCents)),
      xmlEl('LouisianaTaxableIncomeAmt', toWholeDollars(res.stateTaxableIncomeCents)),
      xmlEl('LouisianaIncomeTaxAmt', toWholeDollars(res.stateTaxCents)),
      xmlEl('TotalPaymentsAndCreditsAmt', toWholeDollars(res.stateWithholdingAndPaymentsCents)),
      res.refundCents > 0 ? xmlEl('OverpaymentRefundAmt', toWholeDollars(res.refundCents)) : null,
      res.amountOwedCents > 0 ? xmlEl('AmountDueAmt', toWholeDollars(res.amountOwedCents)) : null,
    ].filter((c): c is XmlNode => c !== null),
  };
}
