/**
 * Wave 1 Plugins for NV, AK, SD, WY (No-Individual-Income-Tax States + Business/Franchise Forms).
 */
import { applyRateBps, clampMinZero, computeBracketTax, dollars } from '../core/money.ts';
import { buildBusinessResult, noIndividualTax } from './helpers.ts';
import { STATE_TAX_CONTRACT, type StateTaxPlugin } from './types.ts';
import westBrackets from './west-brackets.json' with { type: 'json' };
const NV_COMMERCE_THRESHOLD = 4_000_000;
const NV_RETAIL_RATE_BPS = 11.1;
const NV_OTHER_RATE_BPS = 14.2;
const AK_CORP_BRACKETS = westBrackets.akCorp.map((b) => ({
  upToCents: b.upToDollars === null ? null : dollars(b.upToDollars),
  rateBps: b.rateBps,
}));
const SD_BANK_BRACKETS = westBrackets.sdBank.map((b) => ({
  upToCents: b.upToDollars === null ? null : dollars(b.upToDollars),
  rateBps: b.rateBps,
}));
const WY_MIN_LICENSE_DOLLARS = 60;


/** Constant `NEVADA_PLUGIN`. */
export const NEVADA_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'NV',
  name: 'Nevada',
  wave: 1,
  computeIndividual: noIndividualTax('NV', 'https://tax.nv.gov/', 'Nevada imposes no individual income tax.'),
  computeBusiness: (input) => {
    const excess = clampMinZero(input.grossReceiptsCents - dollars(NV_COMMERCE_THRESHOLD));
    const rateBps = input.naicsCategory === 'retail-wholesale' ? NV_RETAIL_RATE_BPS : NV_OTHER_RATE_BPS;
    const tax = applyRateBps(excess, rateBps);
    return buildBusinessResult({
      stateCode: 'NV',
      formId: 'NV Commerce Tax Return',
      input,
      incomeTax: 0,
      franchiseTax: tax,
      sourceUrl: 'https://tax.nv.gov/tax-types/commerce-tax/',
      notes: ['Nevada Commerce Tax applies to NV gross revenue exceeding $4,000,000.'],
    });
  },
};

/** Constant `ALASKA_PLUGIN`. */
export const ALASKA_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'AK',
  name: 'Alaska',
  wave: 1,
  computeIndividual: noIndividualTax('AK', 'https://tax.alaska.gov/', 'Alaska imposes no individual income tax.'),
  computeBusiness: (input) => {
    const isCorp = input.entityType === 'c-corp' || input.entityType === 'bank';
    const tax = isCorp
      ? computeBracketTax(clampMinZero(input.netIncomeCents), AK_CORP_BRACKETS)
      : 0;
    return buildBusinessResult({
      stateCode: 'AK',
      formId: 'Form 6000',
      input,
      incomeTax: tax,
      franchiseTax: 0,
      sourceUrl: 'https://tax.alaska.gov/programs/programs/index.aspx?60650',
      notes: ['Alaska Form 6000 graduated corporate income tax (0% to 9.4%).'],
    });
  },
};

/** Constant `SOUTH_DAKOTA_PLUGIN`. */
export const SOUTH_DAKOTA_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'SD',
  name: 'South Dakota',
  wave: 1,
  computeIndividual: noIndividualTax('SD', 'https://dor.sd.gov/', 'South Dakota imposes no individual income tax.'),
  computeBusiness: (input) => {
    const tax =
      input.entityType === 'bank'
        ? computeBracketTax(clampMinZero(input.netIncomeCents), SD_BANK_BRACKETS)
        : 0;
    return buildBusinessResult({
      stateCode: 'SD',
      formId: input.entityType === 'bank' ? 'SD Bank Franchise Tax Return' : 'NONE',
      input,
      incomeTax: 0,
      franchiseTax: tax,
      sourceUrl: 'https://dor.sd.gov/businesses/taxes/bank-franchise/',
      notes: ['South Dakota has no general corporate income tax; Bank Franchise Tax applies to financial institutions.'],
    });
  },
};

/** Constant `WYOMING_PLUGIN`. */
export const WYOMING_PLUGIN: StateTaxPlugin = {
  contract: STATE_TAX_CONTRACT,
  stateCode: 'WY',
  name: 'Wyoming',
  wave: 1,
  computeIndividual: noIndividualTax('WY', 'https://revenue.wyo.gov/', 'Wyoming imposes no individual income tax.'),
  computeBusiness: (input) => {
    const assetTax = applyRateBps(clampMinZero(input.netWorthOrAssetsCents ?? 0), 2); // 0.02% ($0.0002)
    const licenseTax = Math.max(dollars(WY_MIN_LICENSE_DOLLARS), assetTax);
    return buildBusinessResult({
      stateCode: 'WY',
      formId: 'WY Annual Report License Tax',
      input,
      incomeTax: 0,
      franchiseTax: licenseTax,
      sourceUrl: 'https://sos.wyo.gov/Business/AnnualReport.aspx',
      notes: ['Wyoming has no corporate income tax; Annual Report License Tax is max($60, 0.0002 × WY assets).'],
    });
  },
};

/** Constant `NO_INCOME_TAX_PLUGINS_WEST`. */
export const NO_INCOME_TAX_PLUGINS_WEST: readonly StateTaxPlugin[] = [
  NEVADA_PLUGIN,
  ALASKA_PLUGIN,
  SOUTH_DAKOTA_PLUGIN,
  WYOMING_PLUGIN,
];
