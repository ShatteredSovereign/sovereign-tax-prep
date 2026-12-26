/**
 * Complete 50-State + DC Registry & Plugin Loader (sovereign.state-tax.v1).
 * Wave 1 (LA + 9 no-income-tax states) ships with full deterministic calculators;
 * Waves 2 & 3 carry verified 2025 statutory metadata and zero-engine-change plugin hooks.
 */
import { fail } from '../core/errors.ts';
import { LOUISIANA_STATE_PLUGIN } from './louisiana.ts';
import { NO_INCOME_TAX_PLUGINS_EAST } from './no-income-tax-states.ts';
import { NO_INCOME_TAX_PLUGINS_WEST } from './no-income-tax-states-west.ts';
import type { StateCatalogEntry, StateTaxPlugin } from './types.ts';

type StateRow = readonly [string, string, 1 | 2 | 3, boolean, string, string, readonly string[], string, string];

function toEntry(row: StateRow): StateCatalogEntry {
  const [stateCode, name, wave, hasIndividualIncomeTax, individualForm, individualTopRate2025, businessForms, businessTaxSummary, dorUrl] = row;
  return { stateCode, name, wave, hasIndividualIncomeTax, individualForm, individualTopRate2025, businessForms, businessTaxSummary, dorUrl };
}

