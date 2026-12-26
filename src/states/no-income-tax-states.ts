/**
 * Wave 1 Plugins for TX, WA, TN, FL, NH (No-Individual-Income-Tax States + Business/Franchise Forms).
 */
import { applyRateBps, clampMinZero, dollars } from '../core/money.ts';
import { buildBusinessResult, noIndividualTax } from './helpers.ts';
import { STATE_TAX_CONTRACT, type StateTaxPlugin } from './types.ts';
const DRAFT_TAX_YEAR = 2026;
const TX_NO_TAX_THRESHOLD = 2_470_000;
const TX_EZ_MAX_REVENUE = 20_000_000;
const TX_EZ_RATE_BPS = 33.1;
const TX_RETAIL_RATE_BPS = 37.5;
const TX_OTHER_RATE_BPS = 75;
const TX_MARGIN_PCT_BPS = 7000;
const WA_CAP_GAIN_THRESHOLD = 270_000;
const WA_CAP_GAIN_RATE_BPS = 700;
const WA_BO_RETAIL_BPS = 47.1;
const WA_BO_SERVICE_BPS = 150;
const TN_EXCISE_DEDUCTION = 50_000;
const TN_EXCISE_RATE_BPS = 650;
const TN_FRANCHISE_RATE_BPS = 25;
const FL_CORP_EXEMPTION = 50_000;
const FL_CORP_RATE_BPS = 550;
const NH_BPT_GROSS_THRESHOLD = 109_000;
const NH_BPT_RATE_BPS = 750;
const NH_BET_BASE_THRESHOLD = 298_000;
const NH_BET_RATE_BPS = 55;


/** Constant `TEXAS_PLUGIN`. */
export const TEXAS_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'TX',
  name: 'Texas',
  wave: 1,
  computeIndividual: noIndividualTax('TX', 'https://comptroller.texas.gov/taxes/', 'Texas imposes no individual income tax.'),
  computeBusiness: (input) => {
    const threshold = dollars(TX_NO_TAX_THRESHOLD);
    if (input.grossReceiptsCents <= threshold) {
      return buildBusinessResult({
        stateCode: 'TX',
        formId: '05-102 (PIR Only — Below No-Tax-Due Threshold)',
        input,
        incomeTax: 0,
        franchiseTax: 0,
        additionalForms: ['Form 05-102 Public Information Report (PIR)'],
        sourceUrl: 'https://comptroller.texas.gov/taxes/franchise/',
        notes: ['Gross receipts at or below $2.47M TX no-tax-due threshold; PIR is still required.'],
      });
    }
    const ezTax = applyRateBps(input.grossReceiptsCents, TX_EZ_RATE_BPS);
    const marginRate = input.naicsCategory === 'retail-wholesale' ? TX_RETAIL_RATE_BPS : TX_OTHER_RATE_BPS;
    const stdTax = applyRateBps(applyRateBps(input.grossReceiptsCents, TX_MARGIN_PCT_BPS), marginRate);
    const tax = input.grossReceiptsCents <= dollars(TX_EZ_MAX_REVENUE) ? Math.min(ezTax, stdTax) : stdTax;
    return buildBusinessResult({
      stateCode: 'TX',
      formId: '05-158 / 05-169',
      input,
      incomeTax: 0,
      franchiseTax: tax,
      additionalForms: ['Form 05-102 Public Information Report (PIR)'],
      sourceUrl: 'https://comptroller.texas.gov/taxes/franchise/',
      notes: ['Texas Franchise Tax (lesser of EZ 0.331% or 70% revenue margin) + mandatory PIR.'],
    });
  },
};

/** Constant `WASHINGTON_PLUGIN`. */
export const WASHINGTON_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'WA',
  name: 'Washington',
  wave: 1,
  computeIndividual: (input) => {
    const capGainThreshold = dollars(WA_CAP_GAIN_THRESHOLD);
    const waCapGains = clampMinZero((input.stateLongTermCapGainsCents ?? 0) - capGainThreshold);
    const tax = applyRateBps(waCapGains, WA_CAP_GAIN_RATE_BPS);
    const paid = clampMinZero(input.stateEstimatedPaymentsCents ?? 0);
    return {
      contract: STATE_TAX_CONTRACT,
      stateCode: 'WA',
      formId: tax > 0 ? 'WA Capital Gains Tax Return' : 'NONE',
      taxYear: input.taxYear,
      packStatus: input.taxYear === DRAFT_TAX_YEAR ? 'DRAFT' : 'FINAL',
      hasIndividualIncomeTax: false,
      stateAgiCents: input.stateLongTermCapGainsCents ?? 0,
      stateDeductionCents: capGainThreshold,
      stateTaxableIncomeCents: waCapGains,
      stateTaxCents: tax,
      stateWithholdingAndPaymentsCents: paid,
      refundCents: clampMinZero(paid - tax),
      amountOwedCents: clampMinZero(tax - paid),
      sourceUrl: 'https://dor.wa.gov/taxes-rates/other-taxes/capital-gains-tax',
      notes: ['Washington has no general individual income tax, but levies a 7% Capital Gains Tax on WA LTCG over $270,000.'],
    };
  },
  computeBusiness: (input) => {
    const rateBps = input.naicsCategory === 'retail-wholesale' ? WA_BO_RETAIL_BPS : WA_BO_SERVICE_BPS;
    const tax = applyRateBps(clampMinZero(input.grossReceiptsCents), rateBps);
    return buildBusinessResult({
      stateCode: 'WA',
      formId: 'WA Combined Excise Tax Return (B&O)',
      input,
      incomeTax: 0,
      franchiseTax: tax,
      sourceUrl: 'https://dor.wa.gov/taxes-rates/business-occupation-tax',
      notes: ['Washington B&O gross receipts tax (0.471% retailing / 1.5% service & other).'],
    });
  },
};

