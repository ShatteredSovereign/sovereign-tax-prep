/** The same signed line definitions drive the workpaper, totals, and both forms. */
import type { ScheduleLColumnInput } from './business-types.ts';

type Line = readonly [
  corporation: string, partnership: string, field: keyof ScheduleLColumnInput,
  input: string, id: string, sign: 1 | -1,
];

export const ASSETS: readonly Line[] = [
  ['1', '1', 'cashCents', 'cash', 'cash', 1],
  ['2a', '2a', 'tradeNotesReceivableCents', 'receivables', 'ar', 1],
  ['2b', '2b', 'badDebtAllowanceCents', 'badDebtAllowance', 'allow', -1],
  ['3', '3', 'inventoriesCents', 'inventories', 'inv', 1],
  ['4', '4', 'governmentObligationsCents', 'governmentObligations', 'gov', 1],
  ['5', '5', 'taxExemptSecuritiesCents', 'taxExemptSecurities', 'exempt', 1],
  ['6', '6', 'otherCurrentAssetsCents', 'otherCurrentAssets', 'oca', 1],
  ['7', '7a', 'loansToOwnersCents', 'loansToOwners', 'lto', 1],
  ['8', '7b', 'mortgageLoansCents', 'mortgageLoans', 'recv', 1],
  ['9', '8', 'otherInvestmentsCents', 'otherInvestments', 'invest', 1],
  ['10a', '9a', 'buildingsAndDepreciableAssetsCents', 'buildings', 'bldg', 1],
  ['10b', '9b', 'accumulatedDepreciationCents', 'accumDep', 'accum', -1],
  ['11a', '10a', 'depletableAssetsCents', 'depletableAssets', 'deplete', 1],
  ['11b', '10b', 'accumulatedDepletionCents', 'accumulatedDepletion', 'accdep', -1],
  ['12', '11', 'landCents', 'land', 'land', 1],
  ['13a', '12a', 'intangibleAssetsCents', 'intangibleAssets', 'intang', 1],
  ['13b', '12b', 'accumulatedAmortizationCents', 'accumulatedAmortization', 'amort', -1],
  ['14', '13', 'otherAssetsCents', 'otherAssets', 'oa', 1],
];

export const LIABILITIES: readonly Line[] = [
  ['16', '15', 'accountsPayableCents', 'accountsPayable', 'ap', 1],
  ['17', '16', 'shortTermDebtCents', 'shortTermDebt', 'short', 1],
  ['18', '17', 'otherCurrentLiabilitiesCents', 'otherCurrentLiabilities', 'ocl', 1],
  ['', '18', 'nonrecourseLoansCents', 'nonrecourseLoans', 'nonrec', 1],
  ['19', '19a', 'loansFromOwnersCents', 'loansFromOwners', 'loan', 1],
  ['20', '19b', 'mortgagesNotesBondsCents', 'mortgages', 'mtg', 1],
  ['21', '20', 'otherLiabilitiesCents', 'otherLiabilities', 'oliab', 1],
];

export const EQUITY: readonly Line[] = [
  ['22', '', 'capitalStockCents', 'capitalStock', 'stock', 1],
  ['23', '', 'additionalPaidInCapitalCents', 'apic', 'apic', 1],
  ['24', '', 'retainedEarningsCents', 'retainedEarnings', 're', 1],
  ['25', '', 'otherEquityCents', 'otherEquity', 'equity', 1],
  ['26', '', 'treasuryStockCents', 'treasuryStock', 'treasury', -1],
  ['', '21', 'partnersCapitalCents', 'partnersCapital', 'capital', 1],
];

export const BALANCE_SHEET = [...ASSETS, ...LIABILITIES, ...EQUITY];