const STATE_ROWS: readonly StateRow[] = [
  ['LA', 'Louisiana', 1, true, 'IT-540', '3.00% flat (2025 Act 11)', ['CIFT-620', 'IT-565'], '5.5% flat corp + franchise (repealed 2026)', 'https://revenue.louisiana.gov'],
  ['TX', 'Texas', 1, false, 'NONE', '0%', ['05-158', '05-169', '05-102 PIR'], 'Franchise Tax + PIR', 'https://comptroller.texas.gov'],
  ['WA', 'Washington', 1, false, 'WA Cap Gains', '0% (7% LTCG >$270k)', ['B&O Excise Return'], 'B&O Gross Receipts Tax', 'https://dor.wa.gov'],
  ['TN', 'Tennessee', 1, false, 'NONE', '0%', ['FAE170'], 'Franchise (0.25%) & Excise (6.5%)', 'https://www.tn.gov/revenue.html'],
  ['FL', 'Florida', 1, false, 'NONE', '0%', ['F-1120'], '5.5% Corporate Income Tax (>$50k)', 'https://floridarevenue.com'],
  ['NH', 'New Hampshire', 1, false, 'NONE', '0%', ['NH-1120', 'NH-1065'], 'BPT (7.5%) & BET (0.55%)', 'https://www.revenue.nh.gov'],
  ['NV', 'Nevada', 1, false, 'NONE', '0%', ['NV Commerce Tax'], 'Commerce Tax (>$4M NV revenue)', 'https://tax.nv.gov'],
  ['AK', 'Alaska', 1, false, 'NONE', '0%', ['Form 6000'], 'Graduated Corporate Income (0%-9.4%)', 'https://tax.alaska.gov'],
  ['SD', 'South Dakota', 1, false, 'NONE', '0%', ['SD Bank Franchise'], 'Bank Franchise Tax only', 'https://dor.sd.gov'],
  ['WY', 'Wyoming', 1, false, 'NONE', '0%', ['WY Annual Report'], 'Annual Report License Tax', 'https://revenue.wyo.gov'],
  ['CA', 'California', 2, true, '540', '13.30% (+1% >$1M)', ['100', '100S', '565', '568'], '8.84% Corp + $800 min franchise', 'https://www.ftb.ca.gov'],
  ['NY', 'New York', 2, true, 'IT-201', '10.90%', ['CT-3', 'CT-3-S', 'IT-204'], '6.5%-7.25% Corp Franchise', 'https://www.tax.ny.gov'],
  ['IL', 'Illinois', 2, true, 'IL-1040', '4.95% flat', ['IL-1120', 'IL-1120-ST', 'IL-1065'], '9.5% Corp + Replacement Tax', 'https://tax.illinois.gov'],
  ['PA', 'Pennsylvania', 2, true, 'PA-40', '3.07% flat', ['RCT-101', 'PA-20S/PA-65'], '7.99% Corp Net Income (2025)', 'https://www.revenue.pa.gov'],
  ['OH', 'Ohio', 2, true, 'IT 1040', '3.50%', ['OH CAT', 'IT 4708'], 'Commercial Activity Tax (CAT >$6M)', 'https://tax.ohio.gov'],
  ['GA', 'Georgia', 2, true, '500', '5.39% flat', ['600', '600S', '700'], '5.39% Corp + Net Worth Tax', 'https://dor.georgia.gov'],
  ['NC', 'North Carolina', 2, true, 'D-400', '4.25% flat', ['CD-405', 'CD-401S', 'D-403'], '2.25% Corp + Franchise Tax', 'https://www.ncdor.gov'],
  ['MI', 'Michigan', 2, true, 'MI-1040', '4.25% flat', ['Form 4891'], '6.0% Corporate Income Tax', 'https://www.michigan.gov/taxes'],
  ['NJ', 'New Jersey', 2, true, 'NJ-1040', '10.75%', ['CBT-100', 'CBT-100S', 'NJ-1065'], '6.5%-11.5% CBT', 'https://www.nj.gov/treasury/taxation'],
  ['VA', 'Virginia', 2, true, '760', '5.75%', ['500', '502'], '6.0% Corporate Income Tax', 'https://www.tax.virginia.gov'],
  ['MA', 'Massachusetts', 2, true, 'Form 1', '5.00% (+4% >$1M)', ['355', '355S', 'Form 3'], '8.0% Corp Excise + $456 min', 'https://www.mass.gov/orgs/massachusetts-department-of-revenue'],
  ['AZ', 'Arizona', 2, true, '140', '2.50% flat', ['120', '120S', '165'], '4.9% Corporate Income Tax', 'https://azdor.gov'],
  ['CO', 'Colorado', 2, true, 'DR 0104', '4.40% flat', ['DR 0112', 'DR 0106'], '4.4% Corporate Income Tax', 'https://tax.colorado.gov'],
  ['IN', 'Indiana', 2, true, 'IT-40', '3.00% flat', ['IT-20', 'IT-20S', 'IT-65'], '4.9% Corporate Income Tax', 'https://www.in.gov/dor'],
  ['MD', 'Maryland', 2, true, '502', '5.75%', ['500', '510'], '8.25% Corporate Income Tax', 'https://www.marylandtaxes.gov'],
  ['MN', 'Minnesota', 2, true, 'M1', '9.85%', ['M4', 'M8', 'M3'], '9.8% Corp Franchise Tax', 'https://www.revenue.state.mn.us'],
  ['MO', 'Missouri', 2, true, 'MO-1040', '4.70%', ['MO-1120', 'MO-1120S', 'MO-1065'], '4.0% Corporate Income Tax', 'https://dor.mo.gov'],
  ['WI', 'Wisconsin', 2, true, 'Form 1', '7.65%', ['Form 4', '5S', 'Form 3'], '7.9% Corporate Franchise/Income', 'https://www.revenue.wi.gov'],
  ['AL', 'Alabama', 3, true, 'Form 40', '5.00%', ['20C', '20S', '65', 'BPT'], '6.5% Corp + Business Privilege Tax', 'https://www.revenue.alabama.gov'],
  ['AR', 'Arkansas', 3, true, 'AR1000F', '3.90%', ['AR1100CT', 'AR1100S', 'AR1050'], '4.3% Corp + Franchise Tax', 'https://www.dfa.arkansas.gov'],
  ['CT', 'Connecticut', 3, true, 'CT-1040', '6.99%', ['CT-1120', 'CT-1065/1120SI'], '7.5% Corp Business Tax', 'https://portal.ct.gov/drs'],
  ['DC', 'District of Columbia', 3, true, 'D-40', '10.75%', ['D-20', 'D-30', 'D-65'], '8.25% Corp & Unincorporated Franchise', 'https://otr.cfo.dc.gov'],
  ['DE', 'Delaware', 3, true, 'PIT-RES', '6.60%', ['CIT-TAX', 'DE Franchise'], '8.7% Corp + Gross Receipts + Annual Franchise', 'https://revenue.delaware.gov'],
  ['HI', 'Hawaii', 3, true, 'N-11', '11.00%', ['N-30', 'N-35', 'N-20'], '4.4%-6.4% Corp + GET', 'https://tax.hawaii.gov'],
  ['IA', 'Iowa', 3, true, 'IA 1040', '3.80% flat', ['IA 1120', 'IA 1120S', 'IA 1065'], '5.5%-7.1% Corporate Income', 'https://revenue.iowa.gov'],
  ['ID', 'Idaho', 3, true, 'Form 40', '5.695% flat', ['Form 41', '41S', '65'], '5.695% Corporate Income', 'https://tax.idaho.gov'],
  ['KS', 'Kansas', 3, true, 'K-40', '5.58%', ['K-120', 'K-120S'], '3.5%+3% Corporate Income', 'https://www.ksrevenue.gov'],
  ['KY', 'Kentucky', 3, true, '740', '4.00% flat', ['720', 'PTE'], '5.0% Corp + LLET', 'https://revenue.ky.gov'],
  ['ME', 'Maine', 3, true, '1040ME', '7.15%', ['1120ME', '1065ME'], '3.5%-8.93% Corporate Income', 'https://www.maine.gov/revenue'],
  ['MS', 'Mississippi', 3, true, '80-105', '4.40% flat', ['83-105', '84-105'], '4%-5% Corp + Franchise Tax', 'https://www.dor.ms.gov'],
  ['MT', 'Montana', 3, true, 'Form 2', '5.90%', ['CIT', 'PTE'], '6.75% Corporate Income', 'https://mtrevenue.gov'],
  ['ND', 'North Dakota', 3, true, 'ND-1', '2.50%', ['Form 40', 'Form 60', 'Form 58'], '1.41%-4.31% Corporate Income', 'https://www.tax.nd.gov'],
  ['NE', 'Nebraska', 3, true, '1040N', '5.20%', ['1120N', '1120-SN', '1065N'], '5.20% Corporate Income', 'https://revenue.nebraska.gov'],
  ['NM', 'New Mexico', 3, true, 'PIT-1', '5.90%', ['CIT-1', 'S-Corp', 'PTE'], '5.9% Corp + Gross Receipts Tax', 'https://www.tax.newmexico.gov'],
  ['OK', 'Oklahoma', 3, true, '511', '4.75%', ['512', '512-S', '514'], '4.0% Corporate Income', 'https://oklahoma.gov/tax.html'],
  ['OR', 'Oregon', 3, true, 'OR-40', '9.90%', ['OR-20', 'OR-CAT'], '6.6%-7.6% Corp Excise + CAT', 'https://www.oregon.gov/dor'],
  ['RI', 'Rhode Island', 3, true, 'RI-1040', '5.99%', ['RI-1120C', 'RI-1120S', 'RI-1065'], '7.0% Corp ($400 min)', 'https://tax.ri.gov'],
  ['SC', 'South Carolina', 3, true, 'SC1040', '6.20%', ['SC1120', 'SC1120S', 'SC1065'], '5.0% Corp + License Fee', 'https://dor.sc.gov'],
  ['UT', 'Utah', 3, true, 'TC-40', '4.55% flat', ['TC-20', 'TC-20S', 'TC-65'], '4.55% Corporate Franchise ($100 min)', 'https://tax.utah.gov'],
  ['VT', 'Vermont', 3, true, 'IN-111', '8.75%', ['CO-411', 'BI-471'], '6.0%-8.5% Corporate Income', 'https://tax.vermont.gov'],
  ['WV', 'West Virginia', 3, true, 'IT-140', '4.82%', ['CIT-120', 'PTE-100'], '6.5% Corporate Net Income', 'https://tax.wv.gov'],
];

