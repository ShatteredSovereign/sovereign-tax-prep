/**
 * Empty working returns a CPA can start without importing engine JSON.
 */
import type { TaxYear } from '../tax-packs/types.ts';
import type { TaxpayerIdentity } from '../federal/types.ts';
import {
  RETURN_WORKSPACE_SCHEMA,
  type BusinessReturnPapers,
  type IndividualReturnPapers,
  type ReturnFormKind,
  type ReturnWorkspace,
} from './types.ts';

const BLANK_TAXPAYER: TaxpayerIdentity = {
  firstName: '',
  lastName: '',
  ssn: '',
  dob: '',
  streetAddress: '',
  city: '',
  state: '',
  zip: '',
};

function emptyIndividual(): IndividualReturnPapers {
  return {
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: BLANK_TAXPAYER,
    w2s: [],
    forms1099Int: [],
    forms1099Div: [],
    forms1099Nec: [],
    forms1099B: [],
    openSecurityLots: [],
    scheduleC: [],
    scheduleEProperties: [],
    otherIncomeCents: 0,
    estimatedTaxPaymentsCents: 0,
    shortTermCapitalLossCarryforwardCents: 0,
    longTermCapitalLossCarryforwardCents: 0,
    passiveActivityLossCarryforwardCents: 0,
    rsuVests: [],
    stakingRewards: [],
    applyCryptoWashSales: false,
  };
}

function emptyBusiness(): BusinessReturnPapers {
  return {
    entityName: '',
    ein: '',
    grossReceiptsCents: 0,
    returnsAndAllowancesCents: 0,
    costOfGoodsSoldCents: 0,
    officerCompensationCents: 0,
    salariesAndWagesCents: 0,
    rentExpenseCents: 0,
    repairsCents: 0,
    badDebtsCents: 0,
    taxesAndLicensesCents: 0,
    interestExpenseCents: 0,
    advertisingCents: 0,
    pensionCents: 0,
    employeeBenefitsCents: 0,
    depreciationForm4562Cents: 0,
    otherDeductionsCents: 0,
    separatelyStatedInterestCents: 0,
    separatelyStatedDividendsCents: 0,
    distributionsCents: 0,
    bookIncomeCents: 0,
    nondeductibleExpensesCents: 0,
    owners: [],
  };
}

/** Create a blank live return for the chosen form and year. */
export function emptyReturnWorkspace(form: ReturnFormKind, taxYear: TaxYear): ReturnWorkspace {
  return {
    schemaVersion: RETURN_WORKSPACE_SCHEMA,
    form,
    taxYear,
    live: true,
    individual: emptyIndividual(),
    business: emptyBusiness(),
    assets: [],
    dispositions: [],
    accounts: [],
    lots: [],
    activity: [],
    takeover: null,
    handoffSealSha256: null,
    audit: [],
  };
}