/** Constant `TENNESSEE_PLUGIN`. */
export const TENNESSEE_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'TN',
  name: 'Tennessee',
  wave: 1,
  computeIndividual: noIndividualTax('TN', 'https://www.tn.gov/revenue.html', 'Tennessee imposes no individual income tax.'),
  computeBusiness: (input) => {
    const exciseTax = applyRateBps(clampMinZero(input.netIncomeCents - dollars(TN_EXCISE_DEDUCTION)), TN_EXCISE_RATE_BPS);
    const franchiseTax = Math.max(dollars(100), applyRateBps(clampMinZero(input.netWorthOrAssetsCents ?? 0), TN_FRANCHISE_RATE_BPS));
    return buildBusinessResult({
      stateCode: 'TN',
      formId: 'FAE170',
      input,
      incomeTax: exciseTax,
      franchiseTax,
      sourceUrl: 'https://www.tn.gov/revenue/taxes/franchise---excise-tax.html',
      notes: ['Tennessee FAE170: 6.5% Excise Tax above $50k deduction + 0.25% Franchise Tax ($100 minimum).'],
    });
  },
};

/** Constant `FLORIDA_PLUGIN`. */
export const FLORIDA_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'FL',
  name: 'Florida',
  wave: 1,
  computeIndividual: noIndividualTax('FL', 'https://floridarevenue.com/', 'Florida imposes no individual income tax.'),
  computeBusiness: (input) => {
    const isCorp = input.entityType === 'c-corp' || input.entityType === 'bank';
    const tax = isCorp ? applyRateBps(clampMinZero(input.netIncomeCents - dollars(FL_CORP_EXEMPTION)), FL_CORP_RATE_BPS) : 0;
    return buildBusinessResult({
      stateCode: 'FL',
      formId: 'F-1120',
      input,
      incomeTax: tax,
      franchiseTax: 0,
      sourceUrl: 'https://floridarevenue.com/taxes/taxesfees/Pages/corporate.aspx',
      notes: [isCorp ? 'Florida F-1120: 5.5% corporate income tax above $50,000 exemption.' : 'Pass-through entities are exempt from FL F-1120.'],
    });
  },
};

/** Constant `NEW_HAMPSHIRE_PLUGIN`. */
export const NEW_HAMPSHIRE_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'NH',
  name: 'New Hampshire',
  wave: 1,
  computeIndividual: noIndividualTax('NH', 'https://www.revenue.nh.gov/', 'New Hampshire Interest & Dividends Tax fully repealed effective Jan 1, 2025; no individual income tax.'),
  computeBusiness: (input) => {
    const bpt = input.grossReceiptsCents > dollars(NH_BPT_GROSS_THRESHOLD) ? applyRateBps(clampMinZero(input.netIncomeCents), NH_BPT_RATE_BPS) : 0;
    const betBase = clampMinZero(input.compensationAndInterestBaseCents ?? 0);
    const bet = betBase > dollars(NH_BET_BASE_THRESHOLD) ? applyRateBps(betBase, NH_BET_RATE_BPS) : 0;
    return buildBusinessResult({
      stateCode: 'NH',
      formId: 'NH-1120 / NH-1065 (BPT + BET)',
      input,
      incomeTax: bpt,
      franchiseTax: bet,
      sourceUrl: 'https://www.revenue.nh.gov/taxes-glance/business-profits-tax',
      notes: ['New Hampshire BPT (7.5% above $109k gross receipts) + BET (0.55% enterprise value base above $298k).'],
    });
  },
};


/** Constant `NO_INCOME_TAX_PLUGINS_EAST`. */
export const NO_INCOME_TAX_PLUGINS_EAST: readonly StateTaxPlugin[] = [
  TEXAS_PLUGIN,
  WASHINGTON_PLUGIN,
  TENNESSEE_PLUGIN,
  FLORIDA_PLUGIN,
  NEW_HAMPSHIRE_PLUGIN,
];