/** Complete 51-jurisdiction catalog (50 US states + DC). */
export const STATE_CATALOG: readonly StateCatalogEntry[] = STATE_ROWS.map(toEntry);

const PLUGIN_REGISTRY = new Map<string, StateTaxPlugin>();

function seedBuiltInPlugins(): void {
  PLUGIN_REGISTRY.set(LOUISIANA_STATE_PLUGIN.stateCode, LOUISIANA_STATE_PLUGIN);
  for (const plugin of [...NO_INCOME_TAX_PLUGINS_EAST, ...NO_INCOME_TAX_PLUGINS_WEST]) {
    PLUGIN_REGISTRY.set(plugin.stateCode, plugin);
  }
}
seedBuiltInPlugins();

/** Register a Wave 2 or Wave 3 state plugin at runtime with zero engine changes. */
export function registerStatePlugin(plugin: StateTaxPlugin): void {
  PLUGIN_REGISTRY.set(plugin.stateCode.toUpperCase(), plugin);
}

/** Retrieve a registered state tax plugin by 2-letter postal code. */
export function getStatePlugin(stateCode: string): StateTaxPlugin {
  const key = stateCode.trim().toUpperCase();
  const plugin = PLUGIN_REGISTRY.get(key);
  if (!plugin) {
    fail(
      'UNSUPPORTED_STATE',
      `State plugin "${key}" is not yet loaded. Wave 1 built-in states: ${[...PLUGIN_REGISTRY.keys()].join(', ')}. Register Wave 2/3 packs via registerStatePlugin().`,
    );
  }
  return plugin;
}

/** List 2-letter codes of all currently loaded state tax plugins. */
export function listImplementedStateCodes(): readonly string[] {
  return [...PLUGIN_REGISTRY.keys()];
}

/** List all 50 US states + DC with Wave 1-3 statutory metadata. */
export function listAllStates(): readonly StateCatalogEntry[] {
  return STATE_CATALOG;
}
